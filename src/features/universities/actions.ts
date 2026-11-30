"use server";

import {
  createRouteSettingsActions,
  dbWriter,
  loadMatchingCatalog,
} from "@/lib/server/catalog";
import { requireStaff } from "@/lib/server/staff";
import type {
  PreviewInput,
  PreviewResult,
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
