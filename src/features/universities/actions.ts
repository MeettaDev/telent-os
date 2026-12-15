"use server";

import { after } from "next/server";
import {
  createCatalogEditActions,
  createRouteSettingsActions,
  dbEditWriter,
  dbWriter,
  loadMatchingCatalog,
} from "@/lib/server/catalog";
import {
  createProgramTypeActions,
  dbProgramTypeWriter,
} from "@/lib/server/program-types";
import {
  createImportActions,
  dbImportStore,
} from "@/lib/server/catalog-import";
import { defaultR2Writer } from "@/lib/server/r2";
import { requireStaff } from "@/lib/server/staff";
import {
  createUniversityPhotoActions,
  dbPhotoLink,
  dbPhotoStore,
} from "@/lib/server/university-photos";
import type {
  CreateProgramTypeInput,
  CreateProgramTypeResult,
  DeleteProgramTypeInput,
  DeleteProgramTypeResult,
  SaveProgramTypeInput,
  SaveProgramTypeResult,
  SetRouteProgramInput,
  SetRouteProgramResult,
  CreateRouteInput,
  CreateRouteResult,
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
  RemoveUniversityPhotoInput,
  UniversityPhotoResult,
} from "./catalog-schemas";
import type {
  ImportColumnsResult,
  ImportUniversitiesResult,
  PreviewUniversityImportResult,
} from "./import/types";

const run = createRouteSettingsActions({
  requireStaff,
  loadCatalog: () => loadMatchingCatalog(),
  writer: dbWriter,
  log: (line) => console.info(line),
});
const bulk = createImportActions({
  requireStaff,
  store: dbImportStore,
  log: (line) => console.info(line),
});
const types = createProgramTypeActions({
  requireStaff,
  writer: dbProgramTypeWriter,
  log: (line) => console.info(line),
});
const photos = createUniversityPhotoActions({
  requireStaff,
  store: dbPhotoStore,
  r2: defaultR2Writer,
  link: dbPhotoLink,
  log: (line) => console.info(line),
  later: (task) => after(task),
});
const edit = createCatalogEditActions({
  requireStaff,
  writer: dbEditWriter,
  log: (line) => console.info(line),
});

/** Any staff member. Names, degrees, settings and tags in one versioned write; code and program never change here. STALE_VERSION when the route changed since expectedVersion; nothing is written then. */
export async function saveRouteSettings(
  input: SaveRouteSettingsInput,
): Promise<SaveRouteSettingsResult> {
  return run.saveRouteSettings(input);
}

/**
 * Any staff member. Adds a route with id = code, always inactive at version 1 with no program (any
 * active or programType value is dropped). DUPLICATE_CODE when the code is taken.
 */
export async function createRoute(
  input: CreateRouteInput,
): Promise<CreateRouteResult> {
  return run.createRoute(input);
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

/** Any staff member. FormData: file (.csv, .xlsx, .json; 2 MB, 500 rows). The Map stage's columns. */
export async function readUniversityImportColumns(
  formData: FormData,
): Promise<ImportColumnsResult> {
  return bulk.readColumns(formData);
}

/** Any staff member. FormData: file + mapping (JSON, one column key or null per file column). Writes nothing. */
export async function previewUniversityImport(
  formData: FormData,
): Promise<PreviewUniversityImportResult> {
  return bulk.preview(formData);
}

/** Any staff member. Same input as the preview; checks again, then adds everything or nothing. */
export async function importUniversities(
  formData: FormData,
): Promise<ImportUniversitiesResult> {
  return bulk.importUniversities(formData);
}

/** Any staff member. 26.1: a new program, active, id = code. DUPLICATE_CODE / DUPLICATE_NAME (any case). */
export async function createProgramType(
  input: CreateProgramTypeInput,
): Promise<CreateProgramTypeResult> {
  return types.createProgramType(input);
}

/** Any staff member. Names, sort order and active at version; the code never changes. */
export async function saveProgramType(
  input: SaveProgramTypeInput,
): Promise<SaveProgramTypeResult> {
  return types.saveProgramType(input);
}

/** Any staff member. Only a program with no routes (HAS_ROUTES otherwise), at version. */
export async function deleteProgramType(
  input: DeleteProgramTypeInput,
): Promise<DeleteProgramTypeResult> {
  return types.deleteProgramType(input);
}

/**
 * Any staff member. Connects, moves or removes (to: null) a route's program, only while it is still
 * in expectedFrom; ROUTE_CHANGED carries where it is now. The route's version is not bumped.
 */
export async function setRouteProgram(
  input: SetRouteProgramInput,
): Promise<SetRouteProgramResult> {
  return types.setRouteProgram(input);
}

/**
 * Any staff member. 29.1 FormData: universityId, expectedKey (the key the panel saw; "" = no photo),
 * file (a JPEG of at most 2 MB and 1600 px). Saves one campus photo; stale when the photo changed.
 */
export async function setUniversityPhoto(
  formData: FormData,
): Promise<UniversityPhotoResult> {
  return photos.setUniversityPhoto(formData);
}

/** Any staff member. Removes the campus photo, only while it is still expectedKey. */
export async function removeUniversityPhoto(
  input: RemoveUniversityPhotoInput,
): Promise<UniversityPhotoResult> {
  return photos.removeUniversityPhoto(input);
}
