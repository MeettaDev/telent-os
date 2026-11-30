import "server-only";
import { staffRoleSchema, type StaffRole } from "@/lib/staff-role";
import type { StaffMember } from "@/lib/staff-schemas";
import { auth, type Auth } from "./auth";

export type { StaffMember };

type UserRow = { id: string; name: string; email: string; role: unknown; createdAt: Date };

/**
 * One page of super admins and admins (never students): super admins first, then by name, plus
 * the staff total. The adapter sorts on one field, so each role is paged as its own name-sorted
 * segment and the page is stitched across the boundary.
 */
export async function listStaff(
  { offset, limit }: { offset: number; limit: number },
  instance: Auth = auth,
): Promise<{ rows: StaffMember[]; total: number }> {
  const ctx = await instance.$context;
  const where = (role: StaffRole) => [{ field: "role", value: role }];
  const [superAdmins, admins] = await Promise.all([
    ctx.adapter.count({ model: "user", where: where("super_admin") }),
    ctx.adapter.count({ model: "user", where: where("admin") }),
  ]);
  // shortcut: staff with the same name have no tie-breaker, so their order across pages can vary.
  const segment = async (role: StaffRole, segmentOffset: number, segmentLimit: number) =>
    segmentLimit <= 0
      ? []
      : ctx.adapter.findMany<UserRow>({
          model: "user",
          where: where(role),
          sortBy: { field: "name", direction: "asc" },
          offset: segmentOffset,
          limit: segmentLimit,
        });
  const first = await segment("super_admin", offset, Math.min(limit, superAdmins - offset));
  const rest = await segment("admin", Math.max(0, offset - superAdmins), limit - first.length);
  const rows = [...first, ...rest].flatMap((row) => {
    // Re-check the role so a non-staff row can never reach the client.
    const role = staffRoleSchema.safeParse(row.role);
    if (!role.success) return [];
    const createdAt = new Date(row.createdAt).toISOString();
    return [{ id: Number(row.id), name: row.name, email: row.email, role: role.data, createdAt }];
  });
  return { rows, total: superAdmins + admins };
}
