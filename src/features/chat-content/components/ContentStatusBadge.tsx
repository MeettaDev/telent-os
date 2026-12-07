import { Badge } from "@/components/ui/badge";

type Props = {
  archived: boolean;
  /** Localized "Active" / "Archived". */
  activeLabel: string;
  archivedLabel: string;
};

/** Active / Archived chip for guide and template rows. */
export function ContentStatusBadge({ archived, activeLabel, archivedLabel }: Props) {
  return archived ? (
    <Badge variant="secondary">{archivedLabel}</Badge>
  ) : (
    <Badge variant="success">{activeLabel}</Badge>
  );
}
