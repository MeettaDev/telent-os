import "server-only";
import { StaffAccountError } from "@/lib/server/staff-accounts";
import type { StaffRole } from "@/lib/staff-role";
import { changeStaffRoleSchema } from "./schemas";

export type ChangeStaffRoleResult =
  | { ok: true }
  | { ok: false; error: "invalid" | "self" | "notFound" | "forbidden" | "lastSuperAdmin" };

type Deps = {
  requireSuperAdmin: () => Promise<{ userId: number }>;
  /** The locked transaction: null when the target already has `role` (nothing written). */
  changeStaffRole: (actorId: number, userId: number, role: StaffRole) => Promise<{ from: StaffRole; to: StaffRole } | null>;
  revalidatePath: (path: string) => void;
  log: (line: string) => void;
};

/** The changeStaffRole Server Action's logic, with its collaborators passed in so tests can bind them. */
export function changeStaffRoleWith(deps: Deps) {
  return async (input: unknown): Promise<ChangeStaffRoleResult> => {
    const actor = await deps.requireSuperAdmin(); // Redirects (throws) for admins and signed-out callers.
    const parsed = changeStaffRoleSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const { userId, role } = parsed.data;
    if (userId === actor.userId) return { ok: false, error: "self" };
    let changed: { from: StaffRole; to: StaffRole } | null;
    try {
      changed = await deps.changeStaffRole(actor.userId, userId, role);
    } catch (error) {
      if (
        error instanceof StaffAccountError &&
        (error.code === "notFound" || error.code === "forbidden" || error.code === "lastSuperAdmin")
      ) {
        return { ok: false, error: error.code };
      }
      throw error; // Unexpected: Next logs it and sends the client only a digest.
    }
    deps.revalidatePath("/staffs");
    // IDs and roles only.
    if (changed) deps.log(`staff.role_change actor=${actor.userId} target=${userId} from=${changed.from} to=${changed.to}`);
    return { ok: true };
  };
}
