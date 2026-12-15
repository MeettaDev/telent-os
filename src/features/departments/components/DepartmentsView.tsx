"use client";

import { useEffect, useId, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, MoreHorizontal, Plus, Search, X } from "lucide-react";
import { Pagination } from "@/common/components/Pagination";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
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
import { useDepartmentPage } from "../queries";
import {
  departmentListHref,
  parseDepartmentParams,
  type DepartmentListParams,
  type DepartmentRow,
} from "../schemas";
import {
  DepartmentNameDialog,
  type DepartmentNameTarget,
} from "./DepartmentNameDialog";
import { DepartmentDeleteDialog } from "./DepartmentDeleteDialog";
import { DepartmentUsageDialog } from "./DepartmentUsageDialog";

const columns = ["department", "universities", "routes", "inUse"] as const;
const numericColumns = new Set<string>(["universities", "routes", "inUse"]);

/** Departments (26.5): every department with its link counts. A row opens where it is used; the menu renames or deletes. */
export function DepartmentsView() {
  const { dictionary } = useLocale();
  const t = dictionary.departmentsPage;
  const router = useRouter();
  const pathname = usePathname();
  // Page, size and search live in the URL; replace, so changes add no history entries.
  const { page, pageSize, q } = parseDepartmentParams(useSearchParams());
  const go = (patch: Partial<DepartmentListParams>) =>
    router.replace(
      departmentListHref(pathname, { page, pageSize, q, ...patch }),
      { scroll: false },
    );
  const [input, setInput] = useState(q);
  const [nameTarget, setNameTarget] = useState<DepartmentNameTarget | null>(
    null,
  );
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [usage, setUsage] = useState<{ id: string; name: string } | null>(null);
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
  const { data, error, isFetching } = useDepartmentPage({ page, pageSize, q });
  // Keep the pagination row, with the last known total, while a page loads.
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  // A delete that emptied the last page: step back to the last page that has rows.
  useEffect(() => {
    if (data && data.rows.length === 0 && page > 1)
      router.replace(
        departmentListHref(pathname, {
          page: Math.max(1, Math.ceil(data.total / pageSize)), // 1 when nothing matches
          pageSize,
          q,
        }),
        { scroll: false },
      );
  }, [data, page, pageSize, q, pathname, router]);
  const searchId = useId();
  // Waiting out the debounce, or the request is in flight: the spinner replaces the clear button.
  const searching =
    input.trim().normalize("NFC") !== q || (isFetching && !data);
  if (error) throw error;

  const menu = (row: DepartmentRow) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t.rowActions.replace("{name}", row.name)}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-72">
        <DropdownMenuItem
          onSelect={() =>
            setNameTarget({ kind: "rename", id: row.id, name: row.name })
          }
        >
          {t.rename}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={row.linkCount > 0}
          className="flex-col items-start gap-0.5"
          onSelect={() => setDeleting({ id: row.id, name: row.name })}
        >
          {t.delete}
          {row.linkCount > 0 && (
            <span className="text-xs font-normal text-muted-foreground">
              {(row.linkCount === 1 ? t.deleteBlockedOne : t.deleteBlocked).replace(
                "{count}",
                String(row.linkCount),
              )}
            </span>
          )}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.departments}
        description={t.description}
        actions={
          <Button
            type="button"
            className="grow sm:grow-0"
            onClick={() => setNameTarget({ kind: "add" })}
          >
            <Plus aria-hidden="true" />
            {t.addButton}
          </Button>
        }
        toolbar={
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
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data ? (
              <TableSkeleton
                rows={pageSize}
                label={t.label}
                className="min-w-2xl"
                compact
                columns={[
                  {
                    label: t.columns.department,
                    placeholder: "text",
                    width: "w-48",
                  },
                  {
                    label: t.columns.universities,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.columns.routes,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.columns.inUse,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                ]}
              />
            ) : (
              <>
                <Table className="min-w-2xl" aria-label={t.label} compact>
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead key={key} numeric={numericColumns.has(key)}>
                          {t.columns[key]}
                        </TableHead>
                      ))}
                      <TableHead className="w-12">
                        <span className="sr-only">{t.columns.actions}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((row) => (
                      <TableRow
                        key={row.id}
                        className="cursor-pointer"
                        onClick={() => setUsage({ id: row.id, name: row.name })}
                      >
                        <TableCell>
                          <button
                            type="button"
                            className="text-left font-semibold text-primary-hover wrap-anywhere hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={(event) => {
                              event.stopPropagation();
                              setUsage({ id: row.id, name: row.name });
                            }}
                          >
                            {row.name}
                          </button>
                        </TableCell>
                        <TableCell numeric>{row.universityCount}</TableCell>
                        <TableCell numeric>{row.routeCount}</TableCell>
                        <TableCell numeric className="font-semibold">
                          {row.inUseCount}
                        </TableCell>
                        <TableCell
                          className="w-12 text-right"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {menu(row)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {data.total === 0 && (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    {q ? t.emptySearch : t.empty}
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
                tableLabel={t.label}
              />
            )}
          </CardContent>
        </Card>
      </div>
      <DepartmentNameDialog
        target={nameTarget}
        onClose={() => setNameTarget(null)}
        onGone={() => setNameTarget(null)}
      />
      {deleting && (
        <DepartmentDeleteDialog
          target={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
      {usage && (
        <DepartmentUsageDialog
          key={usage.id}
          id={usage.id}
          name={usage.name}
          onClose={() => setUsage(null)}
        />
      )}
    </main>
  );
}
