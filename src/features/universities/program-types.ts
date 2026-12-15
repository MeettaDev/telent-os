import { z } from "zod";
import type { Locale } from "@/common/i18n/dictionaries";

/** 26.1 response shapes of GET /api/universities/program-types and /[id] (the contract in docs/features/26). */
export const programTypeRowSchema = z.object({
  id: z.string(),
  code: z.string(),
  nameEn: z.string(),
  nameMm: z.string().nullable(),
  active: z.boolean(),
  sortOrder: z.number().int().nullable(),
  version: z.number().int(),
  routeCount: z.number().int(),
  updatedAt: z.string().nullable(),
  updatedByName: z.string().nullable(),
});
export type ProgramTypeRow = z.infer<typeof programTypeRowSchema>;

export const programTypeListSchema = z.object({
  rows: z.array(programTypeRowSchema),
});
export type ProgramTypeList = z.infer<typeof programTypeListSchema>;

const routeRef = z.object({
  id: z.string(),
  code: z.string(),
  nameEn: z.string().nullable(),
  nameMm: z.string().nullable(),
  active: z.boolean(),
});

export const programTypeDetailSchema = z.object({
  program: programTypeRowSchema,
  /** The routes connected to this program. */
  routes: z.array(routeRef),
  /** Every route not in this program, unconnected first. */
  candidates: z.array(
    routeRef.extend({
      programTypeId: z.string().nullable(),
      programName: z.string().nullable(),
    }),
  ),
});
export type ProgramTypeDetail = z.infer<typeof programTypeDetailSchema>;
export type ProgramRouteRef = ProgramTypeDetail["routes"][number];
export type ProgramRouteCandidate = ProgramTypeDetail["candidates"][number];

/** A program's name in the staff member's language; Myanmar falls back to English when empty. */
export function programName(
  program: { nameEn: string; nameMm: string | null },
  locale: Locale,
) {
  return (locale === "my" && program.nameMm?.trim()) || program.nameEn;
}

/** The one program-code pattern lives in catalog-schemas (PROGRAM_TYPE_CODE_PATTERN); this name stays for the form. */
