"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LoaderCircle, Plus, Search, X } from "lucide-react";
import {
  DEFAULT_PAGE_SIZE,
  Pagination,
  type PageSize,
} from "@/common/components/Pagination";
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
import type { UniversityFilter } from "../catalog-schemas";
import { label } from "../format";
import { useUniversities } from "../queries";
import { CatalogTabs } from "./CatalogTabs";
import { UniversityDialog } from "./UniversityDialog";

const filters: UniversityFilter[] = ["all", "needsCheck", "noFields"];
const columns = [
  "university",
  "region",
  "routes",
  "programs",
  "needsCheck",
] as const;

export function UniversitiesView() {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<UniversityFilter>("all");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
  // The search reaches the query key after 1.8 s of no typing; a new search starts at page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = input.trim().normalize("NFC");
      if (next !== q) {
        setQ(next);
        setPage(1);
        setLastTotal(null); // the total of the old search no longer applies
      }
    }, 1800);
    return () => clearTimeout(timer);
  }, [input, q]);
  const { data, error, isFetching } = useUniversities({
    page,
    pageSize,
    q,
    filter,
  });
  // Keep the pagination row, with the last known total, while a page loads.
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  // Waiting out the debounce, or the request is in flight: the spinner replaces the clear button.
  const searching =
    input.trim().normalize("NFC") !== q || (isFetching && !data);
  if (error) throw error;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.universities}
        description={t.description}
        actions={
          <>
            <label className="relative min-w-0 basis-full sm:w-72 sm:flex-1 sm:basis-auto">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
              />
              <span className="sr-only">{t.search}</span>
              <Input
                type="search"
                className={cn(
                  "pl-10",
                  "pr-10 [&::-webkit-search-cancel-button]:hidden",
                )}
                placeholder={t.search}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                aria-busy={searching}
              />
              {!searching && input && (
                <button
                  type="button"
                  aria-label={t.clearSearch}
                  className="absolute right-2 top-1.5 flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => setInput("")}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
              {searching && (
                <span
                  role="status"
                  aria-label={t.searching}
                  className="absolute right-3 top-3 text-muted-foreground"
                >
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                </span>
              )}
            </label>
            <Button type="button" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              {t.add}
            </Button>
          </>
        }
        toolbar={
          <div className="space-y-3">
            <CatalogTabs active="universities" />
            <nav aria-label={t.filterLabel} className="flex flex-wrap gap-2">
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
                    setFilter(item);
                    setPage(1);
                    setLastTotal(null);
                  }}
                >
                  {t.filters[item]} {data?.counts[item]}
                </Button>
              ))}
            </nav>
          </div>
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data ? (
              <TableSkeleton
                rows={pageSize}
                label={dictionary.sidebar.universities}
                className="min-w-4xl"
                compact
                columns={[
                  {
                    label: t.columns.university,
                    placeholder: "text",
                    width: "w-48",
                  },
                  {
                    label: t.columns.region,
                    placeholder: "text",
                    width: "w-24",
                  },
                  {
                    label: t.columns.routes,
                    placeholder: "badge",
                    width: "w-28",
                  },
                  {
                    label: t.columns.programs,
                    placeholder: "text",
                    width: "w-8",
                  },
                  {
                    label: t.columns.needsCheck,
                    placeholder: "text",
                    width: "w-8",
                  },
                ]}
              />
            ) : (
              <>
                <Table
                  className="min-w-4xl"
                  aria-label={dictionary.sidebar.universities}
                  compact
                >
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead key={key}>{t.columns[key]}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="w-72">
                          <Link
                            href={"/universities/" + encodeURIComponent(row.id)}
                            className="font-semibold wrap-anywhere hover:text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {row.name}
                          </Link>
                          <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">
                            {[row.nameKo, row.city]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </p>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            {row.region ? (
                              <span>{t.region[row.region]}</span>
                            ) : (
                              "—"
                            )}
                            {row.regionalVisa && (
                              <Badge variant="tint" className="text-xs">
                                {t.regionalVisa}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1.5">
                            {row.routes.length
                              ? row.routes.map((id) => (
                                  <Badge
                                    key={id}
                                    variant="secondary"
                                    className="whitespace-normal text-xs"
                                  >
                                    {label(t.routes, id)}
                                  </Badge>
                                ))
                              : "—"}
                          </div>
                        </TableCell>
                        <TableCell className="font-semibold">
                          {row.programCount}
                        </TableCell>
                        <TableCell>
                          {row.needsCheckCount > 0 ? (
                            <Badge variant="warning" className="text-xs">
                              {row.needsCheckCount}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {data.total === 0 && (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    {t.empty}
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
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
                tableLabel={dictionary.sidebar.universities}
              />
            )}
          </CardContent>
        </Card>
      </div>
      <UniversityDialog open={adding} onOpenChange={setAdding} />
    </main>
  );
}
