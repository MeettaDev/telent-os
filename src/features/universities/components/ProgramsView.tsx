"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, MoreHorizontal, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { Pagination } from "@/common/components/Pagination";
import { SelectDropdown } from "@/common/components/SelectDropdown";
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
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { restoreProgram, retireProgram } from "../actions";
import { useCatalogOptions } from "@/features/task-templates/queries";
import {
  programListQuerySchema,
  type CatalogProgramListRow,
  type ProgramFilter,
  type ProgramListQuery,
} from "../catalog-schemas";
import { formatDate, label } from "../format";
import { invalidateUniversity, usePrograms } from "../queries";
import { ProgramDialog } from "./ProgramDialog";

const filters: ProgramFilter[] = ["all", "needsCheck", "noFields", "retired"];
const columns = [
  "university",
  "programType",
  "departments",
  "visa",
  "topik",
  "deadline",
  "status",
  "checked",
] as const;

// Query state in the URL: the same parsing as the list API, so a bad value falls back to its default.
const parseParams = (source: Iterable<[string, string]>): ProgramListQuery =>
  programListQuerySchema.parse(Object.fromEntries(source));

/** The page URL for a query; default values (page 1, size 5, no search or dropdown, filter "all") are left out. */
function programsHref(pathname: string, state: ProgramListQuery) {
  const search = new URLSearchParams();
  if (state.page !== 1) search.set("page", String(state.page));
  if (state.pageSize !== 5) search.set("pageSize", String(state.pageSize));
  if (state.q) search.set("q", state.q);
  if (state.visa) search.set("visa", state.visa);
  if (state.filter !== "all") search.set("filter", state.filter);
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** The offerings of one route: the Universities section of the route page. */
export function ProgramsView({ routeId }: { routeId: string }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.universityWorkspace;
  const p = t.programsPage;
  const ru = t.routeUniversities;
  const title = ru.title;
  const headingId = useId();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  // The route comes from the page, never from the URL.
  const params = { ...parseParams(useSearchParams()), routeId };
  const { page, pageSize, q, visa, filter } = params;
  const go = (patch: Partial<ProgramListQuery>) =>
    router.replace(programsHref(pathname, { ...params, ...patch }), {
      scroll: false,
    });
  const [input, setInput] = useState(q);
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  // The Visa dropdown, the table and the dialog all read the visa list from the catalog options.
  const visas = useCatalogOptions().data?.visas ?? [];
  // A search that changed from outside (a sidebar link, Back) replaces the typed text.
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    setInput(q);
    setLastTotal(null); // the total of the old search no longer applies
  }
  // The search reaches the URL after 1.8 s of no typing, once; a new search starts at page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = input.trim().normalize("NFC");
      if (next !== q) go({ q: next, page: 1 });
    }, 1800);
    return () => clearTimeout(timer);
    // `go` changes with every URL read; the timer restarts only on the typed text or the URL search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, q]);

  const { data, error, isFetching, refetch } = usePrograms(params);
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  // A page past the end shows the last page: send the URL there.
  const lastPage = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  useEffect(() => {
    if (data && page > lastPage) go({ page: lastPage });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, page, lastPage]);
  const searchId = useId();
  const searching =
    input.trim().normalize("NFC") !== q || (isFetching && !data && !error);

  // Add, or edit one row; open apart from `editing` so the title keeps its text while the dialog fades.
  const [editing, setEditing] = useState<CatalogProgramListRow | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [retiring, setRetiring] = useState<CatalogProgramListRow | null>(null);
  const [retireOpen, setRetireOpen] = useState(false);
  const busy = useRef(false); // sync guard for retire / restore
  const [busyId, setBusyId] = useState<string | null>(null);

  // Retire (after the confirm dialog) or restore; a stale version reloads the list and says so.
  async function setRetired(row: CatalogProgramListRow, retire: boolean) {
    if (busy.current) return;
    busy.current = true;
    setBusyId(row.id);
    try {
      const result = await (retire ? retireProgram : restoreProgram)({
        id: row.id,
        expectedVersion: row.version,
      });
      // Whatever the outcome, the list and the university page reload.
      await invalidateUniversity(queryClient, row.universityId);
      if (result.ok) toast.success(retire ? t.retire.done : t.retire.restored);
      else if (result.error === "STALE_VERSION") toast.error(t.editor.stale);
      else toast.error(t.editor.failed);
    } catch {
      toast.error(t.editor.failed);
    }
    busy.current = false;
    setBusyId(null);
    setRetireOpen(false);
  }

  const visaOptions = visas.map((v) => ({ value: v.id, label: v.code }));
  const visaCode = (id: string | null) =>
    id ? (visas.find((v) => v.id === id)?.code ?? id) : "—";
  const topik = (row: CatalogProgramListRow) =>
    row.topikRequirement ??
    (row.minTopik === null
      ? "—"
      : t.detail.topikLevel.replace("{n}", String(row.minTopik)));

  const head = (
    <div className="space-y-4 px-4 pb-4 md:px-6 xl:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="text-lg font-semibold leading-relaxed">
          {title}
        </h2>
        <Button
          type="button"
          className="grow sm:grow-0"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus aria-hidden="true" />
          {ru.add}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label={ru.filterLabel} className="flex flex-wrap gap-2">
          {filters.map((item) => (
            <Button
              key={item}
              type="button"
              variant="outline"
              aria-pressed={filter === item}
              className={cn(
                "h-auto min-h-9 whitespace-normal rounded-full px-4 py-1 text-sm",
                item === filter &&
                  "border-foreground bg-foreground text-background hover:bg-foreground/90",
              )}
              onClick={() => {
                if (item === filter) return;
                go({ filter: item, page: 1 });
                setLastTotal(null);
              }}
            >
              {p.filters[item]} {data?.counts[item]}
            </Button>
          ))}
        </nav>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:ms-auto sm:w-auto">
          <div className="w-full sm:w-40">
            <SelectDropdown
              ariaLabel={p.visaFilter}
              value={visa ?? ""}
              emptyLabel={p.allVisas}
              options={visaOptions}
              onValueChange={(next) => {
                go({ visa: next || null, page: 1 });
                setLastTotal(null);
              }}
            />
          </div>
          <div className="relative w-full min-w-0 sm:w-[26rem]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
            />
            <label htmlFor={searchId} className="sr-only">
              {p.search}
            </label>
            <Input
              id={searchId}
              type="search"
              maxLength={100}
              className="pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden"
              placeholder={p.search}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              aria-busy={searching}
            />
            {!searching && input && (
              <button
                type="button"
                aria-label={p.clearSearch}
                className="absolute right-2 top-1.5 flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => setInput("")}
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
            {searching && (
              <span
                role="status"
                aria-label={ru.searching}
                className="absolute right-3 top-3 text-muted-foreground"
              >
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <section aria-labelledby={headingId} className="pb-10">
      {head}
      <div className="px-4 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data && error ? (
              <div role="alert" className="space-y-3 py-12 text-center">
                <p className="text-sm text-muted-foreground">{ru.error}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refetch()}
                >
                  {ru.retry}
                </Button>
              </div>
            ) : !data ? (
              <TableSkeleton
                rows={pageSize}
                label={title}
                className="min-w-3xl"
                compact
                columns={[
                  ...columns.map((key) => ({
                    label: p.columns[key],
                    placeholder: (key === "status" ? "badge" : "text") as
                      "badge" | "text",
                    width:
                      key === "university"
                        ? "w-40"
                        : key === "departments" || key === "programType"
                          ? "w-32"
                          : "w-16",
                  })),
                  {
                    label: p.columns.actions,
                    srOnlyLabel: true,
                    placeholder: "button" as const,
                    width: "w-8",
                  },
                ]}
              />
            ) : (
              <>
                <Table
                  className="min-w-3xl text-sm [&>thead>tr>th]:px-3 [&>tbody>tr>td]:px-3"
                  aria-label={title}
                  compact
                >
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead key={key}>{p.columns[key]}</TableHead>
                      ))}
                      <TableHead>
                        <span className="sr-only">{p.columns.actions}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((row) => {
                      const retired = row.retiredAt !== null;
                      // One row per department; an offering with none is one row with a dash.
                      const departments = row.departments.length
                        ? row.departments
                        : [null];
                      const span = departments.length;
                      const type = row.programType;
                      const typeName = type
                        ? locale === "my"
                          ? type.nameMm?.trim() || type.nameEn
                          : type.nameEn
                        : null;
                      const edit = () => {
                        setEditing(row);
                        setDialogOpen(true);
                      };
                      return departments.map((department, index) => {
                        const first = index === 0;
                        return (
                          <TableRow
                            key={`${row.id}:${index}`}
                            className={cn(
                              // A group reads as one block: a line only under its last row.
                              index < span - 1 && "border-b-0",
                              span > 1 && "[tbody>&]:hover:bg-transparent",
                              retired && "text-muted-foreground",
                            )}
                          >
                            {first && (
                              <TableCell
                                rowSpan={span}
                                className="min-w-32 align-top"
                              >
                                <Link
                                  href={
                                    "/universities/" +
                                    encodeURIComponent(row.universityId)
                                  }
                                  className="font-semibold wrap-anywhere text-foreground hover:text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {row.universityName}
                                </Link>
                                <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                                  {row.universityNameKo || "—"}
                                </p>
                              </TableCell>
                            )}
                            {first && (
                              <TableCell
                                rowSpan={span}
                                className="min-w-28 align-top"
                              >
                                <button
                                  type="button"
                                  onClick={edit}
                                  className="block cursor-pointer rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {typeName ? (
                                    <Badge
                                      variant="secondary"
                                      className="text-xs"
                                    >
                                      {typeName}
                                    </Badge>
                                  ) : (
                                    "—"
                                  )}
                                  {row.degree && (
                                    <span className="mt-1 block text-xs text-muted-foreground">
                                      {label(t.degrees, row.degree)}
                                    </span>
                                  )}
                                </button>
                              </TableCell>
                            )}
                            <TableCell className="min-w-24 max-w-48 align-top wrap-anywhere">
                              {department ?? "—"}
                            </TableCell>
                            {first && (
                              <>
                                <TableCell
                                  rowSpan={span}
                                  className="whitespace-nowrap align-top"
                                >
                                  {visaCode(row.visaId)}
                                </TableCell>
                                <TableCell rowSpan={span} className="align-top">
                                  {topik(row)}
                                </TableCell>
                                <TableCell
                                  rowSpan={span}
                                  className="whitespace-nowrap align-top"
                                >
                                  {formatDate(row.deadline)}
                                </TableCell>
                                <TableCell rowSpan={span} className="align-top">
                                  <div className="flex flex-wrap gap-1.5">
                                    {retired ? (
                                      <Badge
                                        variant="secondary"
                                        className="text-xs"
                                      >
                                        {p.status.retired}
                                      </Badge>
                                    ) : row.confirmed ? (
                                      <Badge
                                        variant="success"
                                        className="text-xs"
                                      >
                                        {p.status.confirmed}
                                      </Badge>
                                    ) : (
                                      <Badge
                                        variant="destructive"
                                        className="text-xs"
                                      >
                                        {p.status.needsCheck}
                                      </Badge>
                                    )}
                                    {row.fields.length === 0 && (
                                      <Badge
                                        variant="warning"
                                        className="text-xs"
                                      >
                                        {t.allFields}
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell
                                  rowSpan={span}
                                  className="whitespace-nowrap align-top"
                                >
                                  {formatDate(row.checkedAt)}
                                </TableCell>
                                <TableCell
                                  rowSpan={span}
                                  className="w-12 text-right align-top"
                                >
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label={p.rowActions.replace(
                                          "{name}",
                                          [
                                            row.universityName,
                                            typeName,
                                            row.degree
                                              ? label(t.degrees, row.degree)
                                              : null,
                                          ]
                                            .filter(Boolean)
                                            .join(" · "),
                                        )}
                                      >
                                        <MoreHorizontal aria-hidden="true" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                      <DropdownMenuItem onSelect={edit}>
                                        {t.edit}
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        disabled={busyId !== null}
                                        onSelect={() =>
                                          retired
                                            ? void setRetired(row, false)
                                            : (setRetiring(row),
                                              setRetireOpen(true))
                                        }
                                      >
                                        {retired
                                          ? t.retire.restore
                                          : t.retire.action}
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </TableCell>
                              </>
                            )}
                          </TableRow>
                        );
                      });
                    })}
                  </TableBody>
                </Table>
                {data.total === 0 && (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    {filter === "all" && !visa && !q ? ru.emptyRoute : ru.empty}
                  </p>
                )}
              </>
            )}
            {lastTotal !== null && (
              <Pagination
                currentPage={page}
                totalPages={Math.max(1, Math.ceil(lastTotal / pageSize))}
                totalRows={lastTotal}
                pageSize={pageSize}
                onPageChange={(next) => go({ page: next })}
                onPageSizeChange={(size) => go({ pageSize: size, page: 1 })}
                tableLabel={title}
              />
            )}
          </CardContent>
        </Card>
      </div>
      <ProgramDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        universityId={editing?.universityId}
        universityName={editing?.universityName}
        visas={visas}
        program={editing}
        routeId={editing ? null : routeId}
      />
      <ConfirmDialog
        open={retireOpen}
        onOpenChange={setRetireOpen}
        title={t.retire.title}
        description={t.retire.description}
        cancelLabel={t.editor.cancel}
        confirmLabel={t.retire.action}
        pendingLabel={t.retire.pending}
        isPending={busyId !== null}
        onConfirm={() => retiring && void setRetired(retiring, true)}
      />
    </section>
  );
}
