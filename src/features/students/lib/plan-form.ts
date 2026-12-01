import { whyLines, type PlanPage } from "../types/plan";

// The plan form's values and rules (feature doc 04.2). Pure, so the node tests can run them.

export type PlanValues = {
  routeId: string;
  programId: string;
  visaId: string;
  schedule: string;
  topik: string;
  why: string;
  backupIds: string[];
  switchIf: string;
  note: string;
};

export const maxBackups = 2;

export const emptyPlanValues: PlanValues = {
  routeId: "",
  programId: "",
  visaId: "",
  schedule: "",
  topik: "",
  why: "",
  backupIds: [],
  switchIf: "",
  note: "",
};

/** Required: route, program, visa, start, TOPIK target and why. */
export function isPlanComplete(values: PlanValues) {
  return !!(
    values.routeId &&
    values.programId &&
    values.visaId &&
    values.schedule.trim() &&
    values.topik.trim() &&
    values.why.trim()
  );
}

const trimmed = (values: PlanValues): PlanValues => ({
  ...values,
  schedule: values.schedule.trim(),
  topik: values.topik.trim(),
  // The server stores why normalised (whyLines), so compare it that way.
  why: whyLines(values.why).join("\n"),
  switchIf: values.switchIf.trim(),
  note: values.note.trim(),
});

/** Equal once text is trimmed: the server stores trimmed text, so a sent plan matches what was typed. */
export function samePlanValues(a: PlanValues, b: PlanValues) {
  return JSON.stringify(trimmed(a)) === JSON.stringify(trimmed(b));
}

type KnownOptions = {
  routes: { id: string }[];
  programs: { id: string }[];
  visas: { id: string }[];
};

/** Blanks ids that are no longer offered; `gone` says which of route and program it blanked. */
export function normalizePlanValues(values: PlanValues, options: KnownOptions) {
  const has = (list: { id: string }[], id: string) =>
    list.some((item) => item.id === id);
  const gone = {
    route: !!values.routeId && !has(options.routes, values.routeId),
    program: !!values.programId && !has(options.programs, values.programId),
  };
  return {
    gone,
    values: {
      ...values,
      routeId: gone.route ? "" : values.routeId,
      programId: gone.program ? "" : values.programId,
      visaId:
        values.visaId && !has(options.visas, values.visaId)
          ? ""
          : values.visaId,
    },
  };
}

const textKeys = [
  "routeId",
  "programId",
  "visaId",
  "schedule",
  "topik",
  "why",
  "switchIf",
  "note",
] as const;

export type PlanDraft = { baseVersion: number | null; values: PlanValues };

function parseValues(record: Record<string, unknown>): PlanValues | null {
  const values: PlanValues = { ...emptyPlanValues };
  for (const key of textKeys) {
    const value = record[key];
    if (typeof value !== "string") return null;
    values[key] = value;
  }
  if (
    !Array.isArray(record.backupIds) ||
    !record.backupIds.every((id) => typeof id === "string")
  )
    return null;
  values.backupIds = record.backupIds.slice(0, maxBackups);
  return values;
}

/** Stored unsent input back to a draft; anything malformed is dropped (null). */
export function parsePlanDraft(text: string | null): PlanDraft | null {
  if (!text) return null;
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== "object" || raw === null) return null;
    const record = raw as Record<string, unknown>;
    const { baseVersion } = record;
    if (baseVersion !== null && !Number.isInteger(baseVersion)) return null;
    if (typeof record.values !== "object" || record.values === null)
      return null;
    const values = parseValues(record.values as Record<string, unknown>);
    return values && { baseVersion: baseVersion as number | null, values };
  } catch {
    return null;
  }
}

// Unsent input lives in this browser only (never the database), one entry per student, with the
// plan version it was typed against so a newer sent version is never overwritten by it.
const draftPrefix = "meetta:plan-draft:";
const draftKey = (studentId: number) => draftPrefix + studentId;

export function readPlanDraft(studentId: number) {
  try {
    return parsePlanDraft(localStorage.getItem(draftKey(studentId)));
  } catch {
    return null;
  }
}

export function writePlanDraft(studentId: number, draft: PlanDraft | null) {
  try {
    if (draft) localStorage.setItem(draftKey(studentId), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(studentId));
  } catch {
    // Storage blocked or full: the form still works, it just isn't remembered.
  }
}

/** Sign-out: no student's unsent plan stays on a shared browser. */
export function clearPlanDrafts() {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(draftPrefix)) localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was stored.
  }
}

/** The values the server would show with nothing typed: the sent plan, else the prefill, else empty. */
export function serverValues(data: PlanPage): PlanValues {
  const { plan, prefill } = data;
  if (plan)
    return {
      routeId: plan.routeId ?? "",
      programId: plan.universityProgramId ?? "",
      visaId: plan.visaId ?? "",
      schedule: plan.schedule,
      topik: plan.topik,
      why: plan.why,
      backupIds: plan.backups.map((backup) => backup.optionKey),
      switchIf: plan.switchIf,
      note: plan.note,
    };
  if (prefill)
    return {
      ...emptyPlanValues,
      routeId: prefill.routeId,
      programId: prefill.universityProgramId ?? "",
      visaId: prefill.visaId ?? "",
    };
  return emptyPlanValues;
}
