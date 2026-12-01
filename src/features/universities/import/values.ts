import en from "@/common/i18n/dictionaries/en.json";
import { programFieldCodes } from "../catalog-schemas";
import type { ImportCell } from "./types";

// Cell helpers shared by the reader, the checks and the export.

/**
 * List items: a text cell splits on new lines and ; (not , or /, which appear inside names such as
 * "Smart CAD/CAM"); a JSON array's items are taken as they are. Trimmed, blanks dropped.
 */
export function listItems(cell: ImportCell): string[] {
  const parts = Array.isArray(cell) ? cell : cell.split(/\r\n|\r|\n|;/);
  return parts.map((item) => item.trim()).filter(Boolean);
}

/** A name as compared and stored: trimmed, runs of spaces (any whitespace) collapsed to one. */
export const normalizeName = (name: string) => name.trim().replace(/\s+/g, " ");

const fieldLabels: Record<string, string> = en.universityWorkspace.fields;
/** Lowercased names that mean each program field: the code, its label, and each "·" part of it. */
const fieldNames = programFieldCodes.map((code) => {
  const label = fieldLabels[code] ?? "";
  return {
    code,
    names: [code, label, ...label.split("·")]
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  };
});

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++)
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = current;
  }
  return previous[b.length];
}

/** A program field code from a code or English label, any case; otherwise a close code as a hint. */
export function matchField(
  value: string,
): { code: string } | { code: null; hint?: string } {
  const text = value.trim().toLowerCase();
  const exact = fieldNames.find(({ names }) => names.includes(text));
  if (exact) return { code: exact.code };
  // No hint for long text: the edit distance costs length × name length per name.
  if (text.length > 64) return { code: null };
  let best: { code: string; score: number } | null = null;
  for (const { code, names } of fieldNames)
    for (const name of names) {
      const score = distance(text, name);
      if (!best || score < best.score) best = { code, score };
    }
  // Close enough to be a typo: at most 2 edits, and under a third of the word.
  return best && best.score <= Math.min(2, Math.floor(text.length / 3))
    ? { code: null, hint: best.code }
    : { code: null };
}

const FORMULA_START = /^[=+\-@\t\r]/;
/** Text a spreadsheet would run as a formula gets a leading ' (csv export only). */
export const escapeFormula = (text: string) =>
  FORMULA_START.test(text) ? `'${text}` : text;
/** Undoes escapeFormula when reading csv and xlsx: one ' before a formula character is dropped. */
export const unescapeFormula = (text: string) =>
  text.startsWith("'") && FORMULA_START.test(text.slice(1))
    ? text.slice(1)
    : text;
