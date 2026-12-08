import "server-only";
import type { z } from "zod";
import { isStudentDeactivated, STUDENT_DEACTIVATED } from "@/lib/server/student-deactivated";
import { changeOwnerInputSchema, type ChangeOwnerResult } from "../types/detail";

// Change owner (feature doc 15.3). Any active staff member may change any student's owner.

export type ChangeOwnerRow = z.output<typeof changeOwnerInputSchema>;

type Deps = {
  getStaff: () => Promise<{ userId: number } | null>;
  /**
   * One statement: sets the owner and bumps the revision, with its history row by `staffId`.
   * The old and new owner when it wrote; null when nothing matched (missing, stale, same owner,
   * or the new owner isn't active staff). Throws StudentDeactivatedError for a deactivated student.
   */
  changeOwner: (row: ChangeOwnerRow, staffId: number) => Promise<{ from: number | null; to: number | null } | null>;
  /** The student's active journey with this id, or null. */
  journeyOwner: (journeyId: string, studentId: number) => Promise<{ revision: number; ownerId: number | null } | null>;
  log: (line: string) => void;
};

/** The changeOwner Server Action's logic, with its collaborators passed in. */
export function changeOwnerWith(deps: Deps) {
  return async (input: unknown): Promise<ChangeOwnerResult> => {
    const staff = await deps.getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = changeOwnerInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId, journeyId, expectedRevision, ownerId } = parsed.data;
    let changed: Awaited<ReturnType<Deps["changeOwner"]>>;
    try {
      changed = await deps.changeOwner(parsed.data, staff.userId);
    } catch (error) {
      // 16.1: the store refuses a deactivated student under its locks.
      if (isStudentDeactivated(error)) return STUDENT_DEACTIVATED;
      throw error;
    }
    if (changed) {
      // IDs only.
      deps.log(
        `student.owner_change student=${studentId} journey=${journeyId} by=${staff.userId}` +
          ` from=${changed.from ?? "none"} to=${changed.to ?? "none"}`,
      );
      return { ok: true };
    }
    // Nothing matched: say why, in the doc's order.
    const current = await deps.journeyOwner(journeyId, studentId);
    if (!current) return { ok: false, code: "NOT_FOUND" };
    if (current.ownerId === ownerId) return { ok: true };
    if (current.revision !== expectedRevision) return { ok: false, code: "STALE" };
    // Same revision and a different owner: only the active-staff check can have failed. Unassigning
    // has no such check, so a null here means the row moved between the two reads.
    return { ok: false, code: ownerId === null ? "STALE" : "OWNER_UNAVAILABLE" };
  };
}
