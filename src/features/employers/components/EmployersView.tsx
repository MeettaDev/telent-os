"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, LoaderCircle, Plus, Search, X } from "lucide-react";
import { Pagination } from "@/common/components/Pagination";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { formatDate } from "@/features/universities/format";
import { useEmployers } from "../queries";
import type { EmployerListQuery, EmployerRouteFilter } from "../schemas";
import { employersHref, parseEmployerParams } from "../table-params";
import { EmployerAddDialog } from "./EmployerAddDialog";

const chips = [
  { route: "all", count: "all" },
  { route: "e7m", count: "e7m" },
  { route: "root", count: "root" },
  { route: "care", count: "caregiver" },
] as const satisfies readonly {
  route: EmployerRouteFilter;
  count: string;
}[];
// Fixed column shares, so the table fits its card at 1280 px (cells truncate); min-w keeps the phone scroll.
const columnWidth = {
  company: "w-[20%]",
  fieldRegion: "w-[13%]",
  jobs: "w-[13%]",
  routes: "w-[20%]",
  partner: "w-[13%]",
  checked: "w-[21%]",
} as const;
const columns = [
  "company",
  "fieldRegion",
  "jobs",
  "routes",
  "partner",
  "checked",
] as const;

export function EmployersView() {
  const { dictionary } = useLocale();
  const t = dictionary.employers;
  const router = useRouter();
  const pathname = usePathname();
  // Everything lives in the URL; replace, so changes add no history entries.
  const state = parseEmployerParams(useSearchParams());
  const { page, pageSize, q, route, retired } = state;
  // An unknown ?route= counts as All: drop it from the URL (no history entry).
  const rawRoute = useSearchParams().get("route");
  useEffect(() => {
    if (rawRoute !== null && route === "all")
      router.replace(employersHref(pathname, state), { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawRoute, route]);
  // A change to q, route or retired starts at page 1.
  const go = (patch: Partial<EmployerListQuery>) =>
    router.replace(
      employersHref(pathname, {
        ...state,
        ...("page" in patch ? {} : { page: 1 }),
        ...patch,
      }),
      { scroll: false },
    );
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState(q);
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  // A search that changed from outside (Back, a link) replaces the typed text.
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    setInput(q);
    setLastTotal(null);
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = input.trim().normalize("NFC");
      if (next !== q) go({ q: next });
    }, 1800);
    return () => clearTimeout(timer);
    // `go` changes with every URL read; the timer restarts only on the typed text or the URL search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, q]);
  const { data, error, isFetching, refetch } = useEmployers(state);
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  // A page past the end shows the last page: send the URL there.
  const lastPage = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  useEffect(() => {
    if (data && page > lastPage) go({ page: lastPage });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, page, lastPage]);

  const searchId = useId();
  const searching =
    input.trim().normalize("NFC") !== q || (isFetching && !data);
  const title = dictionary.sidebar.employers;
  const hint = t.list;

  const skeleton = (
    <TableSkeleton
      rows={pageSize}
      label={title}
      className="min-w-3xl text-sm"
      compact
      columns={[
        { label: t.columns.company, placeholder: "text", width: "w-40" },
        { label: t.columns.fieldRegion, placeholder: "text", width: "w-32" },
        { label: t.columns.jobs, placeholder: "text", width: "w-48" },
        { label: t.columns.routes, placeholder: "badge", width: "w-24" },
        { label: t.columns.partner, placeholder: "badge", width: "w-20" },
        { label: t.columns.checked, placeholder: "text", width: "w-32" },
      ]}
    />
  );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={title}
        actions={
          <Button
            type="button"
            className="grow sm:grow-0"
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden="true" />
            {t.add}
          </Button>
        }
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label={t.filterLabel} className="flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <Button
                  key={chip.route}
                  type="button"
                  variant="outline"
                  aria-pressed={route === chip.route}
                  className={cn(
                    "h-8 rounded-full px-3 text-sm",
                    chip.route === route &&
                      "border-foreground bg-foreground text-background hover:bg-foreground/90",
                  )}
                  onClick={() => {
                    if (chip.route === route) return;
                    go({ route: chip.route });
                    setLastTotal(null);
                  }}
                >
                  {t.filters[chip.count]}{" "}
                  <span className="tabular-nums">
                    {data?.counts[chip.count]}
                  </span>
                </Button>
              ))}
            </nav>
            {/* Not a route chip: a separate toggle, never the dark selected fill. */}
            <Button
              type="button"
              variant="outline"
              aria-pressed={retired}
              className={cn(
                "h-8 rounded-full px-3 text-sm",
                retired && "bg-muted font-semibold",
              )}
              onClick={() => {
                go({ retired: !retired });
                setLastTotal(null);
              }}
            >
              {retired && <Check aria-hidden="true" className="size-4" />}
              {t.retired}
            </Button>
            <div className="relative w-full min-w-0 sm:ms-auto sm:w-80">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
              />
              <label htmlFor={searchId} className="sr-only">
                {t.search}
              </label>
              <Input
                id={searchId}
                type="search"
                maxLength={100}
                className="h-9 pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden"
                placeholder={t.search}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                aria-busy={searching}
              />
              {!searching && input && (
                <button
                  type="button"
                  aria-label={t.clearSearch}
                  className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => setInput("")}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
              {searching && (
                <span
                  role="status"
                  aria-label={t.searching}
                  className="absolute right-3 top-2.5 text-muted-foreground"
                >
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                </span>
              )}
            </div>
          </div>
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data && !error ? (
              skeleton
            ) : (
              <Table
                className="min-w-3xl table-fixed text-sm"
                aria-label={title}
                compact
              >
                <TableHeader>
                  <TableRow>
                    {columns.map((key) => (
                      <TableHead key={key} className={columnWidth[key]}>
                        {t.columns[key]}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!data ? (
                    <TableRow>
                      <TableCell colSpan={columns.length}>
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-center gap-3 py-6 text-sm text-muted-foreground"
                        >
                          {hint.loadError}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void refetch()}
                          >
                            {hint.retry}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : data.rows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={columns.length}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        {q
                          ? hint.noHit.replace("{q}", q)
                          : retired
                            ? hint.emptyRetired
                            : hint.empty}
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.rows.map((row) => {
                      const jobs = row.jobs.join(" · ");
                      return (
                        <TableRow key={row.id}>
                          <TableCell>
                            <Link
                              title={row.companyName}
                              href={"/employers/" + encodeURIComponent(row.id)}
                              className="block truncate font-semibold hover:text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {row.companyName}
                            </Link>
                          </TableCell>
                          <TableCell>
                            <span className="block truncate">
                              {row.field} ·{" "}
                              {(t.regions as Record<string, string>)[
                                row.region
                              ] ?? row.region}
                            </span>
                          </TableCell>
                          <TableCell>
                            <span
                              className="block truncate"
                              title={jobs || undefined}
                            >
                              {jobs || "–"}
                            </span>
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1 overflow-hidden">
                              {row.routes.map((id) => (
                                <Badge
                                  key={id}
                                  variant="secondary"
                                  className="px-2 py-0.5 text-xs"
                                >
                                  {t.routeChips[id]}
                                </Badge>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                row.partnerStatus === "agreement"
                                  ? "success"
                                  : "secondary"
                              }
                              className="px-2 py-0.5 text-xs"
                            >
                              {t.partner[row.partnerStatus]}
                            </Badge>
                          </TableCell>
                          <TableCell className="truncate text-muted-foreground">
                            {row.checkedBy.name} · {formatDate(row.checkedOn)}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            )}
            {lastTotal !== null && lastTotal > 0 && (
              <Pagination
                currentPage={Math.min(page, lastPage)}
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
      <EmployerAddDialog open={adding} onOpenChange={setAdding} />
    </main>
  );
}
