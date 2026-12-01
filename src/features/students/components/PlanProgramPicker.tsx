"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type PickerOption = { id: string; label: string };

/** Searchable single pick over a local list (combobox pattern); `value` is the chosen id or "". */
export function PlanProgramPicker({
  id,
  options,
  value,
  onChange,
  placeholder,
  emptyLabel,
  cappedLabel,
  disabled,
}: {
  id: string;
  options: PickerOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  emptyLabel: string;
  /** Row shown when more options match than the list draws; gets {shown} and {total}. */
  cappedLabel: string;
  disabled?: boolean;
}) {
  const list = useId();
  // null = not typing: the input shows the chosen option's label.
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const chosen = options.find((option) => option.id === value);
  const needle = (query ?? "").trim().toLowerCase();
  // shortcut: at most 50 matches are drawn and the capped row says so; typing narrows them.
  const matches = options.filter((option) =>
    option.label.toLowerCase().includes(needle),
  );
  const shown = matches.slice(0, 50);
  const open = query !== null;

  function pick(option: PickerOption) {
    onChange(option.id);
    setQuery(null);
  }

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={
          open && shown[active] ? `${list}-${shown[active].id}` : undefined
        }
        autoComplete="off"
        disabled={disabled}
        className="px-3 sm:text-sm"
        title={chosen?.label}
        placeholder={placeholder}
        value={query ?? chosen?.label ?? ""}
        onFocus={(event) => {
          setQuery("");
          event.currentTarget.select();
        }}
        onBlur={() => setQuery(null)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setQuery(null);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) setQuery("");
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((index) =>
              Math.max(0, Math.min(shown.length - 1, index + step)),
            );
          } else if (event.key === "Enter" && open && shown[active]) {
            event.preventDefault();
            pick(shown[active]);
          }
        }}
      />
      <ul
        id={list}
        role="listbox"
        hidden={!open}
        className="absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-y-auto rounded-xl border bg-card p-1 shadow-lg"
      >
        {shown.map((option, index) => (
          <li
            key={option.id}
            id={`${list}-${option.id}`}
            role="option"
            aria-selected={option.id === value}
            // mouse-down keeps focus in the input so blur doesn't close the list before the pick
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(option)}
            className={cn(
              "cursor-pointer rounded-lg px-3 py-2 text-sm wrap-anywhere",
              index === active && "bg-primary-tint text-primary-hover",
            )}
          >
            {option.label}
          </li>
        ))}
        {matches.length > shown.length && (
          <li
            role="presentation"
            className="px-3 py-2 text-xs text-muted-foreground"
          >
            {cappedLabel
              .replace("{shown}", String(shown.length))
              .replace("{total}", String(matches.length))}
          </li>
        )}
        {shown.length === 0 && (
          <li
            role="presentation"
            className="px-3 py-2 text-sm text-muted-foreground"
          >
            {emptyLabel}
          </li>
        )}
      </ul>
    </div>
  );
}
