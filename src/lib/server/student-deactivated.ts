import "server-only";

// 16.1: the refusal every staff write on a deactivated student answers. No database import, so
// action logic and its tests can use it without server env.

export class StudentDeactivatedError extends Error {
  readonly code = "STUDENT_DEACTIVATED";
  constructor() {
    super("STUDENT_DEACTIVATED");
    this.name = "StudentDeactivatedError";
  }
}

export const isStudentDeactivated = (error: unknown): error is StudentDeactivatedError =>
  error instanceof StudentDeactivatedError;

export const STUDENT_DEACTIVATED = { ok: false, code: "STUDENT_DEACTIVATED" } as const;

/** Wraps an action so a StudentDeactivatedError answers STUDENT_DEACTIVATED; anything else rethrows. */
export function refusingDeactivated<A extends unknown[], R>(
  action: (...args: A) => Promise<R>,
): (...args: A) => Promise<R | typeof STUDENT_DEACTIVATED> {
  return async (...args) => {
    try {
      return await action(...args);
    } catch (error) {
      if (isStudentDeactivated(error)) return STUDENT_DEACTIVATED;
      throw error;
    }
  };
}
