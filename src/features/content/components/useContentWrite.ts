"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { signInAgain } from "../queries";
import type {
  ContentDeleteResult,
  ContentFailure,
  ContentFieldErrors,
  ContentWriteResult,
} from "../types";

export type Pending =
  | "save"
  | "publish"
  | "review"
  | "changes"
  | "archive"
  | "restore"
  | "delete";
export type Banner = "stale" | "failed" | "status" | "kindLocked";

/**
 * One content write at a time: the double-click guard, the pending action, and what each failure shows. Handlers are
 * read when a write fails, so they may be declared after the hook call.
 */
export function useContentWrite(handlers: {
  onGone: () => void;
  /** INVALID or NOT_READY with field messages. */
  onFieldErrors: (fields: ContentFieldErrors) => void;
  /** INVALID on the review comment (`fields.comment` is a content.errors key). */
  onCommentError: (key: string) => void;
  /** Any failure, after it is shown. */
  onFailed?: () => void;
}) {
  const queryClient = useQueryClient();
  const guard = useRef(false); // sync guard against a double click
  const [pending, setPending] = useState<Pending | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);

  function failed(result: ContentFailure) {
    if (result.error === "UNAUTHORIZED") signInAgain(queryClient);
    else if (result.fields?.comment) handlers.onCommentError(result.fields.comment);
    else if (result.error === "STALE") setBanner("stale");
    else if (result.error === "NOT_FOUND") handlers.onGone();
    else if (
      (result.error === "INVALID" || result.error === "NOT_READY") &&
      result.fields
    )
      handlers.onFieldErrors(result.fields);
    else if (result.error === "INVALID" || result.error === "NOT_READY")
      setBanner("status");
    else setBanner("failed");
  }

  async function act<R extends ContentWriteResult | ContentDeleteResult>(
    action: Pending,
    call: () => Promise<R>,
    onOk: (result: Extract<R, { ok: true }>) => Promise<void> | void,
  ) {
    if (guard.current) return;
    guard.current = true;
    setPending(action);
    setBanner(null);
    try {
      const result = await call().catch(
        (): ContentFailure => ({ ok: false, error: "FAILED" }),
      );
      if (result.ok) await onOk(result as Extract<R, { ok: true }>);
      else {
        failed(result);
        handlers.onFailed?.();
      }
    } finally {
      guard.current = false;
      setPending(null);
    }
  }

  return { pending, banner, setBanner, act };
}
