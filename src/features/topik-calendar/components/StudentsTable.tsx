"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { FormField } from "@/common/components/FormField";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import { useTopikSessions, useTopikStudents } from "../queries";
import type { TopikStudentRow as StudentRow } from "../schema";
import { EnterResultDialog } from "./EnterResultDialog";
import { formatDay } from "./formatDay";
import { RecordStudentDialog } from "./RecordStudentDialog";

const columns = ["student", "session", "level", "total", "result", "enteredBy", "recorded"] as const;
const numericColumns = new Set<string>(["level", "total"]);

/** The Students section under the sessions table: filter, table (cards under md), Record student, Enter result. */
export function StudentsSection() {
  const { dictionary, locale } = useLocale();
  const t = dictionary.topikCalendar.students;
  const defaultName = dictionary.topikCalendar.defaultName;
  const [session, setSession] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [recording, setRecording] = useState(false);
  const [entering, setEntering] = useState<StudentRow | null>(null);
  const { data, error, refetch } = useTopikStudents(session, page);
  const all = useTopikSessions(true);

  const rows = data?.rows ?? null;
  const sessionName = (label: string | null) => label ?? defaultName;
  const filterValue = session ?? data?.sessionId ?? "all";
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const enteredBy = (row: StudentRow) =>
    row.enteredBy.role === "student" ? t.byStudent : row.enteredBy.name;
  const levelText = (row: StudentRow) => (row.level === null ? t.result.none : String(row.level));
  const totalText = (row: StudentRow) => (row.totalScore === null ? t.result.none : String(row.totalScore));
  const resultBadge = (row: StudentRow) =>
    row.result === null ? (
      <span className="text-muted-foreground">{t.result.none}</span>
    ) : (
      <Badge variant={row.result === "passed" ? "success" : "warning"} className="text-xs">
        {row.result === "passed" ? t.result.passed : t.result.belowTarget}
      </Badge>
    );
  const sessionCell = (row: StudentRow) => (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {sessionName(row.session.label)}
      {row.session.retired && (
        <Badge variant="secondary" className="text-xs">
          {t.retired}
        </Badge>
      )}
    </span>
  );

  const action = (row: StudentRow) => {
    if (row.certificateSent) return null;
    return (
      <div className="flex flex-col items-end gap-1 max-md:items-start">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!row.resultOpen}
          aria-label={t.enterResultFor.replace("{name}", () => row.name)}
          onClick={() => setEntering(row)}
        >
          {t.enterResult}
        </Button>
        {!row.resultOpen && (
          <span className="text-xs text-muted-foreground">
            {t.opensOn.replace("{date}", () => formatDay(row.session.scoreReleaseOn, locale))}
          </span>
        )}
      </div>
    );
  };

  return (
    <section aria-labelledby="topik-students-heading" className="space-y-4 pt-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 id="topik-students-heading" className="text-xl font-bold">
          {t.title}
        </h2>
        <Button type="button" className="w-full sm:w-auto" onClick={() => setRecording(true)}>
          <Plus aria-hidden="true" />
          {t.record}
        </Button>
      </div>
      {data && (
        <div className="max-w-sm">
          <FormField id="topik-students-filter" label={t.filter.label}>
            <NativeSelect
              id="topik-students-filter"
              value={filterValue}
              onChange={(event) => {
                setSession(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">{t.filter.all}</option>
              {data.sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {sessionName(s.label)} · {formatDay(s.testDate, locale)}
                  {s.retired ? ` (${t.retired})` : ""}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
      )}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {error ? (
            <div role="alert" className="space-y-3 p-6 text-center text-sm">
              <p className="text-destructive">{t.loadFailed}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                {t.reload}
              </Button>
            </div>
          ) : !rows ? (
            <TableSkeleton
              rows={3}
              label={t.tableLabel}
              compact
              className="min-w-4xl"
              columns={[
                { label: t.columns.student, placeholder: "text", width: "w-32" },
                { label: t.columns.session, placeholder: "text", width: "w-32" },
                { label: t.columns.level, placeholder: "text", width: "w-8", numeric: true },
                { label: t.columns.total, placeholder: "text", width: "w-8", numeric: true },
                { label: t.columns.result, placeholder: "badge", width: "w-20" },
                { label: t.columns.enteredBy, placeholder: "text", width: "w-24" },
                { label: t.columns.recorded, placeholder: "text", width: "w-24" },
                { label: "", srOnlyLabel: true, placeholder: "button", width: "w-24" },
              ]}
            />
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">{t.empty}</p>
          ) : (
            <>
              <Table className="hidden min-w-4xl md:table" aria-label={t.tableLabel} compact>
                <TableHeader>
                  <TableRow>
                    {columns.map((key) => (
                      <TableHead key={key} numeric={numericColumns.has(key)}>
                        {t.columns[key]}
                      </TableHead>
                    ))}
                    <TableHead>
                      <span className="sr-only">{t.columns.actions}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={`${row.studentId}-${row.session.id}`}>
                      <TableCell className="font-semibold">
                        <a href={`/students/${row.studentId}`} className="underline-offset-2 hover:underline">
                          {row.name}
                        </a>
                      </TableCell>
                      <TableCell>{sessionCell(row)}</TableCell>
                      <TableCell numeric>{levelText(row)}</TableCell>
                      <TableCell numeric>{totalText(row)}</TableCell>
                      <TableCell>{resultBadge(row)}</TableCell>
                      <TableCell>{enteredBy(row)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDay(row.recordedAt.slice(0, 10), locale)}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end">{action(row)}</div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ul className="divide-y md:hidden" aria-label={t.tableLabel}>
                {rows.map((row) => (
                  <li key={`${row.studentId}-${row.session.id}`} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <a href={`/students/${row.studentId}`} className="min-w-0 font-semibold wrap-anywhere">
                        {row.name}
                      </a>
                      {resultBadge(row)}
                    </div>
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                      {(
                        [
                          ["session", sessionCell(row)],
                          ["level", levelText(row)],
                          ["total", totalText(row)],
                          ["enteredBy", enteredBy(row)],
                          ["recorded", formatDay(row.recordedAt.slice(0, 10), locale)],
                        ] as const
                      ).map(([key, value]) => (
                        <div key={key}>
                          <dt className="text-xs text-muted-foreground">{t.columns[key]}</dt>
                          <dd className="font-medium">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {action(row)}
                  </li>
                ))}
              </ul>
              {pages > 1 && (
                <nav
                  aria-label={t.tableLabel}
                  className="flex items-center justify-between gap-3 border-t px-4 py-2 text-sm"
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft aria-hidden="true" className="rtl:rotate-180" />
                    {t.pagination.previous}
                  </Button>
                  <span>
                    {t.pagination.page
                      .replace("{page}", String(page))
                      .replace("{pages}", String(pages))}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    {t.pagination.next}
                    <ChevronRight aria-hidden="true" className="rtl:rotate-180" />
                  </Button>
                </nav>
              )}
            </>
          )}
        </CardContent>
      </Card>
      {recording && data && all.data && (
        <RecordStudentDialog
          sessions={all.data.rows}
          today={data.today}
          onClose={() => setRecording(false)}
        />
      )}
      {entering && <EnterResultDialog row={entering} onClose={() => setEntering(null)} />}
    </section>
  );
}
