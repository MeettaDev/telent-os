"use client";

import { Building2, ExternalLink, Video } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { BookingActions } from "@/features/consultations/components/BookingActions";
import type { ConsultationBooking } from "@/features/consultations/types";
import { useLocale } from "@/providers/locale-provider";

const statusVariant = {
  scheduled: "tint",
  delayed: "warning",
  completed: "success",
  cancelled: "secondary",
  no_show: "destructive",
} as const;

// Yangon is UTC+6:30; completedAt arrives as a UTC instant.
const yangonTime = (iso: string) =>
  new Date(Date.parse(iso) + 6.5 * 3_600_000).toISOString().slice(11, 16);

export function BookingCard({
  booking,
  startsAt,
}: {
  booking: ConsultationBooking;
  startsAt: string;
}) {
  const t = useLocale().dictionary.consultations;
  const cancelled = booking.status === "cancelled";
  const ModeIcon = booking.mode === "online" ? Video : Building2;
  return (
    <article
      tabIndex={-1}
      className="space-y-2 rounded-xl border bg-card p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Link
          href={"/students/" + booking.studentId}
          className={`min-w-0 cursor-pointer rounded-sm font-semibold wrap-anywhere hover:text-primary-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${cancelled ? "text-muted-foreground line-through" : ""}`}
        >
          {booking.studentName}
        </Link>
        <Badge variant={statusVariant[booking.status]}>
          {t.status[booking.status]}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <Badge variant={booking.mode === "online" ? "purple" : "secondary"}>
          <ModeIcon className="mr-1 size-3.5" aria-hidden="true" />
          {t.mode[booking.mode]}
        </Badge>
        {booking.purpose === "interview_practice" && (
          <Badge variant="purple">{t.purpose.interviewPractice}</Badge>
        )}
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
        {booking.status === "completed" && (
          <Link
            href={"/students/" + booking.studentId + "/plan"}
            className="inline-flex items-center gap-1 font-semibold text-primary-hover underline-offset-2 hover:underline"
          >
            {t.writePlan}
          </Link>
        )}
      </div>
      {booking.completedByName && booking.completedAt && (
        <p className="text-sm text-muted-foreground">
          {t.completedBy
            .replace("{name}", booking.completedByName)
            .replace("{time}", yangonTime(booking.completedAt))}
        </p>
      )}
      {(booking.status === "scheduled" || booking.status === "delayed") && (
        <BookingActions booking={booking} startsAt={startsAt} />
      )}
    </article>
  );
}
