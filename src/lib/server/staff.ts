import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { staffRoleSchema, type StaffRole } from "@/lib/staff-role";
import { auth, type Auth } from "./auth";

export type Staff = {
  userId: number;
  name: string;
  email: string;
  role: StaffRole;
};

type Session = Auth["$Infer"]["Session"];

export function createStaffGuards(getSession: () => Promise<Session | null>) {
  /** The signed-in staff member, or null. Reads session and role from the database per request. */
  async function getStaff(): Promise<Staff | null> {
    const session = await getSession();
    if (!session) return null;
    // Sessions are deleted on deactivation; this also covers one that raced it.
    if (session.user.deactivatedAt != null) return null;
    const role = staffRoleSchema.safeParse(session.user.role);
    const userId = Number(session.user.id);
    if (!role.success || !Number.isSafeInteger(userId)) return null;
    return { userId, name: session.user.name, email: session.user.email, role: role.data };
  }

  /** Staff only. Redirects (throws) otherwise, so it also denies Server Actions and route handlers. */
  async function requireStaff(): Promise<Staff> {
    const staff = await getStaff();
    if (!staff) redirect("/login");
    return staff;
  }

  /** Super admins only. Other staff go to the workspace home. */
  async function requireSuperAdmin(): Promise<Staff> {
    const staff = await requireStaff();
    if (staff.role !== "super_admin") redirect("/");
    return staff;
  }

  return { getStaff, requireStaff, requireSuperAdmin };
}

// cache(): the layout and the page share one session read per request.
export const { getStaff, requireStaff, requireSuperAdmin } = createStaffGuards(
  cache(async () => auth.api.getSession({ headers: await headers() })),
);
