import { PROGRAM_TYPE_CODE_PATTERN } from "../catalog-schemas";
import { MAX_NAME, nameError } from "./route-form";

/** The program type fields, as typed (the sort order is text until validated). */
export type ProgramDraft = {
  code: string;
  nameEn: string;
  nameMm: string;
  sortOrder: string;
  active: boolean;
};

export type ProgramErrors = {
  code?: "codeRequired" | "codeFormat";
  nameEn?: "nameRequired" | "nameTooLong" | "nameLineBreak" | "nameCharacters";
  nameMm?: "nameTooLong" | "nameLineBreak" | "nameCharacters";
  sortOrder?: "sortOrder";
};

export { MAX_NAME };

/** Client checks that mirror the server's; the server stays the authority. `withCode`: Add (the code is typed once). */
export function checkProgram(draft: ProgramDraft, withCode: boolean) {
  const errors: ProgramErrors = {};
  if (withCode) {
    if (!draft.code) errors.code = "codeRequired";
    else if (!PROGRAM_TYPE_CODE_PATTERN.test(draft.code)) errors.code = "codeFormat";
  }
  errors.nameEn = draft.nameEn.trim()
    ? nameError(draft.nameEn)
    : "nameRequired";
  errors.nameMm = nameError(draft.nameMm);
  const order = draft.sortOrder.trim();
  if (!/^\d{1,9}$/.test(order)) errors.sortOrder = "sortOrder";
  const clean = Object.fromEntries(
    Object.entries(errors).filter(([, value]) => value),
  ) as ProgramErrors;
  return {
    ok: Object.keys(clean).length === 0,
    errors: clean,
    sortOrder: Number(order),
  };
}
