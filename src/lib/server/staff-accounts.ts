import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { staffAccountSchema, staffEmailSchema, staffPasswordSchema } from "@/lib/staff-schemas";
import { staffRoleSchema, type StaffRole } from "@/lib/staff-role";
import { auth, type Auth } from "./auth";
import { Prisma } from "./generated/prisma/client";
import { isDeadlock, isUniqueViolation } from "./pg-errors";
import { dbTransact, type RunSql, type Transact } from "./sql";
import { recordStaffAudit, type AuditSource } from "./staff-audit";
import { withOwnerHistory } from "./owner-history";

export type { AuditSource };

export class StaffAccountError extends Error {
  constructor(
    message: string,
    readonly code?:
      | "staffExists"
      | "staffDeactivated"
      | "emailUnavailable"
      | "notFound"
      | "protected"
      | "forbidden"
      | "lastSuperAdmin"
      | "deactivated",
  ) {
    super(message);
  }
}

type RefusalCode = NonNullable<StaffAccountError["code"]>;

/** The error's code when it is one of the refusals `codes` lists (the action returns it), else null. */
export function refusalCode<C extends RefusalCode>(error: unknown, codes: readonly C[]): C | null {
  return error instanceof StaffAccountError ? (codes.find((code) => code === error.code) ?? null) : null;
}

/** The audit action of a deactivation write. */
export type DeactivationAction = "deactivate" | "reactivate";

const staffExists = () => new StaffAccountError("This email already belongs to a staff member.", "staffExists");
const notFound = () => new StaffAccountError("Staff account not found.", "notFound");
const deactivated = () => new StaffAccountError("This person is deactivated.", "deactivated");
const forbidden = () => new StaffAccountError("Only active super admins manage staff.", "forbidden");

export type NewStaff = z.input<typeof staffAccountSchema>;
type Deps = { transact: Transact; hash: (password: string) => Promise<string> };
// Better Auth's own hasher, so sign-in verifies what these raw-SQL writes store.
const live: Deps = { transact: dbTransact, hash: async (password) => (await auth.$context).password.hash(password) };

const sql = Prisma.sql;
const roleRows = z.array(z.object({ id: z.number(), role: z.string(), deactivated: z.boolean() }));
const ROLE_COLUMNS = sql`id, role::text AS role, "deactivatedAt" IS NOT NULL AS deactivated`;

/**
 * Runs one manage transaction, and once more if Postgres rolled it back as a deadlock victim
 * (nothing of it committed, so the rerun starts clean). Any other error is not retried.
 */
async function transactRetryingDeadlock<T>(transact: Transact, fn: (run: RunSql) => Promise<T>): Promise<T> {
  try {
    return await transact(fn);
  } catch (error) {
    if (!isDeadlock(error)) throw error;
    return transact(fn);
  }
}

/**
 * Locks every active super admin and the target, in id order so two writes can't deadlock, and
 * returns the active super admins and the target row. A caller who is not an active super admin
 * among them throws forbidden; a null actor (the CLI) skips that check. FOR NO KEY UPDATE, not FOR
 * UPDATE: we never change users.id, and the weaker lock lets FK inserts that reference these staff
 * (their FOR KEY SHARE: sessions, contacts, reviews, outcomes) go on instead of waiting and forming
 * a cycle with our later journey and session writes. It still conflicts with the owner writes'
 * FOR SHARE and with every other manage lock.
 */
async function lockForManage(run: RunSql, actorId: number | null, userId: number) {
  await run(sql`SELECT set_config('lock_timeout', '5s', true)`);
  const locked = roleRows.parse(
    await run(sql`
      SELECT ${ROLE_COLUMNS} FROM users
      WHERE (role = 'super_admin' AND "deactivatedAt" IS NULL) OR id = ${userId}
      ORDER BY id FOR NO KEY UPDATE`),
  );
  const superAdmins = locked.filter((row) => row.role === "super_admin" && !row.deactivated);
  if (actorId !== null && !superAdmins.some((row) => row.id === actorId)) throw forbidden();
  return { superAdmins, target: locked.find((row) => row.id === userId) };
}

/** Creates a staff user, its credential account and the create audit row in one transaction. */
export async function createStaffAccount(input: NewStaff, by: AuditSource, deps: Deps = live): Promise<{ id: number }> {
  const staff = staffAccountSchema.parse(input);
  const password = await deps.hash(staff.password);
  return deps
    .transact(async (run) => {
      const [existing] = roleRows.parse(
        await run(sql`SELECT ${ROLE_COLUMNS} FROM users WHERE email = ${staff.email}`),
      );
      if (existing) {
        // Role first (16.1): a deactivated student's email is never "deactivated staff".
        if (!staffRoleSchema.safeParse(existing.role).success) {
          throw new StaffAccountError("This email can't be used for a staff account.", "emailUnavailable");
        }
        if (existing.deactivated) {
          throw new StaffAccountError("This person is deactivated. Reactivate them instead.", "staffDeactivated");
        }
        throw staffExists();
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
 * in one transaction, under the same locks as a role change (an app caller who is no longer an
 * active super admin gets forbidden). The app passes allowSuperAdmin: false (super admins use
 * change-password); the CLI keeps the default so it stays the recovery path.
 */
export async function resetStaffPassword(
  userId: number,
  newPassword: string,
  by: AuditSource,
  { allowSuperAdmin = true }: { allowSuperAdmin?: boolean } = {},
  deps: Deps = live,
): Promise<void> {
  const password = await deps.hash(staffPasswordSchema.parse(newPassword));
  await transactRetryingDeadlock(deps.transact, async (run) => {
    // Locked so a concurrent promotion or deactivation can't slip past the checks below.
    const { target: user } = await lockForManage(run, by.source === "admin" ? by.actorId : null, userId);
    // Before protected, so the CLI (allowSuperAdmin) refuses a deactivated super admin too.
    if (user?.deactivated) throw deactivated();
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
 * every active super admin and the target (id order, so two manage actions can't deadlock each other; other writes can, hence the one retry). Returns null
 * when the target already has `role` (nothing written). Refusals throw StaffAccountError: forbidden
 * (the actor is no longer an active super admin), notFound (not staff), deactivated, lastSuperAdmin.
 */
export async function changeStaffAccountRole(
  actorId: number,
  userId: number,
  role: StaffRole,
  deps: Pick<Deps, "transact"> = live,
): Promise<{ from: StaffRole; to: StaffRole } | null> {
  return transactRetryingDeadlock(deps.transact, async (run) => {
    const { superAdmins, target } = await lockForManage(run, actorId, userId);
    const from = staffRoleSchema.safeParse(target?.role);
    if (!from.success) throw notFound();
    if (target?.deactivated) throw deactivated();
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

/**
 * Deactivates or reactivates a staff member in one transaction under the same locks
 * as a role change. Deactivate: set the marker, delete all their sessions (mobile shares the
 * table), unassign their students (revision + 1), audit. Reactivate: clear the marker, delete their
 * sessions again (a sign-in that raced the deactivation can't come back), audit. Returns null when
 * already in that state (nothing written). Throws StaffAccountError forbidden, notFound, lastSuperAdmin.
 */
export async function setStaffAccountDeactivated(
  actorId: number,
  userId: number,
  action: DeactivationAction,
  deps: Pick<Deps, "transact"> = live,
): Promise<{ journeysCleared: number } | null> {
  const deactivate = action === "deactivate";
  return transactRetryingDeadlock(deps.transact, async (run) => {
    const { superAdmins, target } = await lockForManage(run, actorId, userId);
    if (!target || !staffRoleSchema.safeParse(target.role).success) throw notFound();
    if (target.deactivated === deactivate) return null;
    if (deactivate && target.role === "super_admin" && superAdmins.length <= 1) {
      throw new StaffAccountError("There must be at least one active super admin.", "lastSuperAdmin");
    }
    const updated = await run(
      deactivate
        ? sql`
            UPDATE users SET "deactivatedAt" = now(), "deactivatedById" = ${actorId}, "updatedAt" = now()
            WHERE id = ${userId} AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL
            RETURNING id`
        : sql`
            UPDATE users SET "deactivatedAt" = NULL, "deactivatedById" = NULL, "updatedAt" = now()
            WHERE id = ${userId} AND role IN ('admin', 'super_admin') AND "deactivatedAt" IS NOT NULL
            RETURNING id`,
    );
    // Unreachable while the target row is locked above; kept so a changed lock can't write silently.
    if (updated.length !== 1) throw notFound();
    await run(sql`DELETE FROM sessions WHERE "userId" = ${userId}`);
    // One history row per cleared journey (15.3), counted as journeysCleared.
    const cleared = deactivate
      ? await run(
          withOwnerHistory(
            sql`UPDATE student_journeys SET owner_id = NULL, revision = revision + 1 WHERE owner_id = ${userId}`,
            "deactivation",
            actorId,
            sql`SELECT journey_id FROM h`,
          ),
        )
      : [];
    await recordStaffAudit(run, { action, actorId, targetId: userId });
    return { journeysCleared: cleared.length };
  });
}

/** Who owns this email, if anyone: their ID, staff role (null for a student) and whether deactivated. */
export async function findUserByEmail(email: string, instance: Auth = auth) {
  const ctx = await instance.$context;
  const user = await ctx.adapter.findOne<{ id: string; role: unknown; deactivatedAt?: unknown }>({
    model: "user",
    where: [{ field: "email", value: staffEmailSchema.parse(email) }],
  });
  if (!user) return null;
  const role = staffRoleSchema.safeParse(user.role);
  return { id: Number(user.id), staffRole: role.success ? role.data : null, deactivated: user.deactivatedAt != null };
}
