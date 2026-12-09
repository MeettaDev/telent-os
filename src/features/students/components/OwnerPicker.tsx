"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useStaffOptions } from "@/features/students/queries";
import type { StaffOption } from "@/features/students/types/create";
import { cn } from "@/lib/utils";

/** Search input with a suggestions list of real staff (combobox pattern). `value` is the chosen owner. */
export function OwnerPicker({
  id,
  value,
  onChange,
  onTextChange,
  error,
  labels,
  inputClassName,
  adornment,
  menu = false,
}: {
  id: string;
  value: StaffOption | null;
  onChange: (owner: StaffOption | null) => void;
  /** Reports the typed text so the form can refuse a name that was never picked. */
  onTextChange: (text: string) => void;
  error?: string;
  labels: { placeholder: string; empty: string; error: string; clear: string };
  /** Extra input classes (merged after the defaults). */
  inputClassName?: string;
  /** Drawn at the start of the input, e.g. an avatar. The caller adds the matching padding. */
  adornment?: ReactNode;
  /** Draw the suggestions like the dropdown menus (Universities Export): student page dialogs. */
  menu?: boolean;
}) {
  const list = useId();
  const [text, setText] = useState(value?.name ?? "");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(text), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const { data, isError, isFetching } = useStaffOptions(debounced);
  // Suggestions for an older search are hidden until the debounce catches up with the typed text.
  const options = debounced === text ? (data ?? []) : [];
  const showList = open && !value;

  function pick(option: StaffOption) {
    onChange(option);
    onTextChange(option.name);
    setText(option.name);
    setOpen(false);
  }

  function clear() {
    onChange(null);
    onTextChange("");
    setText("");
  }

  return (
    <div className="relative">
      {adornment}
      <Input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={list}
        aria-autocomplete="list"
        aria-invalid={!!error}
        aria-describedby={error ? id + "-error" : undefined}
        aria-activedescendant={
          showList && options[active]
            ? `${list}-${options[active].id}`
            : undefined
        }
        className={cn("h-11 px-3", value && "pe-10", inputClassName)}
        autoComplete="off"
        maxLength={120}
        placeholder={labels.placeholder}
        value={text}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setText(event.target.value);
          onTextChange(event.target.value);
          if (value) onChange(null);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && showList) {
            setOpen(false);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((index) =>
              Math.max(0, Math.min(options.length - 1, index + step)),
            );
          } else if (event.key === "Enter" && showList && options[active]) {
            event.preventDefault();
            pick(options[active]);
          }
        }}
      />
      {value && (
        <button
          type="button"
          aria-label={labels.clear}
          onClick={clear}
          className="absolute end-2 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
      <ul
        id={list}
        role="listbox"
        hidden={!showList}
        className={cn(
          "absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-y-auto rounded-xl border bg-card p-1 shadow-lg",
          menu && "mt-2 min-w-56 border-border p-1.5 text-card-foreground shadow-slate-900/10",
        )}
      >
        {options.map((option, index) => (
          <li
            key={option.id}
            id={`${list}-${option.id}`}
            role="option"
            aria-selected={index === active}
            // mouse-down keeps focus in the input so blur doesn't close the list before the pick
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(option)}
            className={cn(
              "cursor-pointer rounded-lg px-3 py-2 text-sm wrap-anywhere",
              menu && "px-2 transition-colors hover:bg-muted",
              index === active &&
                (menu ? "bg-muted" : "bg-primary-tint text-primary-hover"),
            )}
          >
            {option.name}
          </li>
        ))}
        {options.length === 0 && (
          <li
            role="presentation"
            className={cn(
              "px-3 py-2 text-sm text-muted-foreground",
              menu && "px-2",
            )}
          >
            {isError
              ? labels.error
              : isFetching || debounced !== text
                ? "…"
                : labels.empty}
          </li>
        )}
      </ul>
      {error && (
        <span
          id={id + "-error"}
          className="mt-1.5 block text-sm text-destructive"
        >
          {error}
        </span>
      )}
    </div>
  );
}
