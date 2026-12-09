"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDepartmentOptions } from "../queries";
import { MAX_DEPARTMENTS, type EmployerDetail } from "../schemas";
import { useLocale } from "@/providers/locale-provider";

type Option = { id: string; label: string; routeId?: string | null };

/**
 * Searchable multi-select of catalog offerings ("University · Department") with chips for the picked ones.
 * The list is a plain absolute box (no portal), like DepartmentCombobox.
 */
export function DepartmentMultiSelect({
  id,
  value,
  onChange,
  known = [],
  placeholder,
  invalid,
  listClassName,
  "aria-describedby": describedBy,
}: {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  /** Links already saved (they may be retired and so missing from the live options). */
  known?: EmployerDetail["employer"]["departments"];
  placeholder?: string;
  invalid?: boolean;
  /** Overrides the list box classes, e.g. a shorter `max-h-*` inside a dialog. */
  listClassName?: string;
  "aria-describedby"?: string;
}) {
  const dict = useLocale().dictionary.employers;
  const t = dict.form;
  const routeName = (routeId?: string | null) =>
    routeId ? (dict.routes[routeId as keyof typeof dict.routes] ?? "") : "";
  // A failed or pending list is quiet: there are just no suggestions.
  const options = useDepartmentOptions().data?.options;
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const full = value.length >= MAX_DEPARTMENTS;
  const needle = text.trim().toLowerCase();
  const matches = (options ?? [])
    .filter(
      (o) => !value.includes(o.id) && o.label.toLowerCase().includes(needle),
    )
    .slice(0, 50);
  const showList = open && !full;
  const listId = `${id}-list`;
  const labelOf = (key: string) =>
    (options ?? []).find((o) => o.id === key)?.label ??
    known.find((o) => o.id === key)?.label ??
    key;
  const retired = (key: string) =>
    known.find((o) => o.id === key)?.retired ?? false;

  function pick(option: Option) {
    onChange([...value, option.id]);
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
            <span className="min-w-0 wrap-anywhere">
              {labelOf(key)}
              <RouteTag
                name={routeName(
                  (options ?? []).find((o) => o.id === key)?.routeId,
                )}
              />
              {retired(key) && ` ${t.retired}`}
            </span>
            <button
              type="button"
              aria-label={t.removeDepartment.replace("{name}", labelOf(key))}
              className="grid size-4 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-foreground/10"
              onClick={() => onChange(value.filter((item) => item !== key))}
            >
              <X aria-hidden="true" className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          role="combobox"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            showList && matches[active] ? `${id}-option-${active}` : undefined
          }
          aria-invalid={invalid}
          aria-describedby={describedBy}
          autoComplete="off"
          value={text}
          disabled={full}
          placeholder={value.length ? t.departmentsSearch : placeholder}
          className="h-6 min-w-24 flex-1 bg-transparent px-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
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
              event.preventDefault(); // pick, never submit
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
          aria-label={t.departments}
          className={cn(
            "absolute inset-x-0 top-full z-10 mt-1 max-h-56 overflow-auto rounded-xl border bg-card p-1 text-sm shadow-lg",
            listClassName,
          )}
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">
              {t.departmentsEmpty}
            </li>
          ) : (
            matches.map((option, index) => (
              <li
                key={option.id}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={active === index}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 wrap-anywhere",
                  active === index && "bg-muted",
                )}
                // mousedown keeps focus in the input, so blur does not close the list first.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(option)}
                onMouseEnter={() => setActive(index)}
              >
                {option.label}
                <RouteTag name={routeName(option.routeId)} />
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

function RouteTag({ name }: { name: string }) {
  return name ? (
    <span className="ms-1.5 text-xs font-normal text-muted-foreground">
      {name}
    </span>
  ) : null;
}
