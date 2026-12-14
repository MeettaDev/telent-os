"use client";

import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import { label } from "../format";
import { useRouteNames } from "../route-names";
import type { ImportPreview } from "../import/types";
import { issueText } from "./upload-text";

export function UploadPreviewStage({
  preview,
  stale,
  alreadyAdded,
}: {
  preview: ImportPreview;
  stale: boolean;
  alreadyAdded: boolean;
}) {
  const t = useLocale().dictionary.universityWorkspace;
  const { routeName } = useRouteNames();
  const imp = t.import;
  const { counts } = preview;
  const stats = [
    ["universities", counts.universities],
    ["programs", counts.programs],
    ["errors", counts.errors],
    ["warnings", counts.warnings],
  ] as const;
  return (
    <div className="space-y-4">
      {stale && (
        <Alert role="alert">
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          <AlertDescription>
            {alreadyAdded ? imp.preview.alreadyAdded : imp.preview.stale}
          </AlertDescription>
        </Alert>
      )}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([key, value]) => (
          <div
            key={key}
            className={cn(
              "rounded-xl border px-4 py-3",
              key === "errors" &&
                value > 0 &&
                "border-destructive/40 bg-destructive-tint text-destructive-foreground",
            )}
          >
            <dt className="text-sm text-muted-foreground">
              {imp.preview[key]}
            </dt>
            <dd className="text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p
        role="status"
        className={cn(
          "text-sm font-medium",
          counts.errors > 0 ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {counts.errors > 0 ? imp.preview.blocked : imp.preview.ready}
      </p>
      <div className="overflow-hidden rounded-xl border [&_thead]:border-t-0">
        <Table
          compact
          aria-label={imp.preview.tableLabel}
          className="min-w-4xl"
        >
          <TableHeader>
            <TableRow>
              {(
                [
                  "rows",
                  "university",
                  "program",
                  "route",
                  "visa",
                  "degree",
                  "departments",
                  "fields",
                ] as const
              ).map((key) => (
                <TableHead
                  key={key}
                  numeric={key === "rows"}
                  className={
                    key === "departments"
                      ? "min-w-44"
                      : key === "university"
                        ? "min-w-36"
                        : key === "program"
                          ? "min-w-32"
                          : undefined
                  }
                >
                  {imp.preview[key]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {preview.lines.map((line, index) => {
              const failed = line.errors.length > 0;
              return (
                <LineRows
                  key={index}
                  failed={failed}
                  hasWarnings={line.warnings.length > 0}
                  cells={
                    <>
                      <TableCell
                        numeric
                        className="whitespace-nowrap text-muted-foreground"
                      >
                        {line.rows.join(", ")}
                      </TableCell>
                      <TableCell className="font-semibold wrap-anywhere">
                        {line.university}
                      </TableCell>
                      <TableCell className="wrap-anywhere">
                        {line.program ?? (
                          <span className="text-muted-foreground">
                            {imp.preview.noProgram}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{routeName(line.route)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {line.visa ?? "—"}
                      </TableCell>
                      <TableCell>{label(t.degrees, line.degree)}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1.5">
                          {line.departments.length
                            ? line.departments.map((department) => (
                                <Badge
                                  key={department.name}
                                  variant="secondary"
                                  className="h-auto gap-1.5 whitespace-normal py-0.5 text-xs leading-normal"
                                >
                                  {department.name}
                                  {department.isNew && (
                                    <span className="rounded-md bg-amber-100 px-1.5 text-[0.7rem] uppercase text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                      {imp.preview.newBadge}
                                    </span>
                                  )}
                                </Badge>
                              ))
                            : "—"}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1.5">
                          {line.fields.length
                            ? line.fields.map((field) => (
                                <Badge
                                  key={field}
                                  variant="tint"
                                  className="h-auto whitespace-normal py-0.5 text-xs leading-normal"
                                >
                                  {label(t.fields, field)}
                                </Badge>
                              ))
                            : "—"}
                        </div>
                      </TableCell>
                    </>
                  }
                  problems={
                    failed ? (
                      <ul className="list-disc space-y-1 ps-5 text-sm font-medium">
                        {line.errors.map((issue, i) => (
                          <li key={i}>{issueText(imp, issue)}</li>
                        ))}
                      </ul>
                    ) : null
                  }
                  warnings={
                    line.warnings.length > 0 ? (
                      <ul className="list-disc space-y-1 ps-5 text-sm font-medium">
                        {line.warnings.map((warning, i) => (
                          <li key={i}>{issueText(imp, warning)}</li>
                        ))}
                      </ul>
                    ) : null
                  }
                />
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

// A line, plus a full-width row under it for its error reasons. Error lines are tinted red.
function LineRows({
  failed,
  hasWarnings,
  cells,
  problems,
  warnings,
}: {
  failed: boolean;
  hasWarnings: boolean;
  cells: React.ReactNode;
  problems: React.ReactNode;
  warnings: React.ReactNode;
}) {
  const t = useLocale().dictionary.universityWorkspace.import;
  return (
    <>
      <TableRow
        className={cn(
          failed &&
            "border-b-0 bg-destructive-tint/60 hover:bg-destructive-tint/60",
          !failed && hasWarnings && "border-b-0",
        )}
      >
        {cells}
      </TableRow>
      {problems && (
        <TableRow className="bg-destructive-tint/60 text-destructive-foreground hover:bg-destructive-tint/60">
          <TableCell colSpan={8}>
            {/* Stays in view while the table scrolls sideways on a phone. */}
            <div className="sticky start-0 w-[calc(100dvw-5rem)] sm:w-auto">
              <p className="sr-only">{t.preview.errorLine}</p>
              {problems}
            </div>
          </TableCell>
        </TableRow>
      )}
      {warnings && (
        <TableRow className="text-amber-800 dark:text-amber-300">
          <TableCell colSpan={8} className="pt-0">
            <div className="sticky start-0 w-[calc(100dvw-5rem)] sm:w-auto">
              {warnings}
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
