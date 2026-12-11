"use client";

import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { useTopikStudentSearch } from "../queries";
import type { TopikStudentSearchRow as StudentSearchRow } from "../schema";

/** Server-searched student picker: min 2 characters (debounced), results listed under the input; blocked rows are disabled with their reason. */
export function StudentSearchSelect({
  id,
  selected,
  onSelect,
  disabled,
  anyStudent,
}: {
  id: string;
  selected: StudentSearchRow | null;
  onSelect: (student: StudentSearchRow | null) => void;
  disabled?: boolean;
  /** Past exams: any active student; TOPIK blocks don't apply. */
  anyStudent?: boolean;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.topikCalendar.students;
  const listId = useId();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const active = query.length >= 2 && text.trim() === query;
  const search = useTopikStudentSearch(query, anyStudent ? "pastExam" : undefined);

  if (selected)
    return (
      <div className="flex min-h-10 items-center justify-between gap-3 rounded-xl border border-input bg-card px-4 py-2">
        <span className="min-w-0 wrap-anywhere text-base">
          {selected.name}
          {selected.email && (
            <span className="block text-sm text-muted-foreground">{selected.email}</span>
          )}
        </span>
        <button
          type="button"
          disabled={disabled}
          className="min-h-11 shrink-0 text-sm font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50"
          onClick={() => {
            onSelect(null);
            setText("");
            setQuery("");
          }}
        >
          {t.changeStudent}
        </button>
      </div>
    );

  const reason = (row: StudentSearchRow) =>
    anyStudent
      ? row.email
      : row.blocked?.reason === "NOT_OPEN"
      ? t.search.notOpen
      : row.blocked?.reason === "ALREADY_REGISTERED"
      ? `${t.search.alreadyRegistered}: ${row.blocked.session.label ?? dictionary.topikCalendar.defaultName}`
      : row.blocked?.reason === "CERTIFICATE_HELD"
        ? row.blocked.level === null
          ? t.search.alreadyHeld
          : `${t.search.alreadyHeld} (${t.levelValue.replace("{level}", String(row.blocked.level))})`
        : row.email;

  const rows = active && search.data ? search.data.rows : null;
  return (
    <div className="space-y-2">
      <Input
        id={id}
        role="combobox"
        aria-expanded={rows !== null}
        aria-controls={listId}
        autoComplete="off"
        disabled={disabled}
        placeholder={t.fields.studentPlaceholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div id={listId} aria-live="polite" className="text-sm">
        {text.trim().length < 2 && <p className="text-muted-foreground">{t.search.hint}</p>}
        {text.trim().length >= 2 && (!active || search.isFetching) && !rows && (
          <p className="text-muted-foreground">{t.search.searching}</p>
        )}
        {active && search.isError && (
          <p role="alert" className="text-destructive">
            {t.search.failed}
          </p>
        )}
        {rows &&
          (rows.length === 0 ? (
            <p className="text-muted-foreground">{t.search.none}</p>
          ) : (
            <ul
              aria-label={t.search.listLabel}
              className="max-h-56 divide-y overflow-y-auto rounded-xl border"
            >
              {rows.map((row) => (
                <li key={row.studentId}>
                  <button
                    type="button"
                    disabled={!anyStudent && row.blocked !== null}
                    onClick={() => onSelect(row)}
                    className="flex min-h-11 w-full flex-col items-start px-3 py-2 text-start outline-none focus-visible:bg-muted enabled:hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground"
                  >
                    <span className="font-semibold wrap-anywhere">{row.name}</span>
                    <span className="text-xs text-muted-foreground wrap-anywhere">{reason(row)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </div>
  );
}
