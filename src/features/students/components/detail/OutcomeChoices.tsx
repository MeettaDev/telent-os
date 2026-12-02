"use client";

import { cn } from "@/lib/utils";

/** A row of mutually exclusive choices: native radios, so the arrow keys and focus work. */
export function Choices<Value extends string>({
  name,
  labelledBy,
  value,
  options,
  onChange,
  variant,
  disabled,
}: {
  name: string;
  labelledBy: string;
  value: Value | "";
  options: { value: Value; label: string }[];
  onChange: (value: Value) => void;
  variant: "segment" | "chip";
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      className={
        variant === "segment"
          ? "flex w-full rounded-full bg-muted p-1"
          : "flex flex-wrap gap-2"
      }
    >
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "cursor-pointer text-center text-sm font-medium has-focus-visible:ring-2 has-focus-visible:ring-primary/40 has-disabled:cursor-not-allowed has-disabled:opacity-60",
            variant === "segment"
              ? "min-w-0 flex-1 rounded-full px-2 py-2.5 text-muted-foreground has-checked:bg-card has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm"
              : "rounded-full border border-transparent bg-muted px-4 py-2 text-muted-foreground has-checked:border-primary has-checked:bg-primary-tint has-checked:font-semibold has-checked:text-foreground",
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={disabled}
            className="sr-only"
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}
