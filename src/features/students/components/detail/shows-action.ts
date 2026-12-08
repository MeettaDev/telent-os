/**
 * 16.2: a deactivated student's card is read-only. Link actions (View, Open review) stay;
 * actions that change the record (Add, Change, Record) go.
 */
export function showsAction(readOnly: boolean, action: object | null): boolean {
  if (!action) return false;
  return !readOnly || Boolean((action as { href?: string }).href);
}
