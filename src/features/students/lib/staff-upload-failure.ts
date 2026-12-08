import type { StaffUploadCode } from "@/lib/server/staff-uploads";

/**
 * What a staff upload screen does after a failed call; `message` is a `studentWorkspace.staffUpload`
 * key, except `studentDeactivated` (16.1), which reads `errors.studentDeactivated`.
 */
export type StaffUploadFailure = {
  action: "restart" | "retry" | "stop";
  message:
    | "restart"
    | "retry"
    | "unsupported"
    | "tooLarge"
    | "tooMany"
    | "stale"
    | "failed"
    | "studentDeactivated";
};

/**
 * `completing` says the failing call was complete (after the PUT). UPLOAD_MISMATCH, and NOT_FOUND on
 * complete (the file is gone), restart from the first step (a new create); UNAVAILABLE keeps the file
 * and offers a retry; everything else stops with its message.
 */
export function staffUploadFailure(
  code: StaffUploadCode,
  completing: boolean,
): StaffUploadFailure {
  switch (code) {
    case "UPLOAD_MISMATCH":
      return { action: "restart", message: "restart" };
    case "NOT_FOUND":
      return completing
        ? { action: "restart", message: "restart" }
        : { action: "stop", message: "stale" };
    case "UNAVAILABLE":
      return { action: "retry", message: "retry" };
    case "STEP_NOT_OPEN":
      return { action: "stop", message: "stale" };
    case "UNSUPPORTED_TYPE":
      return { action: "stop", message: "unsupported" };
    case "FILE_TOO_LARGE":
      return { action: "stop", message: "tooLarge" };
    case "TOO_MANY_PENDING":
      return { action: "stop", message: "tooMany" };
    case "STUDENT_DEACTIVATED":
      return { action: "stop", message: "studentDeactivated" };
    default:
      return { action: "stop", message: "failed" };
  }
}
