import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { formatTimestamp } from "@/features/universities/format";
import { useLocale } from "@/providers/locale-provider";
import type { ContentCategory, ContentKind, ContentLanguage } from "../schemas";

/** Amber card at the top of the review page: who sent the item, when, and what it is. */
export function ContentReviewHeader({
  senderName,
  sentAt,
  kind,
  category,
  language,
  children,
}: {
  /** Missing when the sent_to_review event is: the card then shows no "Sent by" line. */
  senderName?: string;
  /** ISO timestamp of the sent_to_review event. */
  sentAt?: string;
  kind: ContentKind;
  category: ContentCategory;
  language: ContentLanguage;
  /** The review panel (checklist and comment) sits inside the card, under the sender line. */
  children?: ReactNode;
}) {
  const t = useLocale().dictionary.content;
  const text =
    senderName === undefined || sentAt === undefined
      ? null
      : t.reviewUi.sentBy
          .replace("{name}", () => senderName)
          .replace("{date}", () => formatTimestamp(sentAt))
          .replace("{kind}", () => t.kinds[kind])
          .replace("{category}", () => t.categories[category])
          .replace("{language}", () => t.languages[language]);
  return (
    <Card className="border-amber-300 bg-amber-50 gap-3 px-4 py-3 text-sm text-amber-900 md:px-5 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
      {text && <p className="font-medium">{text}</p>}
      {children}
    </Card>
  );
}
