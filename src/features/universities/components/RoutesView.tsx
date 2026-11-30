"use client";

import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
import { formatKrw, label } from "../format";
import { useCatalogRoutes } from "../queries";
import { CatalogTabs } from "./CatalogTabs";

// Mobile hides a route that is inactive or has no programs.
const hidden = (route: { active: boolean; programCount: number }) =>
  !route.active || route.programCount === 0;

const columns = [
  "route",
  "active",
  "shownFor",
  "minTopik",
  "bankProof",
  "programs",
  "universities",
  "needsCheck",
] as const;

export function RoutesView() {
  const { data, error } = useCatalogRoutes();
  if (error) throw error;
  const routes = data ?? [];
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.universities}
        description={t.routesDescription}
        toolbar={<CatalogTabs active="routes" />}
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-4 lg:p-6">
            {!data ? (
              <TableSkeleton
                label={t.routesLabel}
                className="min-w-5xl"
                compact
                columns={[
                  { label: t.routeColumns.route, placeholder: "text", width: "w-48" },
                  { label: t.routeColumns.active, placeholder: "badge", width: "w-16" },
                  { label: t.routeColumns.shownFor, placeholder: "badge", width: "w-24" },
                  { label: t.routeColumns.minTopik, placeholder: "text", width: "w-8" },
                  { label: t.routeColumns.bankProof, placeholder: "text", width: "w-28" },
                  { label: t.routeColumns.programs, placeholder: "text", width: "w-8" },
                  { label: t.routeColumns.universities, placeholder: "text", width: "w-8" },
                  { label: t.routeColumns.needsCheck, placeholder: "text", width: "w-8" },
                ]}
              />
            ) : (
              <>
                <Table className="min-w-5xl" aria-label={t.routesLabel} compact>
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead key={key}>{t.routeColumns[key]}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {routes.map((route) => (
                      <TableRow
                        key={route.id}
                        className={cn(
                          "transition-colors hover:bg-muted/40",
                          hidden(route) && "bg-destructive-tint/20",
                        )}
                      >
                        <TableCell className="w-64">
                          <p className="font-semibold wrap-anywhere">
                            {label(t.routes, route.id)}
                          </p>
                          {hidden(route) && (
                            <Badge
                              variant="destructive"
                              className="mt-1 whitespace-normal text-xs"
                            >
                              {route.active ? t.noProgramsHidden : t.inactiveHidden}
                            </Badge>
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
                        <TableCell>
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
                        <TableCell>{route.minTopik ?? "—"}</TableCell>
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
                        <TableCell className="font-semibold">
                          {route.programCount}
                        </TableCell>
                        <TableCell className="font-semibold">
                          {route.universityCount}
                        </TableCell>
                        <TableCell className="font-semibold">
                          {route.needsCheckCount}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {routes.length === 0 && (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    {t.routesEmpty}
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
