"use client";

import { MenuSelect } from "@/components/ui/menu-select";
import { useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export const PAGE_SIZES = [5, 10, 25, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 5;

type PaginationProps = {
  currentPage: number;
  onPageChange: (page: number) => void;
  /** Omit for a list with a fixed page size (Announcements, 20): no rows-per-page select. */
  onPageSizeChange?: (size: PageSize) => void;
  pageSize: number;
  tableLabel: string;
  totalPages: number;
  totalRows: number;
};

type PageItem = number | "ellipsis-left" | "ellipsis-right";

export function usePagination<T>(rows: readonly T[], resetKey = "") {
  const [position, setPosition] = useState<{
    page: number;
    resetKey: string;
    pageSize: PageSize;
  }>({ page: 1, resetKey, pageSize: DEFAULT_PAGE_SIZE });
  const { pageSize } = position;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage =
    position.resetKey === resetKey ? Math.min(position.page, totalPages) : 1;

  if (currentPage !== position.page || resetKey !== position.resetKey) {
    setPosition({ page: currentPage, resetKey, pageSize });
  }

  const offset = (currentPage - 1) * pageSize;
  return {
    offset,
    pageRows: rows.slice(offset, offset + pageSize),
    pagination: {
      currentPage,
      totalPages,
      totalRows: rows.length,
      pageSize,
      onPageChange: (page: number) => setPosition({ page, resetKey, pageSize }),
      onPageSizeChange: (size: PageSize) =>
        setPosition({ page: 1, resetKey, pageSize: size }),
    },
  };
}

export function Pagination({
  currentPage,
  onPageChange,
  onPageSizeChange,
  pageSize,
  tableLabel,
  totalPages,
  totalRows,
}: PaginationProps) {
  const { dictionary } = useLocale();
  const copy = dictionary.pagination;
  const selectId = useId();
  // Nothing to choose or page through while everything fits the smallest size.
  if (totalRows <= (onPageSizeChange ? PAGE_SIZES[0] : pageSize)) return null;

  const pages = getVisiblePages(currentPage, totalPages);

  return (
    <nav
      className="border-t px-4 py-3 lg:px-6"
      aria-label={copy.label.replace("{table}", tableLabel)}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <label htmlFor={selectId}>{copy.rowsPerPage}</label>
            <MenuSelect
              id={selectId}
              wrapperClassName="w-auto"
              value={String(pageSize)}
              onValueChange={(value) => onPageSizeChange(Number(value) as PageSize)}
              options={PAGE_SIZES.map((size) => ({
                value: String(size),
                label: String(size),
              }))}
            />
          </div>
        )}
        {totalPages > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <PageArrow
              disabled={currentPage === 1}
              label={copy.previous}
              onClick={() => onPageChange(currentPage - 1)}
            >
              <ChevronLeft />
            </PageArrow>
            {pages.map((page) =>
              typeof page === "number" ? (
                <button
                  aria-current={page === currentPage ? "page" : undefined}
                  aria-label={copy.page.replace("{page}", String(page))}
                  className={cn(
                    "flex size-11 cursor-pointer items-center justify-center rounded-xl text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/25",
                    page === currentPage
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-primary-tint hover:text-primary-hover",
                  )}
                  key={page}
                  onClick={() => onPageChange(page)}
                  type="button"
                >
                  {page}
                </button>
              ) : (
                <span
                  aria-hidden="true"
                  className="flex size-8 items-center justify-center text-lg font-semibold text-muted-foreground"
                  key={page}
                >
                  …
                </span>
              ),
            )}
            <PageArrow
              disabled={currentPage === totalPages}
              label={copy.next}
              onClick={() => onPageChange(currentPage + 1)}
            >
              <ChevronRight />
            </PageArrow>
          </div>
        )}
      </div>
    </nav>
  );
}

function PageArrow({
  children,
  disabled,
  label,
  onClick,
}: {
  children: React.ReactNode;
  disabled: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      className="flex size-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-foreground transition-colors hover:border-primary/40 hover:bg-primary-tint hover:text-primary-hover focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-35 [&_svg]:size-5"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

export function getVisiblePages(
  currentPage: number,
  totalPages: number,
): PageItem[] {
  if (totalPages <= 5)
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  if (currentPage <= 2) return [1, 2, 3, "ellipsis-right", totalPages];
  if (currentPage === 3) return [1, 2, 3, 4, "ellipsis-right", totalPages];
  if (currentPage >= totalPages - 1)
    return [1, "ellipsis-left", totalPages - 2, totalPages - 1, totalPages];
  if (currentPage === totalPages - 2)
    return [
      1,
      "ellipsis-left",
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  return [
    1,
    "ellipsis-left",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "ellipsis-right",
    totalPages,
  ];
}
