/** The student changed or left under the dialog: toast, refetch and close. The rest stay inline. */
export const closeCodes: ReadonlySet<string> = new Set(["NOT_FOUND", "NOT_SIGNED_UP", "STUDENT_DEACTIVATED"]);

/** Every code the two profile actions return, each with a message in `profileForStudent.errors`. */
export const profileCodes = [
  "UNAUTHORIZED",
  "INVALID",
  "NOT_FOUND",
  "NOT_SIGNED_UP",
  "STUDENT_DEACTIVATED",
  "BUSY",
  "SAVED_LIMIT",
  "SAVED_DUPLICATE",
  "SAVED_INVALID",
  "ANSWERS_CHANGED",
  "REQUEST_REUSED",
] as const;

/** Plain copy for a code; an unknown code reads as the generic failure. */
export function codeMessage(errors: Readonly<Record<string, string>>, code: string): string {
  return Object.hasOwn(errors, code) ? errors[code] : errors.failed;
}
