"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Consultations page state lives in the URL (?month=YYYY-MM&day=YYYY-MM-DD&cancelled=1) so reload
// and Back restore it. Defaults (current Yangon month, no day, cancelled off) are left out; invalid
// values fall back to the defaults.

import { currentYangonMonth } from "@/features/consultations/lib/yangon";
import {
  dayQuerySchema,
  monthQuerySchema,
} from "@/features/consultations/types";

// Same schemas the API routes validate with.
const monthSchema = monthQuerySchema.shape.month;
const daySchema = dayQuerySchema.shape.date;

const parseMonth = (value: string | null) => {
  const parsed = monthSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
const parseDay = (value: string | null) => {
  const parsed = daySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export function useConsultationsUrlState() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const defaultMonth = currentYangonMonth();

  const day = parseDay(searchParams.get("day"));
  const rawMonth = searchParams.get("month");
  // A day in another month wins over a stale month so the sheet and grid never disagree.
  const month = day
    ? day.slice(0, 7)
    : rawMonth && MONTH.test(rawMonth)
      ? rawMonth
      : defaultMonth;
  const cancelled = searchParams.get("cancelled") === "1";

  const write = useCallback(
    (next: { month: string; day: string | null; cancelled: boolean }) => {
      const params = new URLSearchParams(searchParams);
      if (next.month === defaultMonth) params.delete("month");
      else params.set("month", next.month);
      if (next.day) params.set("day", next.day);
      else params.delete("day");
      if (next.cancelled) params.set("cancelled", "1");
      else params.delete("cancelled");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [defaultMonth, pathname, router, searchParams],
  );

  return {
    month,
    day,
    cancelled,
    /** Changing the month closes the day sheet. */
    setMonth: (next: string) => {
      const valid = parseMonth(next);
      if (valid) write({ month: valid, day: null, cancelled });
    },
    /** null closes the sheet; a day in another month moves the month. */
    setDay: (next: string | null) => {
      const valid = parseDay(next);
      write({
        month: valid ? valid.slice(0, 7) : month,
        day: valid,
        cancelled,
      });
    },
    setCancelled: (next: boolean) => write({ month, day, cancelled: next }),
  };
}
