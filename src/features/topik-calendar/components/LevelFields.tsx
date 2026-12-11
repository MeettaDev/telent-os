"use client";

import { useId } from "react";
import { FormField } from "@/common/components/FormField";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export const TOPIK_LEVELS = [1, 2, 3, 4, 5, 6] as const;

/** Whole number 0-300, or null when empty; NaN-like input is "invalid". */
export function parseTotal(text: string): number | null | "invalid" {
  const value = text.trim();
  if (value === "") return null;
  if (!/^\d{1,3}$/.test(value)) return "invalid";
  const number = Number(value);
  return number <= 300 ? number : "invalid";
}

/** Level chips 1-6 (tap again to clear) and the optional total score. */
export function LevelFields({
  level,
  total,
  onLevel,
  onTotal,
  levelLabel,
  noLevelLabel,
  disabled,
  totalError,
}: {
  level: number | null;
  total: string;
  onLevel: (level: number | null) => void;
  onTotal: (text: string) => void;
  levelLabel: string;
  /** Past exams: a "No level" chip beside 1-6 (selected while the level is empty). */
  noLevelLabel?: string;
  disabled?: boolean;
  totalError?: string;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.topikCalendar.students;
  const id = useId();
  return (
    <>
      <div role="group" aria-labelledby={`${id}level`} className="space-y-1.5">
        <p id={`${id}level`} className="text-sm font-semibold">
          {levelLabel}
        </p>
        <div className="flex flex-wrap gap-2">
          {TOPIK_LEVELS.map((value) => (
            <button
              key={value}
              type="button"
              disabled={disabled}
              aria-pressed={level === value}
              aria-label={t.levelValue.replace("{level}", String(value))}
              onClick={() => onLevel(level === value ? null : value)}
              className={cn(
                "size-11 rounded-xl border text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50",
                level === value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input bg-card text-foreground hover:bg-muted",
              )}
            >
              {value}
            </button>
          ))}
          {noLevelLabel && (
            <button
              type="button"
              disabled={disabled}
              aria-pressed={level === null}
              onClick={() => onLevel(null)}
              className={cn(
                "h-11 rounded-xl border px-4 text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50",
                level === null
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input bg-card text-foreground hover:bg-muted",
              )}
            >
              {noLevelLabel}
            </button>
          )}
        </div>
      </div>
      <FormField id={`${id}total`} label={t.fields.total} error={totalError}>
        <Input
          id={`${id}total`}
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          value={total}
          onChange={(event) => onTotal(event.target.value)}
          aria-invalid={!!totalError}
          aria-describedby={totalError ? `${id}total-error` : undefined}
        />
      </FormField>
    </>
  );
}
