"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { useLocale } from "@/providers/locale-provider";

type Route = { id: string; name: string; active: boolean };

/** Searchable multi-select of routes with chips; an inactive linked route reads "{name} (inactive)" and stays unless removed. */
export function ContentRoutePicker({
  id,
  value,
  onChange,
  options,
  disabled,
  invalid,
  describedBy,
}: {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  /** Active routes plus the item's linked ones; undefined while loading. */
  options: Route[] | undefined;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const t = useLocale().dictionary.content.fields;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const needle = text.trim().toLowerCase();
  const byId = (key: string) => (options ?? []).find((o) => o.id === key);
  const matches = (options ?? [])
    .filter(
      (o) =>
        o.active &&
        !value.includes(o.id) &&
        o.name.toLowerCase().includes(needle),
    )
    .slice(0, 50);
  const listId = `${id}-list`;
  const labelOf = (key: string) => {
    const route = byId(key);
    if (!route) return key;
    return route.active ? route.name : t.inactive.replace("{name}", () => route.name);
  };

  return (
    <div className="relative">
      <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-input bg-card px-1.5 py-1 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 has-[[aria-invalid=true]]:border-destructive">
        {value.map((key) => (
          <span
            key={key}
            className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary-tint px-2 py-0.5 text-xs font-semibold text-primary-hover"
          >
            <span className="min-w-0 truncate">{labelOf(key)}</span>
            {!disabled && (
              <button
                type="button"
                aria-label={t.removeRoute.replace("{name}", () => labelOf(key))}
                className="rounded-full hover:bg-primary/10"
                onClick={() => onChange(value.filter((v) => v !== key))}
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            )}
          </span>
        ))}
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          autoComplete="off"
          value={text}
          placeholder={value.length ? "" : t.routesSearch}
          className="h-6 min-w-24 flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-muted-foreground"
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
            if (event.key === "Backspace" && !text && value.length)
              onChange(value.slice(0, -1));
          }}
        />
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border bg-popover p-1 text-sm shadow-md"
        >
          {matches.length === 0 ? (
            <li className="px-2 py-1.5 text-muted-foreground">{t.routesNone}</li>
          ) : (
            matches.map((route) => (
              <li
                key={route.id}
                role="option"
                aria-selected={false}
                className="cursor-pointer rounded-md px-2 py-1.5 hover:bg-muted"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onChange([...value, route.id]);
                  setText("");
                }}
              >
                {route.name}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
