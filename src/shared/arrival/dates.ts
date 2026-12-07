// 12.1: the ARC due date, computed from confirm-arrival.completed_at, never stored.
// Korea date = instant + 9 h (Korea has no daylight saving), then +90 calendar days on that Y-M-D.
// Byte-identical in meetta-v3/shared/arrival and telent-os/src/shared/arrival.

const KOREA_OFFSET_MS = 9 * 3_600_000;

/** YYYY-MM-DD: the Korea date of `completedAt` plus 90 calendar days. */
export function arcDueOn(completedAt: Date | string): string {
  const korea = new Date(new Date(completedAt).getTime() + KOREA_OFFSET_MS);
  return new Date(Date.UTC(korea.getUTCFullYear(), korea.getUTCMonth(), korea.getUTCDate() + 90)).toISOString().slice(0, 10);
}
