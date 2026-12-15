"use client";

import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { CatalogProgramListRow } from "../catalog-schemas";
import { formatDate, label } from "../format";

/** One offering of a route as table rows: one row per department, the other cells spanning the group. */
export function OfferingRows({
  row,
  visaCode,
  topik,
  busy,
  onEdit,
  onRetire,
  onRestore,
}: {
  row: CatalogProgramListRow;
  visaCode: string;
  topik: string;
  /** A retire or restore is running: the menu action is disabled. */
  busy: boolean;
  onEdit: () => void;
  onRetire: () => void;
  onRestore: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.universityWorkspace;
  const p = t.programsPage;
  const retired = row.retiredAt !== null;
  // One row per department; an offering with none is one row with a dash.
  const departments = row.departments.length ? row.departments : [null];
  const span = departments.length;
  const type = row.programType;
  const typeName = type
    ? locale === "my"
      ? type.nameMm?.trim() || type.nameEn
      : type.nameEn
    : null;
  return (
    <>
      {departments.map((department, index) => {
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
              <TableCell rowSpan={span} className="min-w-32 align-top">
                <Link
                  href={"/universities/" + encodeURIComponent(row.universityId)}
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
              <TableCell rowSpan={span} className="min-w-28 align-top">
                <button
                  type="button"
                  onClick={onEdit}
                  className="block cursor-pointer rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {typeName ? (
                    <Badge variant="secondary" className="text-xs">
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
                  {visaCode}
                </TableCell>
                <TableCell rowSpan={span} className="align-top">
                  {topik}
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
                      <Badge variant="secondary" className="text-xs">
                        {p.status.retired}
                      </Badge>
                    ) : row.confirmed ? (
                      <Badge variant="success" className="text-xs">
                        {p.status.confirmed}
                      </Badge>
                    ) : (
                      <Badge variant="destructive" className="text-xs">
                        {p.status.needsCheck}
                      </Badge>
                    )}
                    {row.fields.length === 0 && (
                      <Badge variant="warning" className="text-xs">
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
                <TableCell rowSpan={span} className="w-12 text-right align-top">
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
                            row.degree ? label(t.degrees, row.degree) : null,
                          ]
                            .filter(Boolean)
                            .join(" · "),
                        )}
                      >
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={onEdit}>
                        {t.edit}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={busy}
                        onSelect={() => (retired ? onRestore() : onRetire())}
                      >
                        {retired ? t.retire.restore : t.retire.action}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </>
            )}
          </TableRow>
        );
      })}
    </>
  );
}
