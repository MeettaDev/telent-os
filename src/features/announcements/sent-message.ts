type SentCopy = { sent: string; sentNoPhones: string; sentPending: string };
type Sent = {
  recipients: number;
  phonesTargeted: number | null;
  phonesReached: number | null;
};

/**
 * The toast after a send. Null counts mean the alerts are still going out (or were cut off);
 * every phone failing still succeeded (the rows are written).
 */
export function sentMessage(result: Sent, copy: SentCopy) {
  const { phonesTargeted: targeted, phonesReached: reached } = result;
  const template =
    targeted === null || reached === null
      ? copy.sentPending
      : reached === 0
        ? copy.sentNoPhones
        : copy.sent;
  return template
    .replace("{recipients}", String(result.recipients))
    .replace("{reached}", String(reached ?? 0))
    .replace("{targeted}", String(targeted ?? 0));
}
