import "server-only";
import { refusalCode } from "@/lib/server/staff-accounts";
import { resetStaffPasswordSchema } from "./schemas";

export type ResetStaffPasswordResult = { ok: true } | { ok: false; error: "invalid" | "notFound" | "self" | "protected" | "deactivated" | "forbidden" };

type Deps = {
  requireSuperAdmin: () => Promise<{ userId: number }>;
  /** Writes the reset and its audit row (actor = the caller) in one transaction. */
  resetStaffPassword: (userId: number, password: string, actorId: number) => Promise<void>;
  revalidatePath: (path: string) => void;
  log: (line: string) => void;
};

/** The resetStaffPassword Server Action's logic, with its collaborators passed in so tests can bind them. */
export function resetStaffPasswordWith(deps: Deps) {
  return async (input: unknown): Promise<ResetStaffPasswordResult> => {
    const actor = await deps.requireSuperAdmin(); // Redirects (throws) for admins and signed-out callers.
    const parsed = resetStaffPasswordSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    const { userId, password } = parsed.data;
    // Your own password goes through change-password, which needs the current one.
    if (userId === actor.userId) return { ok: false, error: "self" };
    try {
      // Replaces the hash and deletes all their sessions; refuses super admins (they use
      // change-password, and the staff:create CLI stays the recovery path).
      await deps.resetStaffPassword(userId, password, actor.userId);
    } catch (error) {
      const code = refusalCode(error, ["notFound", "protected", "deactivated", "forbidden"]);
      if (code) return { ok: false, error: code };
      throw error; // Unexpected: Next logs it and sends the client only a digest.
    }
    deps.log(`staff.password_reset actor=${actor.userId} target=${userId}`);
    deps.revalidatePath("/staffs");
    return { ok: true };
  };
}
