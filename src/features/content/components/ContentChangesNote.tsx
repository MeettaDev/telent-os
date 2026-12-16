import { Card } from "@/components/ui/card";
import { formatTimestamp } from "@/features/universities/format";
import { useLocale } from "@/providers/locale-provider";

/** Amber note above a draft's form: the reviewer's latest "Request changes" comment. */
export function ContentChangesNote({
  comment,
  byName,
  at,
}: {
  comment: string;
  byName: string;
  /** ISO timestamp of the changes_requested event. */
  at: string;
}) {
  const t = useLocale().dictionary.content.reviewUi;
  return (
    <Card
      role="note"
      className="gap-1 border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 md:px-5 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <p className="font-semibold">{t.changesTitle}</p>
      <p className="whitespace-pre-wrap break-words">{comment}</p>
      <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
        {t.changesMeta
          .replace("{name}", () => byName)
          .replace("{date}", () => formatTimestamp(at))}
      </p>
    </Card>
  );
}
