"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { Pagination } from "@/common/components/Pagination";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import { formatKrw, label } from "../format";
import { useCatalogRoutes } from "../queries";
import { useRouteNames } from "../route-names";
import { programName } from "../program-types";
import { listHref, parseRouteParams } from "../table-params";
import { RatePanel } from "./RatePanel";
import { RouteAddDialog } from "./RouteAddDialog";

// Mobile hides an inactive route; a route with no programs shows "Schools coming soon".
const flagged = (route: { active: boolean; programCount: number }) =>
  !route.active || route.programCount === 0;

const columns = [
  "route",
  "program",
  "active",
  "shownFor",
  "minTopik",
  "bankProof",
  "programs",
  "universities",
  "needsCheck",
] as const;
const numericColumns = new Set<string>([
  "minTopik",
  "programs",
  "universities",
  "needsCheck",
]);

export function RoutesView() {
  const { dictionary, locale } = useLocale();
  const t = dictionary.universityWorkspace;
  const { routeName } = useRouteNames();
  const [adding, setAdding] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  // Page and size live in the URL; replace, so paging adds no history entries.
  const { page, pageSize } = parseRouteParams(useSearchParams());
  const go = (next: { page: number; pageSize: number }) =>
    router.replace(listHref(pathname, next), { scroll: false });
  const { data, error } = useCatalogRoutes({ page, pageSize });
  // Keep the pagination row, with the last known total, while a page loads.
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  if (error) throw error;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.routes}
        description={t.routesDescription}
        actions={
          <Button
            type="button"
            className="grow sm:grow-0"
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden="true" />
            {t.routeEditor.addButton}
          </Button>
        }
      />
      <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
        <RatePanel />
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data ? (
              <TableSkeleton
                rows={pageSize}
                label={t.routesLabel}
                className="min-w-6xl"
                compact
                columns={[
                  {
                    label: t.routeColumns.route,
                    placeholder: "text",
                    width: "w-48",
                  },
                  {
                    label: t.routeColumns.program,
                    placeholder: "text",
                    width: "w-28",
                  },
                  {
                    label: t.routeColumns.active,
                    placeholder: "badge",
                    width: "w-16",
                  },
                  {
                    label: t.routeColumns.shownFor,
                    placeholder: "badge",
                    width: "w-24",
                  },
                  {
                    label: t.routeColumns.minTopik,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.routeColumns.bankProof,
                    placeholder: "text",
                    width: "w-28",
                  },
                  {
                    label: t.routeColumns.programs,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.routeColumns.universities,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.routeColumns.needsCheck,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                ]}
              />
            ) : (
              <>
                <Table className="min-w-6xl" aria-label={t.routesLabel} compact>
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead key={key} numeric={numericColumns.has(key)}>
                          {t.routeColumns[key]}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((route) => (
                      <TableRow key={route.id}>
                        <TableCell className="w-64">
                          <Link
                            href={`/routes/${encodeURIComponent(route.id)}`}
                            className="font-semibold text-primary-hover wrap-anywhere hover:underline"
                          >
                            {routeName(route.id)}
                          </Link>
                          {!route.active ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {t.routeEditor.hiddenOnMobile}
                            </p>
                          ) : (
                            flagged(route) && (
                              <Badge
                                variant="destructive"
                                className="mt-1 whitespace-normal text-xs"
                              >
                                {t.noProgramsHidden}
                              </Badge>
                            )
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {route.program ? (
                            programName(route.program, locale)
                          ) : (
                            <span className="text-muted-foreground">
                              {t.routeEditor.noProgram}
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={route.active ? "success" : "secondary"}
                            className="text-xs"
                          >
                            {route.active ? t.active : t.inactive}
                          </Badge>
                        </TableCell>
                        <TableCell className="min-w-64">
                          <div className="flex flex-wrap gap-1.5">
                            {route.educationLevels.length
                              ? route.educationLevels.map((level) => (
                                  <Badge
                                    key={level}
                                    variant="secondary"
                                    className="whitespace-normal text-xs"
                                  >
                                    {label(t.educationLevels, level)}
                                  </Badge>
                                ))
                              : "—"}
                          </div>
                        </TableCell>
                        <TableCell numeric>{route.minTopik ?? "—"}</TableCell>
                        <TableCell className="text-sm">
                          <p>
                            {t.bankProofRegional}:{" "}
                            {formatKrw(route.bankProofRegionalKrw)}
                          </p>
                          <p>
                            {t.bankProofCapital}:{" "}
                            {formatKrw(route.bankProofCapitalKrw)}
                          </p>
                        </TableCell>
                        <TableCell numeric className="font-semibold">
                          {route.programCount}
                        </TableCell>
                        <TableCell numeric className="font-semibold">
                          {route.universityCount}
                        </TableCell>
                        <TableCell numeric>
                          {route.needsCheckCount > 0 ? (
                            <Badge variant="warning" className="text-xs">
                              {route.needsCheckCount}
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
                    {t.routesEmpty}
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
                onPageChange={(next) => go({ page: next, pageSize })}
                onPageSizeChange={(size) => {
                  go({ page: 1, pageSize: size });
                }}
                tableLabel={t.routesLabel}
              />
            )}
          </CardContent>
        </Card>
      </div>
      <RouteAddDialog open={adding} onOpenChange={setAdding} />
    </main>
  );
}
