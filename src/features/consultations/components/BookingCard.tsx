"use client";

import { Building2, ExternalLink, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ConsultationBooking } from "@/features/consultations/types";
import { useLocale } from "@/providers/locale-provider";

const statusVariant = {
  scheduled: "tint",
  delayed: "warning",
  completed: "success",
  cancelled: "secondary",
  no_show: "destructive",
} as const;

export function BookingCard({ booking }: { booking: ConsultationBooking }) {
  const t = useLocale().dictionary.consultations;
  const cancelled = booking.status === "cancelled";
  const ModeIcon = booking.mode === "online" ? Video : Building2;
  return (
    <article className="space-y-2 rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p
          className={`min-w-0 font-semibold wrap-anywhere ${cancelled ? "text-muted-foreground line-through" : ""}`}
        >
          {booking.studentName}
        </p>
        <Badge variant={statusVariant[booking.status]}>
          {t.status[booking.status]}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <Badge variant={booking.mode === "online" ? "purple" : "secondary"}>
          <ModeIcon className="mr-1 size-3.5" aria-hidden="true" />
          {t.mode[booking.mode]}
        </Badge>
        {booking.meetingLink && (
          <a
            href={booking.meetingLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-w-0 items-center gap-1 font-semibold text-primary-hover underline-offset-2 hover:underline"
          >
            <span className="truncate">{t.meetingLink}</span>
            <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
          </a>
        )}
      </div>
      {booking.completedByName && (
        <p className="text-sm text-muted-foreground">
          {t.completedBy.replace("{name}", booking.completedByName)}
        </p>
      )}
      {/* 03.5: Complete / No-show / Delayed / meeting link field go here. */}
    </article>
  );
}
