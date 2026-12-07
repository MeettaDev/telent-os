import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type BookingCardStatus =
  "scheduled" | "cancelled" | "completed" | "no_show";

const statusVariant = {
  scheduled: "tint",
  cancelled: "destructive",
  completed: "success",
  no_show: "warning",
} as const;

type Props = {
  /** "Consultation booked". */
  title: string;
  status: BookingCardStatus;
  /** Localized status ("Scheduled", "Cancelled"). */
  statusLabel: string;
  /** Already formatted ("Wed, Aug 12 · 09:30 · Online"). */
  dateLine: string;
  /** "Open in Consultations" link, built by the caller (scheduled bookings only). */
  link?: ReactNode;
  className?: string;
};

/** Read-only booking card: no Add to calendar or Join on the admin. */
export function BookingCard({
  title,
  status,
  statusLabel,
  dateLine,
  link,
  className,
}: Props) {
  return (
    <div
      className={cn(
        "flex w-full max-w-sm flex-col gap-2 self-center rounded-2xl border border-border bg-card px-4 py-3",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground wrap-anywhere">
          {title}
        </p>
        <Badge variant={statusVariant[status]} className="text-xs">
          {statusLabel}
        </Badge>
      </div>
      <p className="text-sm font-semibold wrap-anywhere">{dateLine}</p>
      {link ? (
        <div className="text-sm font-semibold text-primary-hover">{link}</div>
      ) : null}
    </div>
  );
}
