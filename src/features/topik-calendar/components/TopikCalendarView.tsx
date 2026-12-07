"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreVertical, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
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
import { restoreTopikSession, retireTopikSession } from "../actions";
import { invalidateTopikSessions, useTopikSessions } from "../queries";
import { topikActionErrorKey, type TopikSessionRow } from "../schema";
import { StudentsSection } from "./StudentsTable";
import { TopikSessionDialog } from "./TopikSessionDialog";

const columns = [
  "session",
  "registerBy",
  "test",
  "score",
  "pickedBy",
  "status",
] as const;

export function TopikCalendarView() {
  const { dictionary, locale } = useLocale();
  const t = dictionary.topikCalendar;
  const queryClient = useQueryClient();
  const [showRetired, setShowRetired] = useState(false);
  const [dialog, setDialog] = useState<
    { mode: "add" } | { mode: "edit"; session: TopikSessionRow } | null
  >(null);
  const [retiring, setRetiring] = useState<TopikSessionRow | null>(null);
  const { data, error } = useTopikSessions(showRetired);
  if (error) throw error;
  const rows = data?.rows ?? null; // the server sorts: upcoming first, then past

  const dateText = (date: string | null) =>
    date
      ? new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-US", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(`${date}T00:00:00Z`))
      : t.noDate;
  const nameOf = (row: TopikSessionRow) => row.label ?? t.defaultName;

  const changeState = useMutation({
    mutationFn: async ({
      row,
      kind,
    }: {
      row: TopikSessionRow;
      kind: "retire" | "restore";
    }) => {
      const result =
        kind === "retire"
          ? await retireTopikSession({ id: row.id })
          : await restoreTopikSession({ id: row.id });
      await invalidateTopikSessions(queryClient);
      if (!result.ok) throw new Error(result.error);
      return kind;
    },
    onSuccess: (kind) => {
      setRetiring(null);
      toast.success(kind === "retire" ? t.toasts.retired : t.toasts.restored);
    },
    onError: (failure) => {
      setRetiring(null);
      const key = topikActionErrorKey[failure.message as keyof typeof topikActionErrorKey];
      toast.error(
        key ? (t.errors as Record<string, string>)[key] : t.toasts.failed,
      );
    },
  });

  function actionsFor(row: TopikSessionRow) {
    const list: { key: string; label: string; run: () => void }[] = [];
    if (row.status === "retired") {
      list.push({
        key: "restore",
        label: t.restore,
        run: () => changeState.mutate({ row, kind: "restore" }),
      });
    } else {
      if (row.status === "upcoming" && !row.datesLocked)
        list.push({
          key: "edit",
          label: t.edit,
          run: () => setDialog({ mode: "edit", session: row }),
        });
      list.push({
        key: "retire",
        label: t.retire,
        run: () => setRetiring(row),
      });
    }
    return list;
  }

  function statusBadges(row: TopikSessionRow) {
    return (
      <div className="flex flex-wrap gap-1.5">
        <Badge
          variant={row.status === "upcoming" ? "success" : "secondary"}
          className="text-xs"
        >
          {t.status[row.status]}
        </Badge>
        {row.datesLocked && (
          <Badge variant="warning" className="text-xs">
            {t.status.datesLocked}
          </Badge>
        )}
      </div>
    );
  }

  const rowMenu = (row: TopikSessionRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t.rowActions.replace("{name}", () => nameOf(row))}
        >
          <MoreVertical aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {actionsFor(row).map((action) => (
          <DropdownMenuItem key={action.key} onSelect={action.run}>
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.topikCalendar}
        description={t.description}
        actions={
          <Button
            type="button"
            className="w-full sm:w-auto"
            onClick={() => setDialog({ mode: "add" })}
          >
            <Plus aria-hidden="true" />
            {t.add}
          </Button>
        }
      />
      <div className="space-y-4 px-4 pb-10 md:px-6 xl:px-8">
        <label className="inline-flex min-h-11 items-center gap-2.5 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={showRetired}
            onChange={(event) => setShowRetired(event.target.checked)}
          />
          {t.showRetired}
        </label>
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!rows ? (
              <TableSkeleton
                rows={3}
                label={t.tableLabel}
                compact
                className="min-w-4xl"
                columns={[
                  { label: t.columns.session, placeholder: "text", width: "w-40" },
                  { label: t.columns.registerBy, placeholder: "text", width: "w-24" },
                  { label: t.columns.test, placeholder: "text", width: "w-24" },
                  { label: t.columns.score, placeholder: "text", width: "w-24" },
                  { label: t.columns.pickedBy, placeholder: "text", width: "w-8", numeric: true },
                  { label: t.columns.status, placeholder: "badge", width: "w-24" },
                  { label: "", srOnlyLabel: true, placeholder: "button", width: "w-24" },
                ]}
              />
            ) : rows.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {t.empty}
              </p>
            ) : (
              <>
                <Table
                  className="hidden min-w-4xl md:table"
                  aria-label={t.tableLabel}
                  compact
                >
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead key={key} numeric={key === "pickedBy"}>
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
                      <TableRow
                        key={row.id}
                        className={row.status === "retired" ? "text-muted-foreground" : undefined}
                      >
                        <TableCell className="font-semibold">
                          {nameOf(row)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{dateText(row.registrationClosesOn)}</TableCell>
                        <TableCell className="whitespace-nowrap">{dateText(row.testDate)}</TableCell>
                        <TableCell className="whitespace-nowrap">{dateText(row.scoreReleaseOn)}</TableCell>
                        <TableCell numeric>{row.pickedBy}</TableCell>
                        <TableCell>{statusBadges(row)}</TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-1.5">
                            {actionsFor(row).map((action) => (
                              <Button
                                key={action.key}
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={changeState.isPending}
                                onClick={action.run}
                              >
                                {action.label}
                              </Button>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <ul className="divide-y md:hidden" aria-label={t.tableLabel}>
                  {rows.map((row) => (
                    <li
                      key={row.id}
                      className={
                        row.status === "retired"
                          ? "space-y-2 p-4 text-muted-foreground"
                          : "space-y-2 p-4"
                      }
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 font-semibold wrap-anywhere">
                          {nameOf(row)}
                        </p>
                        {actionsFor(row).length > 0 && rowMenu(row)}
                      </div>
                      {statusBadges(row)}
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm">
                        {(
                          [
                            ["registerBy", dateText(row.registrationClosesOn)],
                            ["test", dateText(row.testDate)],
                            ["score", dateText(row.scoreReleaseOn)],
                            ["pickedBy", String(row.pickedBy)],
                          ] as const
                        ).map(([key, value]) => (
                          <div key={key}>
                            <dt className="text-xs text-muted-foreground">
                              {t.columns[key]}
                            </dt>
                            <dd className="font-medium">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
        <StudentsSection />
      </div>
      {dialog && (
        <TopikSessionDialog
          key={dialog.mode === "edit" ? dialog.session.id : "add"}
          session={dialog.mode === "edit" ? dialog.session : undefined}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={retiring !== null}
        onOpenChange={(open) => {
          if (!open) setRetiring(null);
        }}
        title={t.retireConfirm.title.replace("{name}", () =>
          retiring ? nameOf(retiring) : "",
        )}
        description={t.retireConfirm.description}
        confirmLabel={t.retireConfirm.confirm}
        pendingLabel={t.retireConfirm.pending}
        cancelLabel={t.dialog.cancel}
        isPending={changeState.isPending}
        onConfirm={() =>
          retiring && changeState.mutate({ row: retiring, kind: "retire" })
        }
      />
    </main>
  );
}
