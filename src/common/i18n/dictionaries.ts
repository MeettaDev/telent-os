import en from "@/common/i18n/dictionaries/en.json";
import my from "@/common/i18n/dictionaries/my.json";
import applicationEn from "@/common/i18n/dictionaries/areas/application.en.json";
import applicationMy from "@/common/i18n/dictionaries/areas/application.my.json";
import goalsEn from "@/common/i18n/dictionaries/areas/goals.en.json";
import goalsMy from "@/common/i18n/dictionaries/areas/goals.my.json";
import visaEn from "@/common/i18n/dictionaries/areas/visa.en.json";
import visaMy from "@/common/i18n/dictionaries/areas/visa.my.json";
import { mergeAreas } from "@/common/i18n/merge-areas";

/** Each area's own namespace files (09 goals, 10 application, 11 visa); areas edit only these. */
export const areaDictionaries = {
  en: [goalsEn, applicationEn, visaEn],
  my: [goalsMy, applicationMy, visaMy],
} as const;

export const dictionaries = {
  en: mergeAreas(en, goalsEn, applicationEn, visaEn),
  my: mergeAreas(my, goalsMy, applicationMy, visaMy),
} as const;

export type Locale = keyof typeof dictionaries;
export type Dictionary = (typeof dictionaries)[Locale];

export function isLocale(value: string | null): value is Locale {
  return value === "en" || value === "my";
}
