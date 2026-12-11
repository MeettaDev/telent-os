"use client";

import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/menu-select";
import { useConsultationMonth } from "@/features/consultations/queries";
import {
  gridDays,
  shiftMonth,
  yangonToday,
} from "@/features/consultations/lib/yangon";
import { dayTitle, monthTitle } from "@/features/consultations/lib/date-labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export function ConsultationCalendar({
  month,
  cancelled,
  selectedDay,
  onMonthChange,
  onDayClick,
}: {
  month: string;
  cancelled: boolean;
  selectedDay: string | null;
  onMonthChange: (month: string) => void;
  onDayClick: (date: string) => void;
}) {
  const t = useLocale().dictionary.consultations;
  const { data, isError, refetch } = useConsultationMonth({ month, cancelled });
  const today = yangonToday();
  const [year, monthNumber] = month.split("-").map(Number);
  // Today's year, a year back for history, and a few ahead; always include the one shown.
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from(
    { length: 5 },
    (_, index) => thisYear - 1 + index,
  );
  if (!years.includes(year)) years.push(year);
  years.sort((a, b) => a - b);
  const pickMonth = (nextYear: number, nextMonth: number) =>
    onMonthChange(`${nextYear}-${String(nextMonth).padStart(2, "0")}`);
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((index) => t.weekdaysShort[index]);
  const byDate = new Map(data?.days.map((day) => [day.date, day]));
  const currentMonth = today.slice(0, 7);

  return (
    <div aria-busy={!data && !isError} className="p-3 md:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        {/* The heading stays for screen readers; the pickers are the visible control. */}
        <h2 className="sr-only">{monthTitle(month, t)}</h2>
        <div className="flex min-w-0 items-center gap-2">
          <MenuSelect
            aria-label={t.chooseMonth}
            wrapperClassName="w-auto"
            className="h-9 font-semibold"
            value={String(monthNumber)}
            onValueChange={(value) => pickMonth(year, Number(value))}
            options={t.months.map((name, index) => ({
              value: String(index + 1),
              label: name,
            }))}
          />
          <MenuSelect
            aria-label={t.chooseYear}
            wrapperClassName="w-auto"
            className="h-9 font-semibold"
            value={String(year)}
            onValueChange={(value) => pickMonth(Number(value), monthNumber)}
            options={years.map((value) => ({
              value: String(value),
              label: String(value),
            }))}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={month === currentMonth}
            onClick={() => onMonthChange(currentMonth)}
          >
            {t.today}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t.previousMonth}
            onClick={() => onMonthChange(shiftMonth(month, -1))}
          >
            <ChevronLeft className="size-5 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t.nextMonth}
            onClick={() => onMonthChange(shiftMonth(month, 1))}
          >
            <ChevronRight
              className="size-5 rtl:rotate-180"
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>
      {isError && !data && (
        <div role="alert" className="mb-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-destructive">{t.loadError}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            {t.retry}
          </Button>
        </div>
      )}
      {!data && !isError && <LoadingStatus />}
      <div className="grid grid-cols-7 gap-1 md:gap-1.5">
        {weekdays.map((name) => (
          <div
            key={name}
            className="pb-1 text-center text-xs font-semibold text-muted-foreground md:text-sm"
          >
            {name}
          </div>
        ))}
        {gridDays(month).map((date) => {
          const inMonth = date.startsWith(month);
          const info = byDate.get(date);
          const isToday = date === today;
          const full = info?.blocked === "full";
          const label = [
            dayTitle(date, t, true),
            info?.count
              ? t.bookingCount.replace("{count}", String(info.count))
              : "",
            full
              ? t.blockedFull
              : info?.blocked === "part"
                ? t.blockedPart
                : "",
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <button
              key={date}
              type="button"
              aria-label={label}
              data-day={date}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={date === selectedDay}
              onClick={() => onDayClick(date)}
              className={cn(
                "flex min-h-14 flex-col items-center justify-between gap-1 rounded-xl border p-1.5 text-sm outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-primary md:min-h-24 md:items-stretch md:p-2",
                !inMonth && "opacity-40",
                full &&
                  "border-dashed border-muted-foreground/40 bg-muted bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--border)_6px_7px)] text-muted-foreground",
                date === selectedDay && "border-primary ring-1 ring-primary",
              )}
            >
              <span className="flex w-full items-center justify-center gap-1 md:justify-between">
                <span
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full font-semibold tabular-nums",
                    isToday && "bg-primary text-primary-foreground",
                  )}
                >
                  {Number(date.slice(8))}
                </span>
                {info && info.blocked !== "none" && (
                  <span
                    className={cn(
                      "inline-flex size-5 items-center justify-center rounded-full",
                      full
                        ? "bg-foreground/10 text-foreground"
                        : "border border-dashed border-muted-foreground/60 text-muted-foreground",
                    )}
                  >
                    <Lock className="size-3" aria-hidden="true" />
                  </span>
                )}
              </span>
              {!data
                ? inMonth && (
                    <SkeletonBlock className="h-4 w-6 md:h-5 md:w-16" />
                  )
                : info &&
                  info.count > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-primary-tint px-1.5 py-0.5 text-xs font-semibold text-primary-hover md:text-sm">
                      <span
                        className="size-1.5 rounded-full bg-primary-hover md:hidden"
                        aria-hidden="true"
                      />
                      {info.count}
                      <span className="hidden md:inline">
                        {info.count === 1 ? t.booking : t.bookings}
                      </span>
                    </span>
                  )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
