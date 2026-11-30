import "server-only";
import { STAFF_ROLES, staffRoleSchema, type StaffRole } from "@/lib/staff-role";
import { auth, type Auth } from "./auth";

export type StaffMember = { id: number; name: string; email: string; role: StaffRole; createdAt: string };

type UserRow = { id: string; name: string; email: string; role: unknown; createdAt: Date };

/** Every super admin and admin (never students): super admins first, then by name. */
export async function listStaff(instance: Auth = auth): Promise<StaffMember[]> {
  const ctx = await instance.$context;
  const rows = await ctx.adapter.findMany<UserRow>({
    model: "user",
    where: [{ field: "role", operator: "in", value: [...STAFF_ROLES] }],
    // shortcut: Better Auth caps findMany (default 100); 1000 staff is plenty, paginate if that changes.
    limit: 1000,
  });
  return rows
    .flatMap((row) => {
      // Re-check the role so a non-staff row can never reach the page.
      const role = staffRoleSchema.safeParse(row.role);
      if (!role.success) return [];
      const createdAt = new Date(row.createdAt).toISOString();
      return [{ id: Number(row.id), name: row.name, email: row.email, role: role.data, createdAt }];
    })
    .sort(
      (a, b) =>
        STAFF_ROLES.indexOf(a.role) - STAFF_ROLES.indexOf(b.role) ||
        a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
    );
}
