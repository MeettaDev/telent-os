import {
  highSchoolGradeCodes,
  universityGradeCodes,
} from "@/shared/onboarding/grades";
import { countryCodes } from "@/shared/onboarding";
import { saveSubmissionSchema, type SaveSubmission } from "@/shared/onboarding/submission";
import {
  educationOptions,
  fieldCodes,
  goalCodes,
  topikCodes,
} from "@/shared/matching/answer-codes";

export type { OnboardingLatest as LatestOnboarding, SavedUniversityOption } from "@/features/students/types/detail";
import type { OnboardingLatest as LatestOnboarding, SavedUniversityOption } from "@/features/students/types/detail";

export type SavedRow = { universityId: string; routeId: string };

/** Every input of the dialog as typed. Empty string means "not chosen". */
export type OnboardingForm = {
  country: string;
  edu: string;
  gradYear: string;
  goal: string;
  field: string[];
  birth: string;
  grade: string;
  topik: string;
  eng: string;
  when: string;
  phone: string;
  contactBy: string;
  passport: string;
  saved: SavedRow[];
};

export const MAX_SAVED = 3;
export const MAX_FIELDS = 3;

export const countryOptions: readonly string[] = countryCodes;
export const goalOptions: readonly string[] = goalCodes;
export const fieldOptions: readonly string[] = fieldCodes;
export const topikOptions: readonly string[] = topikCodes;
export const engOptions = ["none", "daily", "class", "cert"] as const;
export const whenOptions = ["asap", "year", "slow"] as const;
export const contactByOptions = ["phone", "viber", "telegram", "whatsapp"] as const;
export const passportOptions = ["pe", "pj", "pv", "no", "unk"] as const;
const legacyGrades = ["top", "mid"];

/** The education answers the app offers; hs_final stays only while her stored answer is that. */
export function eduOptions(current: string): string[] {
  return current === "hs_final" ? ["hs_final", ...educationOptions] : [...educationOptions];
}

/** Grade bands for her education; a stored legacy band (top, mid) stays pickable while it is hers. */
export function gradeOptions(edu: string, legacy: string): string[] {
  const university = ["diploma", "bachelor", "master"].includes(edu);
  const list: string[] = university ? [...universityGradeCodes] : [...highSchoolGradeCodes];
  return legacyGrades.includes(legacy) ? [...list, legacy] : list;
}

/** Bachelor's and above must give an English level. */
export function engRequired(edu: string): boolean {
  return edu === "bachelor" || edu === "master";
}

/**
 * The form's starting values from her latest snapshot only (never intake data). Saved rows with no route or
 * a dead school/route pair are dropped; `dropped` counts them so the dialog can say so.
 */
export function formFromLatest(latest: LatestOnboarding | null): { form: OnboardingForm; dropped: number } {
  if (!latest)
    return {
      form: {
        country: "", edu: "", gradYear: "", goal: "", field: [], birth: "", grade: "", topik: "", eng: "",
        when: "", phone: "", contactBy: "", passport: "", saved: [],
      },
      dropped: 0,
    };
  const rows = latest.savedUniversities;
  const kept = rows.filter((row) => row.valid && row.routeId);
  const unique = kept.filter((row, i) => kept.findIndex((other) => other.universityId === row.universityId) === i);
  const a = latest.answers;
  return {
    form: {
      country: latest.countryCode ?? "",
      edu: a.edu,
      gradYear: latest.highSchoolGraduationYear === null ? "" : String(latest.highSchoolGraduationYear),
      goal: a.goal,
      field: [...a.field],
      birth: a.birth,
      grade: a.grade,
      topik: a.topik,
      eng: a.eng,
      when: a.when,
      phone: latest.contact.phone,
      contactBy: latest.contact.contactBy,
      passport: latest.contact.passport,
      saved: unique.slice(0, MAX_SAVED).map((row) => ({ universityId: row.universityId, routeId: row.routeId ?? "" })),
    },
    dropped: rows.length - Math.min(unique.length, MAX_SAVED),
  };
}

/** The picker's rows for the dialog: the offered pairs, plus any kept saved school the offer list lacks. */
export function mergeOptions(options: SavedUniversityOption[], saved: SavedRow[], latest: LatestOnboarding | null): SavedUniversityOption[] {
  const out = [...options];
  for (const row of saved) {
    const found = out.find((o) => o.universityId === row.universityId);
    if (found) {
      if (!found.routeIds.includes(row.routeId)) found.routeIds = [...found.routeIds, row.routeId];
      continue;
    }
    const name = latest?.savedUniversities.find((s) => s.universityId === row.universityId)?.universityName ?? row.universityId;
    out.push({ universityId: row.universityId, universityName: name, routeIds: [row.routeId] });
  }
  return out;
}

/** What the server action takes, minus the ids the dialog freezes. Values are sent as typed, trimmed. */
export function buildPayload(form: OnboardingForm, requestId: string) {
  const year = form.gradYear.trim();
  return {
    requestId,
    countryCode: form.country,
    highSchoolGraduationYear: form.edu === "hs_grad" ? (/^\d{1,5}$/.test(year) ? Number(year) : null) : null,
    answers: {
      edu: form.edu,
      goal: form.goal,
      field: form.field,
      birth: form.birth.trim(),
      grade: form.grade,
      topik: form.topik,
      eng: form.eng,
      when: form.when,
    },
    contact: { phone: form.phone.trim(), contactBy: form.contactBy, passport: form.passport },
    savedUniversities: form.saved,
  };
}

export type FieldKey =
  | "country" | "edu" | "gradYear" | "goal" | "field" | "birth" | "grade" | "topik" | "eng" | "when"
  | "phone" | "contactBy" | "passport" | "saved";

const keys: Record<string, FieldKey> = {
  countryCode: "country",
  highSchoolGraduationYear: "gradYear",
  edu: "edu", goal: "goal", field: "field", birth: "birth", grade: "grade", topik: "topik", eng: "eng",
  when: "when", phone: "phone", contactBy: "contactBy", passport: "passport", savedUniversities: "saved",
};

/** The field an issue path points at: ["answers","grade"], "answers.grade" and ["eng"] all work; null when unknown. */
export function issueField(path: string | readonly (string | number)[]): FieldKey | null {
  const parts = typeof path === "string" ? path.split(".") : path.map(String);
  for (const part of parts) if (Object.hasOwn(keys, part)) return keys[part];
  return null;
}

/** Checks a form with the student's own schema: the typed body to send, or the fields to fix. */
export function checkForm(
  form: OnboardingForm,
  requestId: string,
): { data: SaveSubmission; errors: null } | { data: null; errors: Partial<Record<FieldKey, true>> } {
  const parsed = saveSubmissionSchema.safeParse(buildPayload(form, requestId));
  const errors = fieldProblems(form, parsed);
  if (parsed.success && Object.keys(errors).length === 0) return { data: parsed.data, errors: null };
  return { data: null, errors };
}

// The schema needs a uuid requestId to parse; the check runs before the real one is made for this attempt.
const CHECK_REQUEST_ID = "00000000-0000-4000-8000-000000000000";

/** What Save runs first: the parsed answers (their requestId is replaced by the attempt's) or the fields to fix. */
export function checkBeforeSave(form: OnboardingForm) {
  return checkForm(form, CHECK_REQUEST_ID);
}

export function validateForm(form: OnboardingForm): Partial<Record<FieldKey, true>> {
  return checkBeforeSave(form).errors ?? {};
}

function fieldProblems(
  form: OnboardingForm,
  parsed: ReturnType<typeof saveSubmissionSchema.safeParse>,
): Partial<Record<FieldKey, true>> {
  const out: Partial<Record<FieldKey, true>> = {};
  // The schema's cross-field rules only run once every single field passes; check them here too so
  // one pass names every field to fix.
  const year = buildPayload(form, "").highSchoolGraduationYear;
  const thisYear = new Date().getFullYear();
  if (form.edu === "hs_grad" && (year === null || year > thisYear || year < 1900)) out.gradYear = true;
  if (!gradeOptions(form.edu, form.grade).includes(form.grade)) out.grade = true;
  if (engRequired(form.edu) && !form.eng) out.eng = true;
  if (parsed.success) return out;
  for (const issue of parsed.error.issues) {
    const key = issueField(issue.path.map((p) => (typeof p === "symbol" ? String(p) : p)));
    if (key) out[key] = true;
  }
  return out;
}

/** One save attempt: the requestId and the answers it was sent with (null before the first send). */
export type Attempt = { id: string; sig: string | null };

/** The attempt for this send: the same requestId for a retry of the same answers, a new one after edits. */
export function attemptFor(prev: Attempt, sig: string, newId: () => string): Attempt {
  if (prev.sig !== null && prev.sig !== sig) return { id: newId(), sig };
  return { id: prev.id, sig };
}

/** What the dialog froze at open (or when a real conflict reloaded it). */
export type Frozen = {
  latest: LatestOnboarding | null;
  options: SavedUniversityOption[];
  /** The picker list was refreshed after SAVED_INVALID: saved rows are checked against it. */
  refreshed: boolean;
  /** Her answers really changed under the dialog (ANSWERS_CHANGED): show the banner. */
  changed: boolean;
  key: number;
};
export type Awaiting = "answers" | "options" | null;

/**
 * Takes the live detail into the frozen copy only after a conflict asked for it. Any other refetch (the
 * dialog's own save, a lost response) never moves what the dialog sends. Returns the same objects when
 * nothing changes.
 */
export function adoptLive(
  frozen: Frozen,
  awaiting: Awaiting,
  live: { latest: LatestOnboarding | null; options: SavedUniversityOption[] },
): { frozen: Frozen; awaiting: Awaiting } {
  if (awaiting === "options")
    return { frozen: { ...frozen, options: live.options, refreshed: true }, awaiting: null };
  if (awaiting === "answers" && (live.latest?.id ?? null) !== (frozen.latest?.id ?? null))
    return { frozen: { latest: live.latest, options: live.options, refreshed: false, changed: true, key: frozen.key + 1 }, awaiting: null };
  return { frozen, awaiting };
}

/** Indexes of saved rows whose school and route pair the offered list no longer has. */
export function deadRows(rows: SavedRow[], options: SavedUniversityOption[]): number[] {
  return rows.flatMap((row, i) =>
    row.universityId && !options.some((o) => o.universityId === row.universityId && o.routeIds.includes(row.routeId)) ? [i] : [],
  );
}
