import Link from "next/link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ContentStatusBadge, type ContentStatus } from "./ContentStatusBadge";

/** One list row, already formatted and localized by ContentView. */
export type ContentTableRow = {
  id: string;
  href: string;
  title: string;
  /** "{Kind} · {Category} · {Language}" */
  titleMeta: string;
  /** "Featured" or "Stories & Guides" */
  where: string;
  /** "Results · {routes}" or "—" */
  whereMeta: string;
  trust: string;
  /** "warn" renders the Source missing text in the warning colour. */
  trustTone?: "warn";
  /** Last editor's name. */
  trustMeta: string;
  status: ContentStatus;
  statusLabel: string;
  /** Last update date. */
  updated: string;
  featured: boolean;
};

export type ContentTableLabels = {
  table: string;
  title: string;
  where: string;
  trust: string;
  status: string;
  action: string;
  edit: string;
  featured: string;
};

// Fixed shares so the table fits its card at 1280 px (cells truncate).
const widths = {
  title: "w-[28%]",
  where: "w-[21%]",
  trust: "w-[19%]",
  status: "w-[18%]",
  action: "w-[14%]",
} as const;

/** Rows as a table from 768 px, stacked cards below. Body only: the card, empty and error states stay in ContentView. */
export function ContentTable({
  rows,
  labels,
}: {
  rows: readonly ContentTableRow[];
  labels: ContentTableLabels;
}) {
  const heads = ["title", "where", "trust", "status", "action"] as const;
  return (
    <>
      <Table
        aria-label={labels.table}
        className="hidden table-fixed text-sm md:table"
        compact
      >
        <TableHeader>
          <TableRow>
            {heads.map((key) => (
              <TableHead
                key={key}
                className={cn(widths[key], key === "action" && "text-right")}
              >
                {labels[key]}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <Link
                  href={row.href}
                  title={row.title}
                  className="block truncate font-semibold hover:text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {row.title}
                </Link>
                <span className="block truncate text-muted-foreground">
                  {row.titleMeta}
                </span>
              </TableCell>
              <TableCell>
                <span className="block truncate">{row.where}</span>
                <span className="block truncate text-muted-foreground">
                  {row.whereMeta}
                </span>
              </TableCell>
              <TableCell>
                <span
                  className={cn(
                    "block truncate",
                    row.trustTone === "warn" && "font-medium text-warning",
                  )}
                >
                  {row.trust}
                </span>
                <span className="block truncate text-muted-foreground">
                  {row.trustMeta}
                </span>
              </TableCell>
              <TableCell>
                <ContentStatusBadge
                  status={row.status}
                  label={row.statusLabel}
                />
                <span className="mt-0.5 block truncate text-muted-foreground">
                  {row.updated}
                </span>
              </TableCell>
              <TableCell className="text-right">
                <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-0.5">
                  {row.featured && (
                    <span className="whitespace-nowrap text-xs text-muted-foreground">
                      {labels.featured}
                    </span>
                  )}
                  <Link
                    href={row.href}
                    className="whitespace-nowrap font-semibold hover:text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {labels.edit}
                  </Link>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ul aria-label={labels.table} className="divide-y md:hidden">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              href={row.href}
              className="block space-y-1 p-4 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0 font-semibold wrap-anywhere">
                  {row.title}
                </span>
                <ContentStatusBadge
                  status={row.status}
                  label={row.statusLabel}
                />
              </span>
              <span className="block text-sm text-muted-foreground wrap-anywhere">
                {row.titleMeta}
              </span>
              <span className="block text-sm wrap-anywhere">
                {row.where}
                {row.whereMeta !== "—" && (
                  <span className="text-muted-foreground">
                    {" · "}
                    {row.whereMeta}
                  </span>
                )}
              </span>
              <span className="block text-sm wrap-anywhere">
                <span
                  className={cn(row.trustTone === "warn" && "font-medium text-warning")}
                >
                  {row.trust}
                </span>
                <span className="text-muted-foreground">
                  {" · "}
                  {row.trustMeta} · {row.updated}
                </span>
              </span>
              <span className="flex items-center justify-between pt-1 text-sm">
                <span className="text-muted-foreground">
                  {row.featured ? labels.featured : ""}
                </span>
                <span className="font-semibold">{labels.edit}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
