"use client";

import { useEffect, useId } from "react";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import { PublishChecklist, type ManualTicks } from "./PublishChecklist";

export const REVIEW_COMMENT_MAX = 1000;
export const REVIEW_CHECKLIST_ID = "content-review-checklist";

/**
 * Review page, under the amber card: "Before you publish" ticked on the page, and the comment to the editor.
 * Controlled by the editor, which owns the Request changes and Publish buttons (they sit in the page action bar).
 */
export function ContentReviewPanel({
  consentOk,
  ticks,
  onTicks,
  comment,
  onComment,
  commentError,
  disabled,
}: {
  consentOk: boolean;
  ticks: ManualTicks;
  onTicks: (next: ManualTicks) => void;
  comment: string;
  onComment: (next: string) => void;
  /** A content.review.* message, shown under the box. */
  commentError?: string;
  disabled: boolean;
}) {
  const t = useLocale().dictionary.content.review;
  const id = useId();
  // An error sends focus to the box (which also scrolls it into view on phones).
  useEffect(() => {
    if (commentError) document.getElementById(id)?.focus();
  }, [commentError, id]);
  return (
    <div className="space-y-3">
      <h2 id={REVIEW_CHECKLIST_ID} className="text-sm font-semibold">
        {t.checklistTitle}
      </h2>
      <PublishChecklist
        consentOk={consentOk}
        ticks={ticks}
        onChange={onTicks}
        disabled={disabled}
      />
      <div>
        <label htmlFor={id} className="sr-only">
          {t.commentPlaceholder}
        </label>
        <Textarea
          id={id}
          rows={2}
          maxLength={REVIEW_COMMENT_MAX}
          value={comment}
          disabled={disabled}
          placeholder={t.commentPlaceholder}
          aria-invalid={!!commentError}
          aria-describedby={commentError ? `${id}-error` : undefined}
          onChange={(event) => onComment(event.target.value)}
        />
        {commentError && (
          <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-destructive">
            {commentError}
          </p>
        )}
      </div>
    </div>
  );
}
