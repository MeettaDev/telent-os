"use client";

import { useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Pagination, usePagination } from "@/common/components/Pagination";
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
import type { CatalogUniversityRow } from "../catalog-schemas";
import { label } from "../format";
import { useUniversities } from "../queries";
import { CatalogTabs } from "./CatalogTabs";

const filters = ["all", "needsCheck", "noFields"] as const;
type Filter = (typeof filters)[number];

const matchesFilter = (row: CatalogUniversityRow, filter: Filter) =>
  filter === "all" ||
  (filter === "needsCheck" ? row.needsCheckCount : row.noFieldsCount) > 0;

export function UniversitiesView() {
  const { data, error } = useUniversities();
  const universities = data ?? [];
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const needle = query.trim().normalize("NFC").toLocaleLowerCase();
  const visible = universities.filter(
    (row) =>
      matchesFilter(row, filter) &&
      [row.name, row.nameKo, row.city].some((value) =>
        value?.normalize("NFC").toLocaleLowerCase().includes(needle),
      ),
  );
  const { pageRows, pagination } = usePagination(
    visible,
    filter + ":" + needle,
  );
  if (error) throw error;
  const columns = [
    "university",
    "region",
    "routes",
    "programs",
    "needsCheck",
  ] as const;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.universities}
        description={t.description}
        actions={
          <label className="relative min-w-0 basis-full sm:w-72 sm:flex-1 sm:basis-auto">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
            />
            <span className="sr-only">{t.search}</span>
            <Input
              type="search"
              className="pl-10"
              placeholder={t.search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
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
                  onClick={() => setFilter(item)}
                >
                  {t.filters[item]}{" "}
                  {
                    universities.filter((row) => matchesFilter(row, item))
                      .length
                  }
                </Button>
              ))}
            </nav>
          </div>
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-4 lg:p-6">
            {!data ? (
              <TableSkeleton
                label={dictionary.sidebar.universities}
                className="min-w-4xl"
                compact
                columns={[
                  { label: t.columns.university, placeholder: "text", width: "w-48" },
                  { label: t.columns.region, placeholder: "text", width: "w-24" },
                  { label: t.columns.routes, placeholder: "badge", width: "w-28" },
                  { label: t.columns.programs, placeholder: "text", width: "w-8" },
                  { label: t.columns.needsCheck, placeholder: "text", width: "w-8" },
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
                    {pageRows.map((row) => (
                      <TableRow
                        key={row.id}
                        className={cn(
                          "transition-colors hover:bg-muted/40",
                          row.needsCheckCount > 0 && "bg-destructive-tint/20",
                        )}
                      >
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
                        <TableCell
                          className={cn(
                            "font-semibold",
                            !row.needsCheckCount && "text-muted-foreground",
                          )}
                        >
                          {row.needsCheckCount}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pagination
                  {...pagination}
                  tableLabel={dictionary.sidebar.universities}
                />
                {visible.length === 0 && (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    {t.empty}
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
