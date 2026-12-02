import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { staffAccountSchema, staffEmailSchema, staffPasswordSchema } from "@/lib/staff-schemas";
import { staffRoleSchema, type StaffRole } from "@/lib/staff-role";
import { auth, type Auth } from "./auth";
import { Prisma } from "./generated/prisma/client";
import { isUniqueViolation } from "./pg-errors";
import { dbTransact, type Transact } from "./sql";
import { recordStaffAudit, type AuditSource } from "./staff-audit";

export type { AuditSource };

export class StaffAccountError extends Error {
  constructor(
    message: string,
    readonly code?: "staffExists" | "emailUnavailable" | "notFound" | "protected" | "forbidden" | "lastSuperAdmin",
  ) {
    super(message);
  }
}

const staffExists = () => new StaffAccountError("This email already belongs to a staff member.", "staffExists");
const notFound = () => new StaffAccountError("Staff account not found.", "notFound");

export type NewStaff = z.input<typeof staffAccountSchema>;
type Deps = { transact: Transact; hash: (password: string) => Promise<string> };
// Better Auth's own hasher, so sign-in verifies what these raw-SQL writes store.
const live: Deps = { transact: dbTransact, hash: async (password) => (await auth.$context).password.hash(password) };

const sql = Prisma.sql;
const roleRows = z.array(z.object({ id: z.number(), role: z.string() }));

/** Creates a staff user, its credential account and the create audit row in one transaction. */
export async function createStaffAccount(input: NewStaff, by: AuditSource, deps: Deps = live): Promise<{ id: number }> {
  const staff = staffAccountSchema.parse(input);
  const password = await deps.hash(staff.password);
  return deps
    .transact(async (run) => {
      const [existing] = roleRows.parse(
        await run(sql`SELECT id, role::text AS role FROM users WHERE email = ${staff.email}`),
      );
      if (existing) {
        throw staffRoleSchema.safeParse(existing.role).success
          ? staffExists()
          : new StaffAccountError("This email can't be used for a staff account.", "emailUnavailable");
      }
      // Raw SQL, not the Better Auth adapter, so the audit row shares this transaction; the rows mirror Better Auth's credential account (verified in staff-accounts.db.test.ts).
      const [{ id }] = z.array(z.object({ id: z.number() })).length(1).parse(
        await run(sql`
          INSERT INTO users (name, email, role, "emailVerified", "createdAt", "updatedAt")
          VALUES (${staff.name}, ${staff.email}, ${staff.role}::account_role, false, now(), now())
          RETURNING id`),
      );
      await run(sql`
        INSERT INTO accounts (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
        VALUES (${randomUUID()}, ${String(id)}, 'credential', ${id}, ${password}, now(), now())`);
      await recordStaffAudit(run, { action: "create", by, targetId: id, role: staff.role });
      return { id };
    })
    .catch((error: unknown) => {
      // A concurrent create with the same email loses on users.email's unique index.
      if (isUniqueViolation(error)) throw staffExists();
      throw error;
    });
}

/**
 * Replaces a staff member's password, ends all of their sessions and writes the reset audit row,
 * in one transaction. The app passes allowSuperAdmin: false (super admins use change-password);
 * the CLI keeps the default so it stays the recovery path.
 */
export async function resetStaffPassword(
  userId: number,
  newPassword: string,
  by: AuditSource,
  { allowSuperAdmin = true }: { allowSuperAdmin?: boolean } = {},
  deps: Deps = live,
): Promise<void> {
  const password = await deps.hash(staffPasswordSchema.parse(newPassword));
  await deps.transact(async (run) => {
    await run(sql`SELECT set_config('lock_timeout', '5s', true)`);
    // Locked so a concurrent promotion can't slip past the super admin check.
    const [user] = roleRows.parse(await run(sql`SELECT id, role::text AS role FROM users WHERE id = ${userId} FOR UPDATE`));
    if (!allowSuperAdmin && user?.role === "super_admin") {
      throw new StaffAccountError("Super admins reset their own password.", "protected");
    }
    if (!staffRoleSchema.safeParse(user?.role).success) throw notFound();
    const updated = await run(sql`
      UPDATE accounts SET password = ${password}, "updatedAt" = now()
      WHERE "userId" = ${userId} AND "providerId" = 'credential'
      RETURNING id`);
    if (updated.length === 0) throw notFound();
    await run(sql`DELETE FROM sessions WHERE "userId" = ${userId}`);
    await recordStaffAudit(run, { action: "password_reset", by, targetId: userId });
  });
}

/**
 * Sets a staff member's role and writes the role_change audit row in one transaction that locks
 * every super admin and the target (id order, so two changes can't deadlock). Returns null when
 * the target already has `role` (nothing written). Refusals throw StaffAccountError: forbidden
 * (the actor is no longer a super admin), notFound (not staff), lastSuperAdmin.
 */
export async function changeStaffAccountRole(
  actorId: number,
  userId: number,
  role: StaffRole,
  deps: Pick<Deps, "transact"> = live,
): Promise<{ from: StaffRole; to: StaffRole } | null> {
  return deps.transact(async (run) => {
    await run(sql`SELECT set_config('lock_timeout', '5s', true)`);
    const locked = roleRows.parse(
      await run(sql`
        SELECT id, role::text AS role FROM users
        WHERE role = 'super_admin' OR id = ${userId}
        ORDER BY id FOR UPDATE`),
    );
    const superAdmins = locked.filter((row) => row.role === "super_admin");
    if (!superAdmins.some((row) => row.id === actorId)) {
      throw new StaffAccountError("Only super admins change roles.", "forbidden");
    }
    const from = staffRoleSchema.safeParse(locked.find((row) => row.id === userId)?.role);
    if (!from.success) throw notFound();
    if (from.data === role) return null;
    if (from.data === "super_admin" && superAdmins.length <= 1) {
      throw new StaffAccountError("There must be at least one super admin.", "lastSuperAdmin");
    }
    const updated = await run(sql`
      UPDATE users SET role = ${role}::account_role, "updatedAt" = now()
      WHERE id = ${userId} AND role IN ('admin', 'super_admin')
      RETURNING id`);
    if (updated.length !== 1) throw notFound();
    await recordStaffAudit(run, { action: "role_change", actorId, targetId: userId, from: from.data, to: role });
    return { from: from.data, to: role };
  });
}

/** Who owns this email, if anyone: their ID and staff role (null for a student). */
export async function findUserByEmail(email: string, instance: Auth = auth) {
  const ctx = await instance.$context;
  const user = await ctx.adapter.findOne<{ id: string; role: unknown }>({
    model: "user",
    where: [{ field: "email", value: staffEmailSchema.parse(email) }],
  });
  if (!user) return null;
  const role = staffRoleSchema.safeParse(user.role);
  return { id: Number(user.id), staffRole: role.success ? role.data : null };
}
