"use client";

import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { TableSkeleton } from "@/common/components/TableSkeleton";
import type { CatalogProgram } from "../catalog-schemas";
import { formatDate, formatKrw, label } from "../format";
import { CatalogNotFoundError, useUniversity } from "../queries";

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="pb-4">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function InfoRows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="divide-y">
      {rows.map(({ label, value }) => (
        <div
          key={label}
          className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-4 sm:gap-3"
        >
          <dt className="text-xs font-semibold leading-5 text-primary-hover">
            {label}
          </dt>
          <dd className="text-sm leading-5 wrap-anywhere sm:col-span-3">
            {value || "—"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const columns = [
  "route",
  "degree",
  "departments",
  "fields",
  "topik",
  "bankProof",
  "deadline",
  "status",
  "checked",
] as const;

export function UniversityDetail({ id }: { id: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const { data: university, error } = useUniversity(id);
  if (error instanceof CatalogNotFoundError) notFound();
  if (error) throw error;
  if (!university)
    return (
      <main id="main-content">
        <WorkspacePageHeader
          title={
            <span
              aria-hidden="true"
              className="block h-8 w-56 rounded bg-muted motion-safe:animate-pulse"
            />
          }
          breadcrumbLabel={dictionary.sidebar.universities}
          breadcrumbs={[
            { label: dictionary.sidebar.universities, href: "/universities" },
          ]}
        />
        <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
          <Panel title={t.facts.title}>
            <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
              {columns.slice(0, 5).map((key) => (
                <div key={key} className="h-5 w-full max-w-md rounded bg-muted" />
              ))}
            </div>
          </Panel>
          <Panel title={t.programsLabel}>
            <TableSkeleton
              label={t.programsLabel}
              className="min-w-5xl text-sm leading-5"
              columns={columns.map((key) => ({
                label: t.programColumns[key],
                placeholder: key === "status" ? "badge" : "text",
                width: "w-24",
              }))}
            />
          </Panel>
        </div>
      </main>
    );
  const { programs } = university;

  const bankProof = (program: CatalogProgram) =>
    program.bankProofKrw !== null ? (
      formatKrw(program.bankProofKrw)
    ) : program.routeBankProofKrw !== null ? (
      <>
        {formatKrw(program.routeBankProofKrw)}{" "}
        <Badge variant="secondary" className="text-xs">
          {t.routeMarker}
        </Badge>
      </>
    ) : (
      "—"
    );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={university.name}
        breadcrumbLabel={dictionary.sidebar.universities}
        breadcrumbs={[
          { label: dictionary.sidebar.universities, href: "/universities" },
          { label: university.name },
        ]}
      />
      <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
        <Panel title={t.facts.title}>
          <InfoRows
            rows={[
              { label: t.facts.nameKo, value: university.nameKo ?? "" },
              { label: t.facts.city, value: university.city ?? "" },
              {
                label: t.facts.region,
                value: university.region ? t.region[university.region] : "",
              },
              {
                label: t.facts.ownership,
                value: university.ownership
                  ? t.ownership[university.ownership]
                  : "",
              },
              {
                label: t.facts.regionalVisa,
                value: university.regionalVisa ? t.facts.yes : t.facts.no,
              },
            ]}
          />
        </Panel>
        <Panel
          title={t.programsTitle.replace("{count}", String(programs.length))}
        >
          {programs.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t.noProgramsList}
            </p>
          ) : (
            <Table
              className="min-w-5xl text-sm leading-5"
              aria-label={t.programsLabel}
            >
              <TableHeader>
                <TableRow>
                  {columns.map((key) => (
                    <TableHead key={key} className="px-4">
                      {t.programColumns[key]}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {programs.map((program) => {
                  const noFields = program.fields.length === 0;
                  return (
                    <TableRow
                      key={program.id}
                      className={cn(
                        // One tint per row: needs-check wins over no-fields.
                        program.confirmed
                          ? noFields && "bg-warning/10"
                          : "bg-destructive-tint/20",
                      )}
                    >
                      <TableCell className="px-4 py-3 align-top">
                        <p className="font-semibold wrap-anywhere">
                          {label(t.routes, program.routeId)}
                        </p>
                        {(program.source || program.note) && (
                          <div className="mt-1 space-y-0.5 text-xs font-normal text-muted-foreground wrap-anywhere">
                            {program.source && (
                              <p>
                                {t.source}: {program.source}
                              </p>
                            )}
                            {program.note && (
                              <p>
                                {t.note}: {program.note}
                              </p>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top">
                        {label(t.degrees, program.degree)}
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top wrap-anywhere">
                        {program.departments.join(", ") || "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top">
                        {noFields ? (
                          <Badge variant="warning" className="text-xs">
                            {t.allFields}
                          </Badge>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {program.fields.map((field) => (
                              <Badge
                                key={field}
                                variant="secondary"
                                className="text-xs"
                              >
                                {field}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top wrap-anywhere">
                        {program.topikRequirement ?? program.minTopik ?? "—"}
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top">
                        {bankProof(program)}
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top">
                        <p>{formatDate(program.deadline)}</p>
                        {program.rounds && (
                          <p className="mt-1 text-xs text-muted-foreground wrap-anywhere">
                            {program.rounds}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top">
                        <Badge
                          variant={
                            program.confirmed ? "success" : "destructive"
                          }
                          className="text-xs"
                        >
                          {program.confirmed ? t.confirmed : t.needsCheck}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-4 py-3 align-top whitespace-nowrap">
                        {formatDate(program.checkedAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>
    </main>
  );
}
