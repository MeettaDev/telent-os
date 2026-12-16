"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { ContentChecklist } from "../schemas";

export type ManualTicks = Pick<ContentChecklist, "style" | "facts" | "promises">;
export const NO_TICKS: ManualTicks = { style: false, facts: false, promises: false };

/** The five lines of Q10, shared by the publish dialog and the review page. Consent and the next-step button tick themselves. */
export function PublishChecklist({
  consentOk,
  ticks,
  onChange,
  disabled,
  className,
}: {
  /** No student named, or a consent date is set. */
  consentOk: boolean;
  ticks: ManualTicks;
  onChange: (next: ManualTicks) => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useLocale().dictionary.content.publishDialog;

  const row = (
    key: string,
    label: string,
    checked: boolean,
    locked: boolean,
    onCheck?: (next: boolean) => void,
    note?: string,
  ) => (
    <li key={key}>
      <label
        className={cn(
          "flex items-start gap-3 text-sm",
          locked ? "cursor-default" : "cursor-pointer",
        )}
      >
        <Checkbox
          checked={checked}
          disabled={locked || disabled}
          aria-disabled={locked}
          className="mt-0.5"
          onCheckedChange={(next) => onCheck?.(next === true)}
        />
        <span className="min-w-0">
          {label}
          {note && (
            <span className="block text-xs text-muted-foreground">{note}</span>
          )}
        </span>
      </label>
    </li>
  );

  return (
    <ul className={cn("space-y-3", className)}>
      {row("consent", t.items.consent, consentOk, true, undefined, consentOk ? undefined : t.consentBlocked)}
      {row("style", t.items.style, ticks.style, false, (v) => onChange({ ...ticks, style: v }))}
      {row("cta", t.items.cta, true, true)}
      {row("facts", t.items.facts, ticks.facts, false, (v) => onChange({ ...ticks, facts: v }))}
      {row("promises", t.items.promises, ticks.promises, false, (v) => onChange({ ...ticks, promises: v }))}
    </ul>
  );
}

export const checklistReady = (consentOk: boolean, ticks: ManualTicks) =>
  consentOk && ticks.style && ticks.facts && ticks.promises;

export const FULL_CHECKLIST: ContentChecklist = {
  consent: true,
  style: true,
  cta: true,
  facts: true,
  promises: true,
};
