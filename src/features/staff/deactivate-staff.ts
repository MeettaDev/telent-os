import "server-only";
import { refusalCode, type DeactivationAction } from "@/lib/server/staff-accounts";
import { staffUserIdSchema } from "./schemas";

export type DeactivateStaffResult =
  | { ok: true }
  | { ok: false; error: "invalid" | "self" | "notFound" | "forbidden" | "lastSuperAdmin" };

type Deps = {
  requireSuperAdmin: () => Promise<{ userId: number }>;
  /** The locked transaction: null when the target is already in that state (nothing written). */
  setDeactivated: (actorId: number, userId: number, action: DeactivationAction) => Promise<{ journeysCleared: number } | null>;
  revalidatePath: (path: string) => void;
  log: (line: string) => void;
};

/** The deactivateStaff or reactivateStaff Server Action's logic, with its collaborators passed in. */
export function setStaffDeactivatedWith(deps: Deps, action: DeactivationAction) {
  return async (input: unknown): Promise<DeactivateStaffResult> => {
    const actor = await deps.requireSuperAdmin(); // Redirects (throws) for admins and signed-out callers.
    const parsed = staffUserIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const { userId } = parsed.data;
    if (userId === actor.userId) return { ok: false, error: "self" };
    let changed: { journeysCleared: number } | null;
    try {
      changed = await deps.setDeactivated(actor.userId, userId, action);
    } catch (error) {
      const code = refusalCode(error, ["notFound", "forbidden", "lastSuperAdmin"]);
      if (code) return { ok: false, error: code };
      throw error; // Unexpected (a failed audit insert, a lock timeout): Next logs it and sends only a digest.
    }
    deps.revalidatePath("/staffs");
    // IDs and counts only.
    if (changed) {
      deps.log(
        action === "deactivate"
          ? `staff.deactivate actor=${actor.userId} target=${userId} journeys_cleared=${changed.journeysCleared}`
          : `staff.reactivate actor=${actor.userId} target=${userId}`,
      );
    }
    return { ok: true };
  };
}
