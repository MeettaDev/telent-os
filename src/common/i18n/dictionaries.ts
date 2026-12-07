import en from "@/common/i18n/dictionaries/en.json";
import my from "@/common/i18n/dictionaries/my.json";
import applicationEn from "@/common/i18n/dictionaries/areas/application.en.json";
import applicationMy from "@/common/i18n/dictionaries/areas/application.my.json";
import arrivalEn from "@/common/i18n/dictionaries/areas/arrival.en.json";
import arrivalMy from "@/common/i18n/dictionaries/areas/arrival.my.json";
import goalsEn from "@/common/i18n/dictionaries/areas/goals.en.json";
import goalsMy from "@/common/i18n/dictionaries/areas/goals.my.json";
import visaEn from "@/common/i18n/dictionaries/areas/visa.en.json";
import visaMy from "@/common/i18n/dictionaries/areas/visa.my.json";
import { mergeAreas } from "@/common/i18n/merge-areas";

/** Each area's own namespace files (09 goals, 10 application, 11 visa, 12 arrival); areas edit only these. */
export const areaDictionaries = {
  en: [goalsEn, applicationEn, visaEn, arrivalEn],
  my: [goalsMy, applicationMy, visaMy, arrivalMy],
} as const;

export const dictionaries = {
  en: mergeAreas(en, goalsEn, applicationEn, visaEn, arrivalEn),
  my: mergeAreas(my, goalsMy, applicationMy, visaMy, arrivalMy),
} as const;

export type Locale = keyof typeof dictionaries;
export type Dictionary = (typeof dictionaries)[Locale];

export function isLocale(value: string | null): value is Locale {
  return value === "en" || value === "my";
}
