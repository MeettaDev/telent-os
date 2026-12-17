"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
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
  const [active, setActive] = useState(0);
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
  const showList = open && !disabled;

  function pick(route: Route) {
    onChange([...value, route.id]);
    setText("");
    setActive(0);
  }

  return (
    <div className="relative">
      <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-input bg-card px-1.5 py-1 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 has-[[aria-invalid=true]]:border-destructive">
        {value.map((key) => (
          <span
            key={key}
            className="inline-flex max-w-full items-center gap-1 rounded-xl bg-muted py-0.5 ps-2 pe-1 leading-snug text-xs font-medium"
          >
            <span className="min-w-0 wrap-anywhere">{labelOf(key)}</span>
            {!disabled && (
              <button
                type="button"
                aria-label={t.removeRoute.replace("{name}", () => labelOf(key))}
                className="grid size-4 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-foreground/10"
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
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && matches[active] ? `${id}-option-${active}` : undefined}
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
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              if (!matches.length) return;
              event.preventDefault();
              setOpen(true);
              const step = event.key === "ArrowDown" ? 1 : -1;
              setActive((active + step + matches.length) % matches.length);
            } else if (event.key === "Enter") {
              event.preventDefault(); // pick, never submit the form
              if (showList && matches[active]) pick(matches[active]);
            } else if (event.key === "Escape" && showList) {
              event.stopPropagation();
              setOpen(false);
            } else if (event.key === "Backspace" && !text && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
        />
      </div>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t.routes}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-auto rounded-xl border bg-card p-1 text-sm shadow-lg"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">{t.routesNone}</li>
          ) : (
            matches.map((route, index) => (
              <li
                key={route.id}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={active === index}
                className={cn("cursor-pointer rounded-lg px-3 py-1.5 wrap-anywhere", active === index && "bg-muted")}
                // mousedown keeps focus in the input, so blur does not close the list first.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(route)}
                onMouseEnter={() => setActive(index)}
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
