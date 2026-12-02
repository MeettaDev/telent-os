import "server-only";
import type { CreateStaffInput } from "./schemas";
import { createStaffSchema } from "./schemas";
import { StaffAccountError } from "@/lib/server/staff-accounts";

export type CreateStaffResult = { ok: true } | { ok: false; error: "staffExists" | "emailUnavailable" | "invalid" };

type Deps = {
  requireSuperAdmin: () => Promise<{ userId: number }>;
  /** Writes the account and its create audit row (actor = the caller) in one transaction. */
  createStaffAccount: (input: CreateStaffInput, actorId: number) => Promise<{ id: number }>;
  revalidatePath: (path: string) => void;
  log: (line: string) => void;
};

/** The createStaff Server Action's logic, with its collaborators passed in so tests can bind them. */
export function createStaffWith(deps: Deps) {
  return async (input: unknown): Promise<CreateStaffResult> => {
    const actor = await deps.requireSuperAdmin(); // Redirects (throws) for admins and signed-out callers.
    const parsed = createStaffSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "invalid" };
    let created: { id: number };
    try {
      created = await deps.createStaffAccount(parsed.data, actor.userId);
    } catch (error) {
      if (error instanceof StaffAccountError && (error.code === "staffExists" || error.code === "emailUnavailable")) {
        return { ok: false, error: error.code };
      }
      throw error; // Unexpected: Next logs it and sends the client only a digest.
    }
    // IDs and role only: never the email or password.
    deps.log(`staff.create actor=${actor.userId} target=${created.id} role=${parsed.data.role}`);
    deps.revalidatePath("/staffs");
    return { ok: true };
  };
}
