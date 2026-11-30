"use server";

import {
  createCatalogEditActions,
  createRouteSettingsActions,
  dbEditWriter,
  dbWriter,
  loadMatchingCatalog,
} from "@/lib/server/catalog";
import { requireStaff } from "@/lib/server/staff";
import type {
  PreviewInput,
  PreviewResult,
  RetireProgramInput,
  RetireProgramResult,
  SaveProgramInput,
  SaveProgramResult,
  SaveUniversityInput,
  SaveUniversityResult,
  SaveCurrencyRateInput,
  SaveCurrencyRateResult,
  SaveRouteSettingsInput,
  SaveRouteSettingsResult,
} from "./catalog-schemas";

const run = createRouteSettingsActions({
  requireStaff,
  loadCatalog: () => loadMatchingCatalog(),
  writer: dbWriter,
  log: (line) => console.info(line),
});
const edit = createCatalogEditActions({
  requireStaff,
  writer: dbEditWriter,
  log: (line) => console.info(line),
});

/** Any staff member. STALE_VERSION when the route changed since expectedVersion; nothing is written then. */
export async function saveRouteSettings(
  input: SaveRouteSettingsInput,
): Promise<SaveRouteSettingsResult> {
  return run.saveRouteSettings(input);
}

/** Any staff member. Matching on the live catalog with the unsaved draft applied; writes nothing. */
export async function previewRecommendations(
  input: PreviewInput,
): Promise<PreviewResult> {
  return run.previewRecommendations(input);
}

/** Any staff member. MMK per 1 KRW, recorded with the session user and time. */
export async function saveCurrencyRate(
  input: SaveCurrencyRateInput,
): Promise<SaveCurrencyRateResult> {
  return run.saveCurrencyRate(input);
}

/** Any staff member. No id: a new university at version 1. DUPLICATE_NAME for a name in use (any case). */
export async function saveUniversity(
  input: SaveUniversityInput,
): Promise<SaveUniversityResult> {
  return edit.saveUniversity(input);
}

/** Any staff member. No id: a new program with a new id. Departments and fields are replaced. */
export async function saveProgram(
  input: SaveProgramInput,
): Promise<SaveProgramResult> {
  return edit.saveProgram(input);
}

/** Any staff member. Hides the program from mobile and the admin counts; it stays on the university page. */
export async function retireProgram(
  input: RetireProgramInput,
): Promise<RetireProgramResult> {
  return edit.retireProgram(input);
}

/** Any staff member. Brings a retired program back. */
export async function restoreProgram(
  input: RetireProgramInput,
): Promise<RetireProgramResult> {
  return edit.restoreProgram(input);
}
