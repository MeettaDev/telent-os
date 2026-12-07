// Pure label rules for the Long-term goals card (09.3), unit-tested in labels.test.ts.
type Status =
  "locked" | "current" | "submitted" | "changes_requested" | "completed";

/** Which dictionary key labels a step badge. A date-gated step (locked or current) says when it opens. */
export function stepLabelKey(status: Status, opensOn: string | null) {
  if ((status === "locked" || status === "current") && opensOn)
    return "opensOn" as const;
  switch (status) {
    case "locked":
      return "notStarted" as const;
    case "current":
      return "inProgress" as const;
    case "submitted":
      return "toReview" as const;
    case "changes_requested":
      return "waiting" as const;
    case "completed":
      return "approved" as const;
  }
}

/** Open review while documents wait, View once decided or sent back, no link otherwise. */
export function reviewLabelKey(status: Status | null) {
  if (status === "submitted") return "openReview" as const;
  if (status === "completed" || status === "changes_requested")
    return "view" as const;
  return null;
}

/** A report's change from the previous one: first report, no change, or a signed amount. */
export function changeParts(change: number | null) {
  if (change === null) return { kind: "first" } as const;
  if (change === 0) return { kind: "same" } as const;
  return {
    kind: "signed",
    sign: change > 0 ? "+" : "−",
    amount: Math.abs(change),
  } as const;
}
