"use client";

import type { ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";
import type { ContentStatus } from "../schemas";
import { ContentActionBar } from "./ContentFormSection";
import { REVIEW_CHECKLIST_ID } from "./ContentReviewPanel";
import type { Pending } from "./useContentWrite";

/** The page's action bar: which buttons show depends on the status (docs/features/30-content.md, status table). */
export function ContentEditorActions({
  status,
  isNew,
  pending,
  busy,
  isDirty,
  canPublishFromReview,
  on,
}: {
  status: ContentStatus;
  isNew: boolean;
  pending: Pending | null;
  busy: boolean;
  isDirty: boolean;
  /** All five ticks set on the review page. */
  canPublishFromReview: boolean;
  on: {
    save: () => void;
    sendToReview: () => void;
    publish: () => void;
    requestChanges: () => void;
    publishFromReview: () => void;
    archive: () => void;
    restore: () => void;
  };
}) {
  const t = useLocale().dictionary.content;
  const spin = (which: Pending): ReactNode =>
    pending === which && (
      <LoaderCircle className="animate-spin motion-reduce:animate-none" />
    );
  const inReview = status === "in_review";
  return (
    <ContentActionBar>
      {inReview && (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={on.requestChanges}
          >
            {spin("changes")}
            {pending === "changes" ? t.review.requesting : t.review.requestChanges}
          </Button>
          <Button
            type="button"
            aria-describedby={REVIEW_CHECKLIST_ID}
            disabled={busy || !canPublishFromReview}
            onClick={on.publishFromReview}
          >
            {spin("publish")}
            {pending === "publish"
              ? t.publishDialog.publishing
              : t.buttons.publish}
          </Button>
        </>
      )}
      {(status === "draft" || status === "published") && (
        <Button
          type="button"
          variant={status === "published" ? "default" : "outline"}
          disabled={busy}
          onClick={on.save}
        >
          {spin("save")}
          {pending === "save"
            ? t.buttons.saving
            : status === "published"
              ? t.buttons.saveChanges
              : t.buttons.saveDraft}
        </Button>
      )}
      {status === "draft" && !isNew && (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={on.sendToReview}
          >
            {spin("review")}
            {pending === "review" ? t.review.sending : t.review.sendToReview}
          </Button>
          <Button type="button" disabled={busy} onClick={on.publish}>
            {t.buttons.publish}
          </Button>
        </>
      )}
      {status === "published" && (
        <Button
          type="button"
          variant="outline"
          disabled={busy || isDirty}
          onClick={on.archive}
        >
          {t.buttons.archive}
        </Button>
      )}
      {status === "archived" && (
        <Button type="button" disabled={busy} onClick={on.restore}>
          {spin("restore")}
          {t.buttons.restore}
        </Button>
      )}
    </ContentActionBar>
  );
}
