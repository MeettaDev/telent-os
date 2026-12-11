"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreVertical } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Pagination } from "@/common/components/Pagination";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import { deletePastExam, pastExamFileLink } from "../actions";
import { invalidatePastExams, usePastExams } from "../queries";
import { pastExamErrorKey, type PastExamRow } from "../schema";
import { formatDay } from "./formatDay";
import { PastExamDialog } from "./PastExamDialog";

const TABLE_PADDING =
  "[&>tbody>tr>td]:px-2.5! [&>thead>tr>th]:px-2.5! xl:[&>tbody>tr>td]:px-4! xl:[&>thead>tr>th]:px-4!";
const columns = ["student", "exam", "testDate", "level", "total", "file", "addedBy"] as const;

/** The Past exams card under the Students table: every student's history rows, newest test date first. */
export function PastExamsCard() {
  const { dictionary, locale } = useLocale();
  const t = dictionary.topikCalendar.pastExams;
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<PastExamRow | null>(null);
  const [deleting, setDeleting] = useState<PastExamRow | null>(null);
  const { data, error, refetch } = usePastExams(page);
  const rows = data?.rows ?? null;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const remove = useMutation({
    mutationFn: async (row: PastExamRow) => {
      const result = await deletePastExam({ id: row.id });
      // Deleting the last row of a page steps back to the previous one.
      if (rows?.length === 1 && page > 1) setPage(page - 1);
      await invalidatePastExams(queryClient);
      // Already gone (NOT_FOUND) reads as deleted: the refetch above dropped the row.
      if (!result.ok && result.error !== "NOT_FOUND") throw new Error(result.error);
    },
    onSuccess: () => toast.success(t.toasts.deleted),
    onError: (failure) => {
      const key = pastExamErrorKey[failure.message as keyof typeof pastExamErrorKey];
      toast.error((t.errors as Record<string, string>)[key] ?? t.errors.failed);
    },
    onSettled: () => setDeleting(null),
  });

  // The window opens first so the click's popup allowance survives the signing call.
  const openFile = async (row: PastExamRow) => {
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    const result = await pastExamFileLink({ id: row.id });
    if (result.ok && tab) tab.location.href = result.url;
    else {
      tab?.close();
      toast.error(t.errors.failed);
    }
  };

  const none = <span className="text-muted-foreground">—</span>;
  const text = (value: number | null) => (value === null ? none : String(value));
  const studentCell = (row: PastExamRow) =>
    !row.studentActive ? (
      <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold wrap-anywhere">
        {row.name}
        <Badge variant="secondary" className="text-xs">
          {dictionary.students.deactivation.badge}
        </Badge>
      </span>
    ) : (
      <Link
        href={`/students/${row.studentId}`}
        className="rounded-sm font-semibold wrap-anywhere hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {row.name}
      </Link>
    );
  const fileCell = (row: PastExamRow) =>
    row.file ? (
      <button
        type="button"
        onClick={() => void openFile(row)}
        aria-label={`${t.viewFile}: ${row.file.name}`}
        className="rounded-sm font-semibold text-primary-hover underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t.viewFile}
      </button>
    ) : (
      none
    );
  const menu = (row: PastExamRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t.rowActions.replace("{name}", () => row.examLabel)}
        >
          <MoreVertical aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setEditing(row)}>{t.edit}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setDeleting(row)}>{t.delete}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <section aria-labelledby="topik-past-exams-heading" className="space-y-4 pt-2">
      <h2 id="topik-past-exams-heading" className="text-xl font-bold">
        {t.title}
      </h2>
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
              className={TABLE_PADDING}
              columns={[
                { label: t.columns.student, placeholder: "text", width: "w-32" },
                { label: t.columns.exam, placeholder: "text", width: "w-24" },
                { label: t.columns.testDate, placeholder: "text", width: "w-24" },
                { label: t.columns.level, placeholder: "text", width: "w-8", numeric: true },
                { label: t.columns.total, placeholder: "text", width: "w-8", numeric: true },
                { label: t.columns.file, placeholder: "text", width: "w-16" },
                { label: t.columns.addedBy, placeholder: "text", width: "w-24" },
                { label: "", srOnlyLabel: true, placeholder: "button", width: "w-8" },
              ]}
            />
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">{t.empty}</p>
          ) : (
            <>
              <Table className={`hidden md:table ${TABLE_PADDING}`} aria-label={t.tableLabel} compact>
                <TableHeader>
                  <TableRow>
                    {columns.map((key) => (
                      <TableHead key={key} numeric={key === "level" || key === "total"}>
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
                    <TableRow key={row.id}>
                      <TableCell>{studentCell(row)}</TableCell>
                      <TableCell className="wrap-anywhere">{row.examLabel}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDay(row.testDate, locale)}</TableCell>
                      <TableCell numeric>{text(row.level)}</TableCell>
                      <TableCell numeric>{text(row.totalScore)}</TableCell>
                      <TableCell>{fileCell(row)}</TableCell>
                      <TableCell>{row.addedBy.name}</TableCell>
                      <TableCell>
                        <div className="flex justify-end">{menu(row)}</div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ul className="divide-y md:hidden" aria-label={t.tableLabel}>
                {rows.map((row) => (
                  <li key={row.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">{studentCell(row)}</div>
                      {menu(row)}
                    </div>
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                      {(
                        [
                          ["exam", row.examLabel],
                          ["testDate", formatDay(row.testDate, locale)],
                          ["level", text(row.level)],
                          ["total", text(row.totalScore)],
                          ["file", fileCell(row)],
                          ["addedBy", row.addedBy.name],
                        ] as const
                      ).map(([key, value]) => (
                        <div key={key} className="min-w-0">
                          <dt className="text-xs text-muted-foreground">{t.columns[key]}</dt>
                          <dd className="font-medium wrap-anywhere">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
              {data && data.total > data.pageSize && (
                <Pagination
                  currentPage={Math.min(page, pages)}
                  totalPages={pages}
                  totalRows={data.total}
                  pageSize={data.pageSize}
                  onPageChange={setPage}
                  tableLabel={t.tableLabel}
                />
              )}
            </>
          )}
        </CardContent>
      </Card>
      {editing && <PastExamDialog exam={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t.deleteConfirm.title}
        description={t.deleteConfirm.description}
        confirmLabel={t.deleteConfirm.confirm}
        pendingLabel={t.deleteConfirm.pending}
        cancelLabel={dictionary.topikCalendar.dialog.cancel}
        isPending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </section>
  );
}
