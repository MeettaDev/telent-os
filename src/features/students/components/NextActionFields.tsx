"use client";

import { useState, type ComponentProps } from "react";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { OwnerPicker } from "@/features/students/components/OwnerPicker";
import { yangonToday } from "@/features/students/lib/student-workflow";
import type { StaffOption } from "@/features/students/types/create";
import { useLocale } from "@/providers/locale-provider";

// The owner, due date and next action fields shared by Add student and Set next action, with the
// same inline errors: the message sits under its field (aria-invalid + aria-describedby).

export const fieldLabel = "block text-sm font-semibold text-muted-foreground";

/** Owner state plus the "typed a name but never picked one" check. */
export function useOwnerField(
  id: string,
  initial: StaffOption | null = null,
  onPick?: (owner: StaffOption | null) => void,
) {
  const [owner, setOwner] = useState<StaffOption | null>(initial);
  const [text, setText] = useState(initial?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  return {
    id,
    owner,
    error,
    setError,
    onChange(next: StaffOption | null) {
      setOwner(next);
      setError(null);
      onPick?.(next);
    },
    onTextChange(next: string) {
      setText(next);
      setError(null);
    },
    /** False (and focused, with the message shown) when text was typed but no staff was picked. */
    check(message: string) {
      if (!text.trim() || owner) return true;
      setError(message);
      document.getElementById(id)?.focus();
      return false;
    },
  };
}

export function OwnerField({
  field,
  label,
}: {
  field: ReturnType<typeof useOwnerField>;
  label: string;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={field.id} className={fieldLabel}>
        {label}
      </label>
      <OwnerPicker
        id={field.id}
        value={field.owner}
        onChange={field.onChange}
        onTextChange={field.onTextChange}
        error={field.error ?? undefined}
        labels={{
          placeholder: s.addOwnerSearch,
          empty: s.addOwnerEmpty,
          error: s.addOwnerError,
          clear: s.addOwnerClear,
        }}
      />
    </div>
  );
}

export function DueDateField({
  id,
  label,
  error,
  ...props
}: {
  id: string;
  label: string;
  error?: string;
} & Pick<
  ComponentProps<typeof DatePicker>,
  "value" | "onChange" | "onBlur" | "ref"
>) {
  const { dictionary, locale } = useLocale();
  const s = dictionary.students;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className={fieldLabel}>
        {label}
      </label>
      <DatePicker
        id={id}
        {...props}
        aria-invalid={!!error}
        aria-describedby={error ? id + "-error" : undefined}
        label={label}
        locale={locale === "my" ? "my-MM" : "en-GB"}
        placeholder={s.addPickDate}
        clearLabel={s.addClearDate}
        getMinDate={yangonToday}
      />
      {error && (
        <span id={id + "-error"} className="block text-sm text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

export function ActionField({
  id,
  label,
  ...input
}: { id: string; label: string } & Omit<ComponentProps<typeof Input>, "id">) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className={fieldLabel}>
        {label}
      </label>
      <Input
        id={id}
        className="h-11 px-3"
        maxLength={200}
        autoComplete="off"
        {...input}
      />
    </div>
  );
}
