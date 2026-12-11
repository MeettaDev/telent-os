/**
 * The send dialog's one state (docs/features/22-announcements.md, status table):
 * write = row 1, confirm = 2, sending = 3, failed / invalid = 7, unknown = 8, alreadySent = 9.
 * (Rows 4-6 and 9's stored result are the server's; the dialog closes on those.)
 */
export type Phase = "write" | "confirm" | "sending" | "failed" | "invalid" | "unknown" | "alreadySent";
export type FlowState = {
  phase: Phase;
  /** An answer never came: the send may have gone through, so closing warns. Stays until an answer arrives. */
  unconfirmed: boolean;
};
export type FlowAction =
  | "continue"
  | "back"
  | "send"
  | "failed"
  | "invalid"
  | "unknown"
  | "alreadySent"
  | "sent";

export const initialFlow: FlowState = { phase: "write", unconfirmed: false };

const retryable = (phase: Phase) =>
  phase === "confirm" || phase === "failed" || phase === "invalid" || phase === "unknown";

export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  const { phase } = state;
  switch (action) {
    case "continue":
      return phase === "write" ? { ...state, phase: "confirm" } : state;
    case "back":
      return retryable(phase) ? { ...state, phase: "write" } : state;
    case "send":
      return retryable(phase) ? { ...state, phase: "sending" } : state;
    case "failed":
    case "invalid":
      return phase === "sending" ? { ...state, phase: action } : state;
    case "unknown":
      return phase === "sending" ? { phase: "unknown", unconfirmed: true } : state;
    case "alreadySent":
      return phase === "sending" ? { phase: "alreadySent", unconfirmed: false } : state;
    case "sent":
      return phase === "sending" ? { phase: "confirm", unconfirmed: false } : state;
  }
}

export const canClose = (state: FlowState) => state.phase !== "sending";
