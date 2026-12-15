"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Popover } from "radix-ui";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ComboboxOption = { id: string; label: string };

/**
 * The shared pick-one field: a text input with a suggestion list (WAI-ARIA combobox, list popup),
 * dressed like ButtonDropdown. It only picks existing options: typing narrows the list,
 * clearing the text clears the pick.
 */
export function ComboboxDropdown({
  id,
  value,
  options,
  fallbackLabel,
  onChange,
  disabled,
  placeholder,
  invalid,
  describedBy,
  ariaLabel,
  listLabel,
  noMatchesLabel,
  inputClassName,
  wrap,
}: {
  id: string;
  value: string | undefined;
  options: ComboboxOption[];
  /** What a picked id shows when the options do not list it. */
  fallbackLabel: string;
  onChange: (id: string | undefined) => void;
  disabled?: boolean;
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
  ariaLabel?: string;
  listLabel: string;
  noMatchesLabel: string;
  /** Extra classes for the input, e.g. a compact height. */
  inputClassName?: string;
  /**
   * Opt-in: while the field is idle and has a value, show the whole label wrapped over as many
   * lines as it needs; the input (label, aria, focus) stays underneath and takes over on focus.
   */
  wrap?: boolean;
}) {
  // null = not typing: the input shows the picked entry.
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const picked = value ? options.find((o) => o.id === value) : undefined;
  const pickedLabel = value ? (picked?.label ?? fallbackLabel) : "";
  const shown = query ?? pickedLabel;
  const needle = (query ?? "").trim().toLowerCase();
  const matches = options.filter((o) => o.label.toLowerCase().includes(needle));
  const showList = open && !disabled;
  const listId = `${id}-list`;
  const showWrapped =
    !!wrap && !focused && !showList && query === null && !!shown;

  function pick(index: number) {
    onChange(matches[index].id);
    setQuery(null);
    setOpen(false);
    setActive(-1);
  }

  return (
    <Popover.Root open={showList}>
      <Popover.Anchor asChild>
        <div className="relative min-w-0">
          <Input
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={showList ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              showList && active >= 0 ? `${id}-option-${active}` : undefined
            }
            aria-invalid={invalid}
            aria-describedby={describedBy}
            aria-label={ariaLabel}
            autoComplete="off"
            maxLength={120}
            disabled={disabled}
            placeholder={placeholder}
            // Same look as the export button: outline field, chevron on the right.
            className={cn(
              "cursor-pointer rounded-xl border-border pr-10 font-semibold text-primary-hover placeholder:font-normal hover:bg-primary-tint focus:bg-card",
              // The wrapped label below is the visible text; the input fills the same box.
              wrap && "absolute inset-0 h-full",
              showWrapped &&
                "text-transparent caret-foreground forced-colors:text-foreground",
              inputClassName,
            )}
            value={shown}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
              setActive(-1);
              if (event.target.value === "") onChange(undefined);
            }}
            onFocus={() => {
              setFocused(true);
              setOpen(true);
            }}
            onBlur={() => {
              setFocused(false);
              setQuery(null);
              setOpen(false);
              setActive(-1);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                if (matches.length === 0) return;
                event.preventDefault();
                setOpen(true);
                const step = event.key === "ArrowDown" ? 1 : -1;
                setActive((active + step + matches.length) % matches.length);
              } else if (
                event.key === "Enter" &&
                (query !== null || (showList && active >= 0))
              ) {
                // While typing, Enter picks the highlighted (or only) match and never submits the form.
                event.preventDefault();
                if (showList && active >= 0) pick(active);
                else if (matches.length === 1) pick(0);
              } else if (event.key === "Escape" && showList) {
                event.stopPropagation(); // close the list, not the dialog
                setOpen(false);
                setActive(-1);
              }
            }}
          />
          {wrap && (
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none relative min-h-10 border border-transparent px-4 py-2 pr-10 text-base font-semibold whitespace-normal text-primary-hover wrap-anywhere",
                // Keeps the height when hidden; forced colors show the real input text instead.
                !showWrapped && "invisible",
                "forced-colors:invisible",
                disabled && "opacity-50",
              )}
            >
              {pickedLabel || placeholder}
            </div>
          )}
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
        </div>
      </Popover.Anchor>
      {/* Portaled and positioned by Radix, so a card or dialog with overflow-hidden cannot clip the list. */}
      <Popover.Portal>
        <Popover.Content
          sideOffset={8}
          collisionPadding={8}
          // Focus stays in the input.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          className="z-[60] w-(--radix-popover-trigger-width) overflow-hidden rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-lg shadow-slate-900/10 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <ul
            id={listId}
            role="listbox"
            aria-label={listLabel}
            className="max-h-56 overflow-auto text-sm"
          >
            {matches.length === 0 ? (
              <li className="px-2 py-2 text-muted-foreground">
                {noMatchesLabel}
              </li>
            ) : (
              matches.map((option, index) => (
                <li
                  key={option.id}
                  id={`${id}-option-${index}`}
                  role="option"
                  aria-selected={option.id === value}
                  className={cn(
                    "cursor-pointer rounded-lg px-2 py-2 transition-colors wrap-anywhere",
                    active === index && "bg-muted",
                    option.id === value && "font-semibold",
                  )}
                  // mousedown keeps focus in the input, so blur does not close the list first.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(index)}
                  onMouseEnter={() => setActive(index)}
                >
                  {option.label}
                </li>
              ))
            )}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
