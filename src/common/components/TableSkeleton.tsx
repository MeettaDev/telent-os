"use client";

import type { ReactNode } from "react";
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

/**
 * One column of a loading table: its real title, and a placeholder shaped like its loaded cell.
 * `placeholder` sizes are Tailwind classes so they match the loaded table's widths.
 */
export type SkeletonColumn = {
  label: string;
  srOnlyLabel?: boolean;
  placeholder: "text" | "badge" | "button";
  width: string;
  numeric?: boolean; // a pure-number column: header and placeholder align right
  extra?: ReactNode; // e.g. room for a badge after a name
};

const shapes = {
  text: "h-4 rounded",
  badge: "h-[22px] rounded-full",
  button: "ml-auto h-8 rounded-md",
};

/**
 * The real table (same header, row height and cell padding) with pulsing placeholder rows,
 * shown while a query has no data yet. The pulse stops with reduced motion.
 */
export function TableSkeleton({
  label,
  columns: columnsProp,
  rows = 5,
  compact = false,
  className,
}: {
  label?: string;
  // shortcut: a bare count (generic bars, no titles) is the old form still used by the universities
  // screens; drop it once they pass their real columns.
  columns: SkeletonColumn[] | number;
  rows?: number;
  compact?: boolean;
  className?: string;
}) {
  const { dictionary } = useLocale();
  const columns =
    typeof columnsProp === "number"
      ? Array.from({ length: columnsProp }, (_, index): SkeletonColumn => ({
          label: String(index),
          placeholder: "text",
          width: "w-full max-w-40",
        }))
      : columnsProp;

  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">
        {dictionary.loadingPage}
      </p>
      <Table className={className} aria-label={label} compact={compact}>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.label} numeric={column.numeric}>
                {typeof columnsProp === "number" ? (
                  <div
                    aria-hidden="true"
                    className="h-3 w-16 rounded bg-muted motion-safe:animate-pulse"
                  />
                ) : column.srOnlyLabel ? (
                  <span className="sr-only">{column.label}</span>
                ) : (
                  column.label
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody aria-hidden="true" className="motion-safe:animate-pulse">
          {Array.from({ length: Math.max(1, rows) }, (_, row) => (
            <TableRow key={row}>
              {columns.map((column) => (
                <TableCell key={column.label}>
                  <div
                    className={cn(
                      "flex items-center gap-2",
                      column.numeric && "justify-end",
                    )}
                  >
                    <div
                      className={cn(
                        "bg-muted",
                        shapes[column.placeholder],
                        column.width,
                      )}
                    />
                    {column.extra}
                  </div>
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
