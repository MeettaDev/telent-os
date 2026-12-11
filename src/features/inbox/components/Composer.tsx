"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { ArrowUp, Check, Loader2, Paperclip } from "lucide-react";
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
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace;
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const empty = !(canSend ?? Boolean(value.trim()));

  // One line to start, grows with the text (or a long placeholder) up to ~5 lines, then scrolls.
  const resize = () => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };
  useLayoutEffect(resize, [value, locale]);
  // Web fonts (Myanmar) change the line height after first paint.
  useEffect(() => {
    void document.fonts?.ready.then(resize);
  }, [locale]);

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
    <div className="shrink-0 space-y-3 border-t p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:p-4 sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
      {actions}
      {banner}
      {attachments}
      <form
        onSubmit={submit}
        className="flex items-end gap-0.5 rounded-[26px] border bg-card p-1.5 focus-within:ring-2 focus-within:ring-primary/30 sm:gap-1"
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
              className="size-10 shrink-0 rounded-full text-muted-foreground [&_svg]:size-5"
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
          rows={1}
          className="inbox-scroll h-10 min-h-10 max-h-30 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-2.5 text-base leading-5 placeholder:text-sm focus:ring-0 sm:px-2 sm:text-sm pointer-coarse:text-base"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {value.length >= MAX_LENGTH - 100 && (
          <span
            className="shrink-0 self-center text-xs text-muted-foreground"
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
          size="icon"
          aria-label={busy ? t.sending : editing ? t.save : t.send}
          title={busy ? t.sending : editing ? t.save : t.send}
          className="size-10 shrink-0 rounded-full disabled:bg-border disabled:opacity-100 [&_svg]:size-5"
          disabled={empty || busy}
        >
          {busy ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : editing ? (
            <Check aria-hidden="true" />
          ) : (
            <ArrowUp aria-hidden="true" />
          )}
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
