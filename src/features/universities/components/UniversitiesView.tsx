"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, Plus, Search, Upload, X } from "lucide-react";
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
import type { UniversityFilter } from "../catalog-schemas";
import { useRouteNames } from "../route-names";
import { useUniversities, type UniversityListParams } from "../queries";
import { listHref, parseUniversityParams } from "../table-params";
import { ExportUniversitiesMenu } from "./ExportUniversitiesMenu";
import { UniversityDialog } from "./UniversityDialog";
import { UploadUniversitiesDialog } from "./UploadUniversitiesDialog";

const filters: UniversityFilter[] = ["all", "needsCheck", "noFields"];
const columns = [
  "university",
  "region",
  "routes",
  "programs",
  "needsCheck",
] as const;
const numericColumns = new Set<string>(["programs", "needsCheck"]);

/** 40px campus thumbnail; initials on the muted background when there is no photo or the link fails. Decorative: the name beside it is the text. */
function UniversityThumb({
  name,
  photoUrl,
}: {
  name: string;
  photoUrl: string | null;
}) {
  const [failed, setFailed] = useState(false);
  const base = "size-10 shrink-0 rounded-md";
  if (photoUrl && !failed)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- public content-bucket link, no loader configured
      <img
        src={photoUrl}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={cn(base, "object-cover")}
      />
    );
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={cn(
        base,
        "flex items-center justify-center bg-muted text-sm font-semibold text-muted-foreground",
      )}
    >
      {initials || "?"}
    </span>
  );
}

export function UniversitiesView() {
  const { dictionary } = useLocale();
  const { routeName } = useRouteNames();
  const t = dictionary.universityWorkspace;
  const router = useRouter();
  const pathname = usePathname();
  // Page, size, search and filter live in the URL; replace, so changes add no history entries.
  const { page, pageSize, q, filter } =
    parseUniversityParams(useSearchParams());
  const go = (patch: Partial<UniversityListParams>) =>
    router.replace(
      listHref(pathname, { page, pageSize, q, filter, ...patch }),
      { scroll: false },
    );
  const [input, setInput] = useState(q);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [lastTotal, setLastTotal] = useState<number | null>(null);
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
  const { data, error, isFetching } = useUniversities({
    page,
    pageSize,
    q,
    filter,
  });
  // Keep the pagination row, with the last known total, while a page loads.
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  // Waiting out the debounce, or the request is in flight: the spinner replaces the clear button.
  const searchId = useId();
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
            <ExportUniversitiesMenu />
            <Button
              type="button"
              variant="outline"
              className="grow sm:grow-0"
              onClick={() => setUploading(true)}
            >
              <Upload aria-hidden="true" />
              {t.import.button}
            </Button>
            <Button
              type="button"
              className="grow sm:grow-0"
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" />
              {t.add}
            </Button>
          </>
        }
        toolbar={
          <div className="flex flex-wrap items-center gap-3">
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
                    go({ filter: item, page: 1 });
                    setLastTotal(null);
                  }}
                >
                  {t.filters[item]} {data?.counts[item]}
                </Button>
              ))}
            </nav>
            <div className="relative w-full min-w-0 sm:ms-auto sm:w-96">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
              />
              <label htmlFor={searchId} className="sr-only">
                {t.search}
              </label>
              <Input
                id={searchId}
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
            </div>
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
                    numeric: true,
                  },
                  {
                    label: t.columns.needsCheck,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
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
                        <TableHead key={key} numeric={numericColumns.has(key)}>
                          {t.columns[key]}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="w-72">
                          <div className="flex items-center gap-3">
                            {/* key: a refreshed link resets a failed image */}
                            <UniversityThumb
                              key={row.photoUrl ?? "none"}
                              name={row.name}
                              photoUrl={row.photoUrl}
                            />
                            <div className="min-w-0">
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
                            </div>
                          </div>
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
                                    {routeName(id)}
                                  </Badge>
                                ))
                              : "—"}
                          </div>
                        </TableCell>
                        <TableCell numeric className="font-semibold">
                          {row.programCount}
                        </TableCell>
                        <TableCell numeric>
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
                onPageChange={(next) => go({ page: next })}
                onPageSizeChange={(size) => {
                  go({ pageSize: size, page: 1 });
                }}
                tableLabel={dictionary.sidebar.universities}
              />
            )}
          </CardContent>
        </Card>
      </div>
      <UniversityDialog open={adding} onOpenChange={setAdding} />
      <UploadUniversitiesDialog open={uploading} onOpenChange={setUploading} />
    </main>
  );
}
