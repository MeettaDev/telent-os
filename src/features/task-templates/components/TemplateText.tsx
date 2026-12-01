"use client";

import { Fragment } from "react";
import { useLocale } from "@/providers/locale-provider";
import { localized } from "../labels";
import type { Text } from "../schemas";

/** Placeholders such as {{level}} show as a small muted token chip; everything else is plain text. */
export function TemplateText({ text }: { text: Text }) {
  const { locale } = useLocale();
  // An odd index of split() is a captured placeholder name.
  return localized(text, locale)
    .split(/\{\{(\w+)\}\}/)
    .map((part, i) =>
      i % 2 ? (
        <span
          key={i}
          className="mx-0.5 inline-block whitespace-nowrap rounded-md bg-muted px-1.5 py-0.5 align-baseline text-[0.8em] font-medium leading-none text-muted-foreground"
        >
          {part}
        </span>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
}
