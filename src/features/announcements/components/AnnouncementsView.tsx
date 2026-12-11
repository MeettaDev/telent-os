"use client";

import { Plus } from "lucide-react";
import { Pagination } from "@/common/components/Pagination";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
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
import { formatTimestamp } from "@/features/universities/format";
import type { AnnouncementListItem } from "../schemas";

/** Text the view shows, already in the staff member's language (ux maps `announcements.*` onto it). */
export type AnnouncementsCopy = {
  title: string;
  description: string;
  newAnnouncement: string;
  columns: {
    announcement: string;
    sentBy: string;
    sent: string;
    students: string;
    phones: string;
  };
  /** "{reached} of {targeted}" with both placeholders. */
  phones: string;
  sending: string;
  unfinished: string;
  empty: string;
  emptyHint: string;
  error: string;
  retry: string;
};

type Props = {
  copy: AnnouncementsCopy;
  /** Undefined while loading, or when `error` is set. */
  data: { total: number; items: AnnouncementListItem[] } | undefined;
  error: boolean;
  onRetry: () => void;
  onNew: () => void;
  onOpen: (item: AnnouncementListItem) => void;
  page: number;
  /** Fixed by the server (20); the list has no rows-per-page select. */
  pageSize: number;
  onPageChange: (page: number) => void;
};

// Fixed column shares, so the table fits its card at 1280 px (cells truncate).
const columnWidth = {
  announcement: "w-[38%]",
  sentBy: "w-[15%]",
  sent: "w-[20%]",
  students: "w-[10%]",
  phones: "w-[17%]",
} as const;
const columns = ["announcement", "sentBy", "sent", "students", "phones"] as const;

const yangonTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Yangon",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// "12 Dec 2026, 09:30" in Myanmar time, as the Consultations list prints dates.
export function formatSent(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${formatTimestamp(iso)}, ${yangonTime.format(date)}`;
}

export function phonesText(
  item: AnnouncementListItem,
  copy: Pick<AnnouncementsCopy, "phones" | "sending" | "unfinished">,
) {
  if (item.status === "sending") return { text: copy.sending, warn: false };
  if (item.status === "unfinished") return { text: copy.unfinished, warn: true };
  return {
    text: copy.phones
      .replace("{reached}", String(item.phonesReached ?? 0))
      .replace("{targeted}", String(item.phonesTargeted ?? 0)),
    warn: false,
  };
}

export function AnnouncementsView({
  copy,
  data,
  error,
  onRetry,
  onNew,
  onOpen,
  page,
  pageSize,
  onPageChange,
}: Props) {
  const loading = !data && !error;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  const status = (
    <>
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-center gap-3 py-8 text-sm text-muted-foreground"
        >
          {copy.error}
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {copy.retry}
          </Button>
        </div>
      )}
      {data?.items.length === 0 && (
        <div className="px-4 py-12 text-center">
          <p className="text-sm font-semibold">{copy.empty}</p>
          <p className="mt-1 text-sm text-muted-foreground">{copy.emptyHint}</p>
        </div>
      )}
    </>
  );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button type="button" className="grow sm:grow-0" onClick={onNew}>
            <Plus aria-hidden="true" />
            {copy.newAnnouncement}
          </Button>
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {loading ? (
              <>
                <TableSkeleton
                  rows={pageSize}
                  label={copy.title}
                  className="hidden table-fixed text-sm md:table"
                  compact
                  columns={[
                    { label: copy.columns.announcement, placeholder: "text", width: "w-48" },
                    { label: copy.columns.sentBy, placeholder: "text", width: "w-20" },
                    { label: copy.columns.sent, placeholder: "text", width: "w-32" },
                    { label: copy.columns.students, placeholder: "text", width: "w-8", numeric: true },
                    { label: copy.columns.phones, placeholder: "text", width: "w-20" },
                  ]}
                />
                <div aria-hidden="true" className="divide-y md:hidden">
                  {Array.from({ length: Math.min(pageSize, 5) }, (_, index) => (
                    <div key={index} className="space-y-2 p-4">
                      <div className="h-4 w-40 rounded bg-muted motion-safe:animate-pulse" />
                      <div className="h-4 w-56 rounded bg-muted motion-safe:animate-pulse" />
                      <div className="h-4 w-32 rounded bg-muted motion-safe:animate-pulse" />
                    </div>
                  ))}
                </div>
              </>
            ) : error || !data || data.items.length === 0 ? (
              status
            ) : (
              <>
                <Table
                  aria-label={copy.title}
                  className="hidden table-fixed text-sm md:table"
                  compact
                >
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead
                          key={key}
                          className={columnWidth[key]}
                          numeric={key === "students"}
                        >
                          {copy.columns[key]}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((item) => {
                      const phones = phonesText(item, copy);
                      return (
                        <TableRow
                          key={item.id}
                          className="cursor-pointer"
                          onClick={() => onOpen(item)}
                        >
                          <TableCell>
                            <button
                              type="button"
                              title={item.title}
                              className="block w-full truncate text-left font-semibold hover:text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {item.title}
                            </button>
                            <span className="block truncate text-muted-foreground">
                              {item.body}
                            </span>
                          </TableCell>
                          <TableCell className="truncate">{item.sentByName}</TableCell>
                          <TableCell className="truncate text-muted-foreground">
                            {formatSent(item.sentAt)}
                          </TableCell>
                          <TableCell numeric>{item.recipients}</TableCell>
                          <TableCell
                            className={`truncate ${phones.warn ? "font-medium text-warning" : ""}`}
                          >
                            {phones.text}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <ul aria-label={copy.title} className="divide-y md:hidden">
                  {data.items.map((item) => {
                    const phones = phonesText(item, copy);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onOpen(item)}
                          className="w-full space-y-1 p-4 text-left focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="block truncate font-semibold">{item.title}</span>
                          <span className="block truncate text-sm text-muted-foreground">
                            {item.body}
                          </span>
                          <span className="block text-sm text-muted-foreground wrap-anywhere">
                            {item.sentByName} · {formatSent(item.sentAt)}
                          </span>
                          <span className="block text-sm">
                            <span className="text-muted-foreground">
                              {copy.columns.students}{" "}
                            </span>
                            <span className="tabular-nums">{item.recipients}</span>
                            {" · "}
                            <span className={phones.warn ? "font-medium text-warning" : ""}>
                              {phones.text}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {data && data.total > 0 && (
              <Pagination
                currentPage={Math.min(page, totalPages)}
                totalPages={totalPages}
                totalRows={data.total}
                pageSize={pageSize}
                onPageChange={onPageChange}
                tableLabel={copy.title}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
