"use client";

import { forwardRef, useState } from "react";
import { Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { isExistingDepartment, matchDepartments } from "../department-match";
import { useDepartments } from "../queries";
import { MAX_DEPARTMENT_NAME } from "../catalog-schemas";

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onRemove?: () => void;
  /** Used by a student plan or employer: shown read-only, no remove button. */
  locked?: boolean;
  /** Names already chosen in other rows. */
  exclude: string[];
  invalid?: boolean;
  placeholder?: string;
  "aria-describedby"?: string;
};

/**
 * A text input with existing department names as suggestions (WAI-ARIA combobox, list popup).
 * Free text stays allowed: with no exact match the last option adds the typed name as new.
 * The list is a plain absolute box, so it needs no portal and the dialog's focus trap is unaffected.
 */
export const DepartmentCombobox = forwardRef<HTMLInputElement, Props>(
  function DepartmentCombobox(
    {
      id,
      value,
      onChange,
      onRemove,
      locked,
      exclude,
      invalid,
      placeholder,
      "aria-describedby": describedBy,
    },
    ref,
  ) {
    const t = useLocale().dictionary.universityWorkspace.departmentPicker;
    // A failed or pending list is quiet: there are just no suggestions.
    const { data } = useDepartments();
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    const typed = value.trim();
    const matches = matchDepartments(data ?? [], value, exclude);
    const canAdd =
      typed !== "" &&
      !isExistingDepartment(data ?? [], value) &&
      !exclude.some(
        (name) => name.trim().toLowerCase() === typed.toLowerCase(),
      );
    const optionCount = matches.length + (canAdd ? 1 : 0);
    const showList = open && optionCount > 0;
    const listId = `${id}-list`;
    const optionId = (index: number) => `${id}-option-${index}`;

    function pick(index: number) {
      onChange(index < matches.length ? matches[index].name : typed);
      setOpen(false);
      setActive(-1);
    }

    if (locked) {
      return (
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="relative">
              <Input
                {...{ ref }}
                id={id}
                readOnly
                value={value}
                aria-describedby={`${id}-locked`}
                className="bg-muted pr-9"
              />
              <Lock
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
            </div>
            <p id={`${id}-locked`} className="text-xs text-muted-foreground">
              {t.locked}
            </p>
          </div>
          {onRemove && <span aria-hidden="true" className="size-10 shrink-0" />}
        </div>
      );
    }

    return (
      <div className="relative flex min-w-0 flex-1 items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Input
            // Input's props type omits ref, but React 19 passes it through as a prop.
            {...{ ref }}
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={showList ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={
              showList && active >= 0 ? optionId(active) : undefined
            }
            aria-invalid={invalid}
            aria-describedby={describedBy}
            autoComplete="off"
            maxLength={MAX_DEPARTMENT_NAME}
            placeholder={placeholder}
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
              setOpen(true);
              setActive(-1);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => {
              setOpen(false);
              setActive(-1);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                if (optionCount === 0) return;
                event.preventDefault();
                setOpen(true);
                const step = event.key === "ArrowDown" ? 1 : -1;
                setActive((active + step + optionCount) % optionCount);
              } else if (event.key === "Enter" && showList && active >= 0) {
                event.preventDefault(); // pick, not submit
                pick(active);
              } else if (event.key === "Escape" && showList) {
                event.stopPropagation(); // close the list, not the dialog; the text stays
                setOpen(false);
                setActive(-1);
              }
            }}
          />
          {showList && (
            <ul
              id={listId}
              role="listbox"
              aria-label={t.listLabel}
              className="absolute left-0 right-0 top-full z-10 mt-1 max-h-64 overflow-auto rounded-xl border bg-card p-1 text-sm shadow-lg"
            >
              {matches.map((match, index) => (
                <li
                  key={match.name}
                  id={optionId(index)}
                  role="option"
                  aria-selected={active === index}
                  className={cn(
                    "cursor-pointer rounded-lg px-3 py-2 wrap-anywhere",
                    active === index && "bg-muted",
                  )}
                  // mousedown keeps focus in the input, so blur does not close the list first.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(index)}
                  onMouseEnter={() => setActive(index)}
                >
                  {match.before}
                  <strong>{match.match}</strong>
                  {match.after}
                </li>
              ))}
              {canAdd && (
                <li
                  id={optionId(matches.length)}
                  role="option"
                  aria-selected={active === matches.length}
                  className={cn(
                    "cursor-pointer rounded-lg px-3 py-2 text-muted-foreground wrap-anywhere",
                    active === matches.length && "bg-muted",
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pick(matches.length)}
                  onMouseEnter={() => setActive(matches.length)}
                >
                  {t.addNew.replace("{name}", typed)}
                </li>
              )}
            </ul>
          )}
        </div>
        {onRemove && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.remove}
            onClick={onRemove}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
    );
  },
);
