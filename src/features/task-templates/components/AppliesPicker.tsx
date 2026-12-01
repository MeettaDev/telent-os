"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { label as labelOf } from "@/features/universities/format";
import { useLocale } from "@/providers/locale-provider";
import { useCatalogOptions } from "../queries";
import { FILTER_PARTS } from "../select";
import type { Applies, CatalogOptions } from "../schemas";
import type { AppliesInput, Filter } from "../tree-schema";

export type { AppliesInput, Filter };

/**
 * Escape closes an open suggestion list, not the dialog around it: Radix listens on the document,
 * so a dialog passes this as `onEscapeKeyDown`.
 */
export function keepDialogWhileListOpen(event: KeyboardEvent) {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    target.getAttribute("role") === "combobox" &&
    target.getAttribute("aria-expanded") === "true"
  )
    event.preventDefault();
}

const MAX_CONDITIONS = 20;

const sameCondition = (a: Filter, b: Filter) =>
  FILTER_PARTS.every((part) => a[part] === b[part]);

/** A condition with nothing picked is refused by the server: the caller disables Save while any exists. */
export const hasEmptyCondition = (value: AppliesInput) =>
  value.some((f) => FILTER_PARTS.every((part) => !f[part]));

/** The page model's resolved filters back into action input (for editing what is stored). */
export const toAppliesInput = (applies: Applies): AppliesInput =>
  applies.map((f) => ({
    ...(f.route && { routeId: f.route.id }),
    ...(f.visa && { visaId: f.visa.id }),
    ...(f.university && { universityId: f.university.id }),
    ...(f.program && { universityProgramId: f.program.id }),
  }));

type Option = { id: string; label: string };

/**
 * A text input with catalog suggestions (WAI-ARIA combobox, list popup), like DepartmentCombobox.
 * It only picks existing entries: typing narrows the list, clearing the text clears the pick.
 */
export function CatalogCombobox({
  id,
  value,
  options,
  fallbackLabel,
  onChange,
  disabled,
  placeholder,
  invalid,
  describedBy,
}: {
  id: string;
  value: string | undefined;
  options: Option[];
  /** What a picked id shows when the catalog does not list it. */
  fallbackLabel: string;
  onChange: (id: string | undefined) => void;
  disabled?: boolean;
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const t = useLocale().dictionary.taskTemplates.applies;
  // null = not typing: the input shows the picked entry.
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const picked = value ? options.find((o) => o.id === value) : undefined;
  const shown = query ?? (value ? (picked?.label ?? fallbackLabel) : "");
  const needle = (query ?? "").trim().toLowerCase();
  const matches = options.filter((o) => o.label.toLowerCase().includes(needle));
  const showList = open && !disabled;
  const listId = `${id}-list`;

  function pick(index: number) {
    onChange(matches[index].id);
    setQuery(null);
    setOpen(false);
    setActive(-1);
  }

  return (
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
        autoComplete="off"
        maxLength={120}
        disabled={disabled}
        placeholder={placeholder}
        value={shown}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(-1);
          if (event.target.value === "") onChange(undefined);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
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
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t.listLabel}
          className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-auto rounded-xl border bg-card p-1 text-sm shadow-lg"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">{t.noMatches}</li>
          ) : (
            matches.map((option, index) => (
              <li
                key={option.id}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={option.id === value}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-2 wrap-anywhere",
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
      )}
    </div>
  );
}

/** The catalog as the four fields need it: route and visa lists, universities, and each program's university. */
export function useAppliesOptions(catalog: CatalogOptions | undefined) {
  const routesText = useLocale().dictionary.universityWorkspace.routes;
  const routeName = (id: string) => labelOf(routesText, id);
  const routes = catalog?.routes ?? [];
  const universities = catalog?.universities ?? [];
  const programs = universities.flatMap((u) =>
    u.programs.map((p) => ({ ...p, university: u })),
  );
  return {
    routeName,
    routes,
    visas: catalog?.visas ?? [],
    universities,
    programs,
    programById: (id: string) => programs.find((p) => p.id === id),
    universityById: (id: string) => universities.find((u) => u.id === id),
  };
}

/** "Route D-2 or route D-4": one line saying who a list of conditions covers. */
function summarize(
  value: AppliesInput,
  o: ReturnType<typeof useAppliesOptions>,
  s: {
    all: string;
    or: string;
    and: string;
    route: string;
    visa: string;
    university: string;
    program: string;
    unknown: string;
  },
) {
  const filled = value.filter((f) => !hasEmptyCondition([f]));
  if (filled.length === 0) return s.all;
  const text = filled
    .map((f) => {
      const program = f.universityProgramId
        ? o.programById(f.universityProgramId)
        : undefined;
      const parts = [
        f.routeId && s.route.replace("{name}", () => o.routeName(f.routeId!)),
        f.visaId &&
          s.visa.replace(
            "{code}",
            () => o.visas.find((v) => v.id === f.visaId)?.code ?? s.unknown,
          ),
        // A program already names its university.
        f.universityProgramId
          ? s.program
              .replace("{university}", () => program?.university.name ?? "")
              .replace("{program}", () => program?.name ?? s.unknown)
          : f.universityId &&
            s.university.replace(
              "{name}",
              () => o.universityById(f.universityId!)?.name ?? s.unknown,
            ),
      ].filter(Boolean);
      return parts.join(s.and);
    })
    .join(s.or);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The editor for an applies list: "All students" (empty), or condition rows. A student matches a
 * condition when every field set matches; any one condition is enough. Controlled; no actions here.
 */
export function AppliesPicker({
  value,
  onChange,
  disabled,
  hideEmptySummary,
}: {
  value: AppliesInput;
  onChange: (next: AppliesInput) => void;
  disabled?: boolean;
  /** For a parent box that already says "All students": no "All students" box or summary while empty. */
  hideEmptySummary?: boolean;
}) {
  const t = useLocale().dictionary.taskTemplates.applies;
  const prefix = useId();
  const catalog = useCatalogOptions();
  const o = useAppliesOptions(catalog.data);

  const set = (
    i: number,
    patch: Partial<Record<keyof Filter, string | undefined>>,
  ) =>
    onChange(
      value.map((f, j) => {
        if (j !== i) return f;
        const next = { ...f, ...patch };
        // Drop unset keys: the server wants absent, not undefined.
        return Object.fromEntries(
          Object.entries(next).filter(([, v]) => v),
        ) as Filter;
      }),
    );

  return (
    <div className="space-y-3">
      {catalog.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t.loadFailed}{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => void catalog.refetch()}
          >
            {t.retry}
          </button>
        </p>
      )}
      {value.length === 0 ? (
        !hideEmptySummary && (
          <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm">
            <span className="font-semibold">{t.all}</span>
            <span className="text-muted-foreground"> · {t.allHint}</span>
          </p>
        )
      ) : (
        <ul className="space-y-3">
          {value.map((f, i) => {
            const id = `${prefix}${i}`;
            const program = f.universityProgramId
              ? o.programById(f.universityProgramId)
              : undefined;
            // A program's university shows even when the stored filter names only the program.
            const universityId = f.universityId ?? program?.university.id;
            const route = f.routeId
              ? o.routes.find((r) => r.id === f.routeId)
              : undefined;
            const visa = f.visaId
              ? o.visas.find((v) => v.id === f.visaId)
              : undefined;
            const empty = hasEmptyCondition([f]);
            const duplicateOf = value.findIndex(
              (g, j) => j < i && sameCondition(g, f),
            );
            const programOptions = (
              universityId
                ? o.programs.filter((p) => p.university.id === universityId)
                : o.programs
            )
              .filter((p) => !p.retired || p.id === f.universityProgramId)
              .map((p) => ({
                id: p.id,
                label: universityId
                  ? p.name
                  : `${p.university.name} · ${p.name}`,
              }));
            // Flagged entries stay visible (so a stored one can be read) with a note why they are not suggested.
            const notes = [
              f.routeId &&
                (!route
                  ? t.unavailable.missing
                  : !route.active && t.unavailable.route),
              f.visaId &&
                (!visa
                  ? t.unavailable.missing
                  : !visa.active && t.unavailable.visa),
              f.universityId &&
                !o.universityById(f.universityId) &&
                t.unavailable.missing,
              f.universityProgramId &&
                (!program
                  ? t.unavailable.missing
                  : program.retired && t.unavailable.program),
            ].filter((n): n is string => Boolean(n));
            const noteId = `${id}-note`;
            return (
              <li key={i} className="space-y-3 rounded-xl border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    {i > 0 && `${t.orLabel} · `}
                    {t.condition.replace("{n}", String(i + 1))}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    disabled={disabled}
                    aria-label={t.remove.replace("{n}", String(i + 1))}
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id={`${id}-route`} label={t.fields.route}>
                    <CatalogCombobox
                      id={`${id}-route`}
                      value={f.routeId}
                      options={o.routes
                        .filter((r) => r.active)
                        .map((r) => ({ id: r.id, label: o.routeName(r.id) }))}
                      fallbackLabel={f.routeId ?? ""}
                      disabled={disabled}
                      placeholder={t.placeholder.route}
                      invalid={
                        notes.length > 0 &&
                        !!f.routeId &&
                        (!route || !route.active)
                      }
                      describedBy={notes.length ? noteId : undefined}
                      onChange={(routeId) => set(i, { routeId })}
                    />
                  </Field>
                  <Field id={`${id}-visa`} label={t.fields.visa}>
                    <CatalogCombobox
                      id={`${id}-visa`}
                      value={f.visaId}
                      options={o.visas
                        .filter((v) => v.active)
                        .map((v) => ({ id: v.id, label: v.code }))}
                      fallbackLabel={f.visaId ?? ""}
                      disabled={disabled}
                      placeholder={t.placeholder.visa}
                      onChange={(visaId) => set(i, { visaId })}
                    />
                  </Field>
                  <Field id={`${id}-university`} label={t.fields.university}>
                    <CatalogCombobox
                      id={`${id}-university`}
                      value={universityId}
                      options={o.universities.map((u) => ({
                        id: u.id,
                        label: u.name,
                      }))}
                      fallbackLabel={universityId ?? ""}
                      disabled={disabled}
                      placeholder={t.placeholder.university}
                      onChange={(next) =>
                        // A program belongs to one university: changing or clearing it drops a program of another.
                        set(i, {
                          universityId: next,
                          ...(program?.university.id !== next && {
                            universityProgramId: undefined,
                          }),
                        })
                      }
                    />
                  </Field>
                  <Field id={`${id}-program`} label={t.fields.program}>
                    <CatalogCombobox
                      id={`${id}-program`}
                      value={f.universityProgramId}
                      options={programOptions}
                      fallbackLabel={f.universityProgramId ?? ""}
                      disabled={disabled}
                      placeholder={t.placeholder.program}
                      invalid={!!program?.retired}
                      describedBy={notes.length ? noteId : undefined}
                      onChange={(universityProgramId) =>
                        set(i, {
                          universityProgramId,
                          // Picking a program fills its university.
                          ...(universityProgramId && {
                            universityId:
                              o.programById(universityProgramId)?.university.id,
                          }),
                        })
                      }
                    />
                  </Field>
                </div>
                {notes.length > 0 && (
                  <p id={noteId} className="text-sm text-destructive">
                    {notes.join(" ")}
                  </p>
                )}
                {!empty && duplicateOf >= 0 && (
                  <p role="alert" className="text-sm text-destructive">
                    {t.duplicate.replace("{n}", String(duplicateOf + 1))}
                  </p>
                )}
                {empty && (
                  <p role="alert" className="text-sm text-destructive">
                    {t.emptyCondition}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!(hideEmptySummary && value.length === 0) && (
        <p className="text-sm font-medium wrap-anywhere" aria-live="polite">
          {summarize(value, o, t.summary)}
        </p>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || value.length >= MAX_CONDITIONS}
          onClick={() => onChange([...value, {}])}
        >
          <Plus aria-hidden="true" />
          {value.length === 0 ? t.addCondition : t.addAnother}
        </Button>
      </div>
      {value.length > 0 && (
        <p className="text-xs text-muted-foreground">{t.conditionHint}</p>
      )}
    </div>
  );
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label
        htmlFor={id}
        className="block text-xs font-semibold text-muted-foreground"
      >
        {label}
      </label>
      {children}
    </div>
  );
}
