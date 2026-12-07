"use client";

import {
  useEffect,
  useRef,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import { MAX_LENGTH } from "../hooks/useThreadActions";
import { EmojiPicker } from "./EmojiPicker";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** A message is still going out (or saving): Send waits. */
  busy: boolean;
  /** Quote or "Editing" block above the input. */
  banner?: ReactNode;
  /** Edit mode: the button reads Save. */
  editing?: boolean;
  error?: string;
  /** Moves focus here when it changes (reply or edit started). */
  focusKey?: string;
  /** AttachmentStrip above the input. */
  attachments?: ReactNode;
  /** The badge row (Ask for a file, Book a call) above everything else. */
  actions?: ReactNode;
  /** Send is allowed (text or picked files, nothing uploading). Defaults to "has text". */
  canSend?: boolean;
  /** Files chosen in the browser picker; the paperclip hides when absent. */
  onAttach?: (files: File[]) => void;
  /** Allowed types for the picker, e.g. "image/jpeg,.pdf". */
  accept?: string;
  attachLabel?: string;
};

/** Enter sends with a mouse and keyboard (Shift+Enter, or any Enter on a touch screen, is a new line; IME composition never sends), 1000-character limit. */
export function Composer({
  value,
  onChange,
  onSubmit,
  busy,
  banner,
  editing,
  error,
  focusKey,
  attachments,
  actions,
  canSend,
  onAttach,
  accept,
  attachLabel,
}: Props) {
  const { dictionary } = useLocale();
  const t = dictionary.inboxWorkspace;
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const empty = !(canSend ?? Boolean(value.trim()));

  useEffect(() => {
    if (focusKey) input.current?.focus();
  }, [focusKey]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!empty && !busy) onSubmit();
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    // A touch keyboard's Enter is a new line (Send is the button); Enter sends with a mouse and keyboard.
    if (window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    submit();
  }
  function insert(emoji: string) {
    const el = input.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    onChange(
      (value.slice(0, start) + emoji + value.slice(end)).slice(0, MAX_LENGTH),
    );
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }

  return (
    <div className="shrink-0 space-y-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4 sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
      {actions}
      {banner}
      {attachments}
      <form
        onSubmit={submit}
        className="flex flex-wrap items-end justify-end gap-2 rounded-xl border p-2 focus-within:ring-2 focus-within:ring-primary/20"
      >
        {onAttach && (
          <>
            <input
              ref={picker}
              type="file"
              multiple
              accept={accept}
              className="hidden"
              tabIndex={-1}
              onChange={(event) => {
                onAttach(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-11 sm:size-10 pointer-coarse:size-11"
              aria-label={attachLabel}
              onClick={() => picker.current?.click()}
            >
              <Paperclip aria-hidden="true" />
            </Button>
          </>
        )}
        <Textarea
          ref={input}
          aria-label={t.compose}
          value={value}
          maxLength={MAX_LENGTH}
          placeholder={t.compose}
          rows={2}
          className="h-14 min-h-0 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-base focus:ring-0 sm:h-16 sm:text-sm pointer-coarse:text-base"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {value.length >= MAX_LENGTH - 100 && (
          <span
            className="self-center text-xs text-muted-foreground"
            aria-live="polite"
          >
            {t.charCount
              .replace("{count}", String(value.length))
              .replace("{max}", String(MAX_LENGTH))}
          </span>
        )}
        <EmojiPicker
          label={t.emoji}
          pickerLabel={t.emojiPicker}
          onPick={insert}
        />
        <Button
          type="submit"
          size="sm"
          className="text-sm pointer-coarse:min-h-11"
          disabled={empty || busy}
        >
          {busy ? t.sending : editing ? t.save : t.send}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
