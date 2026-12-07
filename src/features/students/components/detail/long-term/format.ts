import { yangonDate } from "@/features/students/lib/detail-labels";
import type { EnteredBy } from "./types";

type Locale = "en" | "my";

/** A Yangon calendar date ("YYYY-MM-DD") as "1 Dec 2026". */
export const dateOnly = (date: string, locale: Locale) =>
  yangonDate(`${date}T12:00:00+06:30`, locale);

export const number = (value: number, locale: Locale) =>
  new Intl.NumberFormat(locale === "my" ? "my-MM" : "en-GB").format(value);

/** "Entered by Ma Su" for staff, "By the student" for a student; null for staff with no name ("Added by staff" covers it). */
export const enteredByText = (
  by: EnteredBy,
  t: { enteredBy: string; byStudent: string },
) =>
  by.role === "student"
    ? t.byStudent
    : by.name
      ? `${t.enteredBy} ${by.name}`
      : null;
