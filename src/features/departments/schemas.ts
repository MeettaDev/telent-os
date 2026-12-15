import { z } from "zod";
import type { PageSize } from "@/common/components/Pagination";
import { departmentPageQuerySchema } from "@/features/universities/catalog-schemas";

/** 26.5 response shapes of GET /api/universities/departments (paged) and /[id] (the contract in docs/features/26). */
export const departmentRowSchema = z.object({
  id: z.coerce.string(),
  name: z.string(),
  universityCount: z.number().int(),
  routeCount: z.number().int(),
  /** Links a student plan or an employer uses. */
  inUseCount: z.number().int(),
  /** Offering links; the department can be deleted only at 0. */
  linkCount: z.number().int(),
});
export type DepartmentRow = z.infer<typeof departmentRowSchema>;

export const departmentPageSchema = z.object({
  rows: z.array(departmentRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type DepartmentPage = z.infer<typeof departmentPageSchema>;

export const departmentLinksSchema = z.object({
  department: z.object({ id: z.coerce.string(), name: z.string() }),
  links: z.array(
    z.object({
      offeringId: z.coerce.string(),
      universityId: z.coerce.string(),
      universityName: z.string(),
      routeId: z.coerce.string().nullable(),
      routeName: z.string().nullable(),
      programType: z
        .object({
          id: z.string(),
          nameEn: z.string(),
          nameMm: z.string().nullable(),
        })
        .nullable(),
      degree: z.string().nullable(),
      version: z.number().int(),
      retired: z.boolean(),
      inUse: z.boolean(),
    }),
  ),
});
export type DepartmentLinks = z.infer<typeof departmentLinksSchema>;
export type DepartmentLink = DepartmentLinks["links"][number];

export const departmentOfferingsSchema = z.object({
  offerings: z.array(
    z.object({
      offeringId: z.coerce.string(),
      routeId: z.coerce.string().nullable(),
      routeName: z.string().nullable(),
      degree: z.string().nullable(),
      programType: z
        .object({
          id: z.string(),
          nameEn: z.string(),
          nameMm: z.string().nullable(),
        })
        .nullable(),
      version: z.number().int(),
      /** How many departments the offering links (the limit is 20). */
      departmentCount: z.number().int(),
      linked: z.boolean(),
    }),
  ),
});
export type DepartmentOffering = z.infer<
  typeof departmentOfferingsSchema
>["offerings"][number];
export const MAX_OFFERING_DEPARTMENTS = 20;

export const MAX_DEPARTMENT_NAME = 160;

// Table state in the URL: the same parsing as the list API (backend's departmentPageQuerySchema).
export type DepartmentListParams = {
  page: number;
  pageSize: PageSize;
  q: string;
};

export const parseDepartmentParams = (
  source: Iterable<[string, string]>,
): DepartmentListParams =>
  departmentPageQuerySchema.parse(
    Object.fromEntries(source),
  ) as DepartmentListParams;

/** The page URL for a table state; defaults (page 1, size 5, no search) are left out. */
export function departmentListHref(
  pathname: string,
  state: DepartmentListParams,
) {
  const search = new URLSearchParams();
  if (state.page !== 1) search.set("page", String(state.page));
  if (state.pageSize !== 5) search.set("pageSize", String(state.pageSize));
  if (state.q) search.set("q", state.q);
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export type NameError = "required" | "tooLong" | "lineBreak";

/** Control (Cc), line and paragraph separators, and format (Cf) characters except the joiners U+200C and U+200D. */
const FORBIDDEN = /[\p{Cc}\u2028\u2029]|(?![\u200C\u200D])\p{Cf}/u;

/** Client check of a department name, in the server's order (NFC, then trim); the server repeats it. */
export function checkDepartmentName(
  raw: string,
): { ok: true; name: string } | { ok: false; error: NameError } {
  const name = raw.normalize("NFC").trim();
  if (!name) return { ok: false, error: "required" };
  if (name.length > MAX_DEPARTMENT_NAME) return { ok: false, error: "tooLong" };
  if (FORBIDDEN.test(name)) return { ok: false, error: "lineBreak" };
  return { ok: true, name };
}
