"use client";

import { useState } from "react";
import { Lock, X } from "lucide-react";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { BookingCard } from "@/features/consultations/components/BookingCard";
import { useConsultationDay } from "@/features/consultations/queries";
import type { ConsultationDay } from "@/features/consultations/types";
import { dayTitle } from "@/features/consultations/lib/date-labels";
import { useLocale } from "@/providers/locale-provider";

function SlotRow({ slot }: { slot: ConsultationDay["slots"][number] }) {
  const t = useLocale().dictionary.consultations;
  return (
    <li className="flex gap-3 border-b px-4 py-3 last:border-b-0 md:px-6">
      <span className="w-12 shrink-0 pt-0.5 text-sm font-semibold tabular-nums text-muted-foreground">
        {slot.time}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        {slot.bookings.map((booking) => (
          <BookingCard
            key={booking.id}
            booking={booking}
            startsAt={slot.startsAt}
          />
        ))}
        {slot.block ? (
          <p className="inline-flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1 text-sm font-semibold text-muted-foreground">
            <Lock className="size-3.5" aria-hidden="true" />
            {t.blocked}
            {slot.block.note ? `: ${slot.block.note}` : ""}
          </p>
        ) : (
          // Cancelled bookings (shown with Show cancelled) don't hold the hour.
          slot.bookings.every((booking) => booking.status === "cancelled") && (
            <p className="pt-0.5 text-sm text-muted-foreground">{t.open}</p>
          )
        )}
      </div>
    </li>
  );
}

function SlotsSkeleton() {
  const t = useLocale().dictionary.consultations;
  return (
    <div aria-busy="true" aria-label={t.title}>
      <LoadingStatus />
      <ul>
        {Array.from({ length: 12 }, (_, index) => (
          <li
            key={index}
            className="flex gap-3 border-b px-4 py-3 last:border-b-0 md:px-6"
          >
            <SkeletonBlock className="h-4 w-12" />
            <SkeletonBlock className="h-5 w-40" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConsultationDaySheet({
  date,
  cancelled,
  onClose,
}: {
  date: string | null;
  cancelled: boolean;
  onClose: () => void;
}) {
  const t = useLocale().dictionary.consultations;
  // Keep the last date while the sheet animates closed so it doesn't go blank.
  const [lastDate, setLastDate] = useState(date);
  if (date && date !== lastDate) setLastDate(date);
  const shown = date ?? lastDate;
  return (
    <Sheet open={date !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md"
        onCloseAutoFocus={(event) => {
          // No trigger element: hand focus back to the day cell that opened the sheet.
          const cell = shown
            ? document.querySelector<HTMLElement>(`[data-day="${shown}"]`)
            : null;
          if (cell) {
            event.preventDefault();
            cell.focus();
          }
        }}
      >
        <div className="flex items-start justify-between gap-3 border-b px-4 py-4 md:px-6">
          <div className="min-w-0">
            <SheetTitle className="text-lg font-semibold">
              {shown ? dayTitle(shown, t, true) : ""}
            </SheetTitle>
            <SheetDescription className="text-sm text-muted-foreground">
              {t.sheetDescription}
            </SheetDescription>
          </div>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" aria-label={t.close}>
              <X className="size-5" aria-hidden="true" />
            </Button>
          </SheetClose>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {shown && <DayBody date={shown} cancelled={cancelled} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DayBody({ date, cancelled }: { date: string; cancelled: boolean }) {
  const t = useLocale().dictionary.consultations;
  const { data, isError, refetch } = useConsultationDay({ date, cancelled });
  if (isError && !data)
    return (
      <div role="alert" className="space-y-3 p-4 md:p-6">
        <p className="text-sm text-destructive">{t.loadError}</p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          {t.retry}
        </Button>
      </div>
    );
  if (!data) return <SlotsSkeleton />;
  return (
    <ul>
      {data.slots.map((slot) => (
        <SlotRow key={slot.time} slot={slot} />
      ))}
    </ul>
  );
}
