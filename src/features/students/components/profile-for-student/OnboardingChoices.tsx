"use client";
import type { ReactNode } from "react";
import { NativeSelect } from "@/components/ui/native-select";

const choice =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-card px-3 py-2 text-sm hover:bg-muted/50 has-checked:border-primary has-checked:bg-primary-tint has-checked:font-semibold has-focus-visible:ring-2 has-focus-visible:ring-primary/40 has-disabled:cursor-not-allowed has-disabled:opacity-60";

/** A labelled block with its help and its error line. */
export function FieldBlock({
  id,
  label,
  help,
  error,
  children,
  group,
}: {
  id: string;
  label: string;
  help?: string;
  error?: string;
  children: ReactNode;
  /** A radio or checkbox group (a fieldset) instead of one control with a label. */
  group?: boolean;
}) {
  const described = [help && id + "-help", error && id + "-err"].filter(Boolean).join(" ") || undefined;
  const lines = (
    <>
      {help && (
        <p id={id + "-help"} className="text-sm text-muted-foreground">
          {help}
        </p>
      )}
      {error && (
        <p id={id + "-err"} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
  if (group)
    return (
      <fieldset aria-describedby={described} className="min-w-0 space-y-2">
        <legend className="text-sm font-semibold">{label}</legend>
        {children}
        {lines}
      </fieldset>
    );
  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children}
      {lines}
    </div>
  );
}

/** One answer out of a short list. */
export function RadioChoices({
  name,
  options,
  value,
  labelOf,
  onChange,
}: {
  name: string;
  options: readonly string[];
  value: string;
  labelOf: (code: string) => string;
  onChange: (code: string) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {options.map((code) => (
        <label key={code} className={choice}>
          <input type="radio" name={name} value={code} checked={value === code} className="size-4 shrink-0 accent-primary" onChange={() => onChange(code)} />
          <span className="min-w-0 wrap-anywhere">{labelOf(code)}</span>
        </label>
      ))}
    </div>
  );
}

/** Up to `max` answers out of a list; picking Not sure (`alone`) clears the rest and the rest clear it. */
export function CheckChoices({
  options,
  value,
  max,
  alone,
  labelOf,
  onChange,
}: {
  options: readonly string[];
  value: string[];
  max: number;
  alone: string;
  labelOf: (code: string) => string;
  onChange: (next: string[]) => void;
}) {
  function toggle(code: string) {
    if (value.includes(code)) return onChange(value.filter((item) => item !== code));
    if (code === alone) return onChange([code]);
    onChange([...value.filter((item) => item !== alone), code]);
  }
  const full = value.length >= max;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {options.map((code) => (
        <label key={code} className={choice}>
          <input
            type="checkbox"
            checked={value.includes(code)}
            disabled={full && !value.includes(code) && code !== alone}
            className="size-4 shrink-0 accent-primary"
            onChange={() => toggle(code)}
          />
          <span className="min-w-0 wrap-anywhere">{labelOf(code)}</span>
        </label>
      ))}
    </div>
  );
}

/** A native select with a leading blank choice. */
export function SelectChoice({
  id,
  value,
  options,
  blank,
  labelOf,
  invalid,
  describedBy,
  ariaLabel,
  onChange,
}: {
  id: string;
  value: string;
  options: readonly string[];
  blank: string;
  ariaLabel?: string;
  labelOf: (code: string) => string;
  invalid?: boolean;
  describedBy?: string;
  onChange: (code: string) => void;
}) {
  return (
    <NativeSelect id={id} value={value} aria-label={ariaLabel} aria-invalid={invalid} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)}>
      <option value="">{blank}</option>
      {options.map((code) => (
        <option key={code} value={code}>
          {labelOf(code)}
        </option>
      ))}
    </NativeSelect>
  );
}
