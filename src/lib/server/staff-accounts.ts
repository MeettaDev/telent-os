import "server-only";
import { z } from "zod";
import { STAFF_ROLES, staffRoleSchema } from "@/lib/staff-role";
import { auth, type Auth } from "./auth";

export class StaffAccountError extends Error {}

const STAFF_EMAIL_TAKEN = "This email already belongs to a staff member.";

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
// Better Auth's own limits: 8 (configured) to 128 (default max).
const passwordSchema = z.string().min(8).max(128);
const newStaffSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(STAFF_ROLES),
});

export type NewStaff = z.input<typeof newStaffSchema>;
type UserRow = { id: string; role: unknown };

/** Creates a staff user and its credential account in one transaction. */
export async function createStaffAccount(input: NewStaff, instance: Auth = auth): Promise<{ id: number }> {
  const staff = newStaffSchema.parse(input);
  const ctx = await instance.$context;
  const password = await ctx.password.hash(staff.password);
  const now = new Date();
  const user = await ctx.adapter.transaction(async (trx) => {
    const existing = await trx.findOne<UserRow>({ model: "user", where: [{ field: "email", value: staff.email }] });
    if (existing) {
      throw new StaffAccountError(
        staffRoleSchema.safeParse(existing.role).success
          ? STAFF_EMAIL_TAKEN
          : "This email can't be used for a staff account.",
      );
    }
    const created = await trx.create<Record<string, unknown>, UserRow>({
      model: "user",
      data: { name: staff.name, email: staff.email, role: staff.role, emailVerified: false, createdAt: now, updatedAt: now },
    });
    await trx.create({
      model: "account",
      data: { userId: created.id, accountId: created.id, providerId: "credential", password, createdAt: now, updatedAt: now },
    });
    return created;
  }).catch((error: unknown) => {
    // A concurrent create with the same email loses on users.email's unique index (Prisma P2002).
    if (error instanceof Error && Reflect.get(error, "code") === "P2002") throw new StaffAccountError(STAFF_EMAIL_TAKEN);
    throw error;
  });
  return { id: Number(user.id) };
}

/** Replaces a staff member's password and ends all of their sessions. */
export async function resetStaffPassword(userId: number, newPassword: string, instance: Auth = auth): Promise<void> {
  const ctx = await instance.$context;
  const password = await ctx.password.hash(passwordSchema.parse(newPassword));
  const id = String(userId);
  await ctx.adapter.transaction(async (trx) => {
    const user = await trx.findOne<UserRow>({ model: "user", where: [{ field: "id", value: id }] });
    const updated = staffRoleSchema.safeParse(user?.role).success
      ? await trx.updateMany({
          model: "account",
          where: [
            { field: "userId", value: id },
            { field: "providerId", value: "credential" },
          ],
          update: { password, updatedAt: new Date() },
        })
      : 0;
    if (updated === 0) throw new StaffAccountError("Staff account not found.");
    await trx.deleteMany({ model: "session", where: [{ field: "userId", value: id }] });
  });
}

/** Who owns this email, if anyone: their ID and staff role (null for a student). */
export async function findUserByEmail(email: string, instance: Auth = auth) {
  const ctx = await instance.$context;
  const user = await ctx.adapter.findOne<UserRow>({
    model: "user",
    where: [{ field: "email", value: emailSchema.parse(email) }],
  });
  if (!user) return null;
  const role = staffRoleSchema.safeParse(user.role);
  return { id: Number(user.id), staffRole: role.success ? role.data : null };
}
