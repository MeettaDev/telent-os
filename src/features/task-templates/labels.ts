import {
  CalendarClock,
  CircleCheck,
  CircleDot,
  Flag,
  Info,
  ListChecks,
  SquareCheck,
  Target,
  Upload,
  type LucideIcon,
} from "lucide-react";
import type { Dictionary, Locale } from "@/common/i18n/dictionaries";
import { useLocale } from "@/providers/locale-provider";
import { label } from "@/features/universities/format";
import type { z } from "zod";
import type {
  Applies,
  AppliesFilter,
  Text,
  PlanPreview,
  Warning,
  actorSchema,
  completionSchema,
  kindSchema,
  requirementSchema,
  stageSchema,
} from "./schemas";
import type { Problem } from "./publish";

export type { Problem };

type Stage = z.infer<typeof stageSchema>;
type Actor = z.infer<typeof actorSchema>;
type Completion = z.infer<typeof completionSchema>;
type Kind = z.infer<typeof kindSchema>;
type Requirement = z.infer<typeof requirementSchema>;
export type Reference = "route" | "visa" | "university" | "program";

export const kindIcon: Record<Kind, LucideIcon> = {
  task: SquareCheck,
  information: Info,
  checklist: ListChecks,
  choice: CircleDot,
  confirmation: CircleCheck,
  upload: Upload,
  appointment: CalendarClock,
  goal_check_in: Target,
  external_milestone: Flag,
};

export const requirementVariant = {
  required: "tint",
  optional: "secondary",
  not_required: "secondary",
  pending_decision: "warning",
} as const satisfies Record<Requirement, string>;

/** Admin `my` shows the Myanmar text; a missing one falls back to English. */
export const localized = (text: Text, locale: Locale) =>
  (locale === "my" ? text.mm?.trim() : null) || text.en;

/** The one message for a failed draft action's error code (an unknown code reads as a plain failure). */
export function draftErrorMessage(code: string, dictionary: Dictionary) {
  const messages: Record<string, string> =
    dictionary.taskTemplates.labels.draftError;
  return messages[code] ?? messages.FAILED;
}

/** One plain sentence for a publish problem. `titleFor` names the item, or the paper inside that item. */
export function describeProblem(
  problem: Problem,
  dictionary: Dictionary,
  titleFor?: (nodeKey?: string, paperCode?: string) => string | undefined,
) {
  const t = dictionary.taskTemplates.problems;
  const title = titleFor?.(problem.nodeKey, problem.paperCode) || t.item;
  const detail = problem.detail ?? "";
  const fill = (s: string, values: Record<string, string>) =>
    Object.entries(values).reduce(
      (out, [k, v]) => out.replace(`{${k}}`, () => v),
      s,
    );
  const word = (map: object, k: string) => label(map, k);
  switch (problem.code) {
    case "PROTECTED_CHANGED":
      return fill(t.PROTECTED_CHANGED, {
        title,
        field: word(t.changedField, detail),
      });
    case "NOT_ALL_STUDENTS":
      return fill(
        detail === "protected"
          ? t.NOT_ALL_STUDENTS_protected
          : t.NOT_ALL_STUDENTS_referenced,
        { title },
      );
    case "MISSING_REFERENCE":
      return fill(t.MISSING_REFERENCE, { title, key: detail });
    case "BAD_APPLIES": {
      const [ref, id, reason] = detail.split(":");
      const w = dictionary.taskTemplates.labels.warning;
      const text: Record<string, string> = {
        missing: w.missing,
        inactive: w.inactive,
        retired: w.retired,
        mismatch: t.mismatch,
      };
      return fill(t.BAD_APPLIES, {
        title,
        reason: fill(text[reason] ?? w.missing, {
          ref: word(w.ref, ref),
          name: id,
        }),
      });
    }
    default:
      return fill(t[problem.code], { title });
  }
}

/** The readable name of one part of a filter: route label, visa code, university name, or "university · program". A missing id shows as itself. */
export function referenceName(
  f: AppliesFilter,
  ref: Reference,
  routes: object,
) {
  if (ref === "route") return f.route ? label(routes, f.route.id) : "";
  if (ref === "visa") return f.visa ? (f.visa.code ?? f.visa.id) : "";
  if (ref === "university")
    return f.university
      ? f.university.found && f.university.name
        ? f.university.name
        : String(f.university.id)
      : "";
  const p = f.program;
  if (!p) return "";
  return p.found && p.universityName
    ? [p.universityName, p.programName].filter(Boolean).join(" · ")
    : p.id;
}

/** A sample-plan preview's warning: the program is offered on another route or visa. */
export type PlanMismatch = PlanPreview["warnings"][number];

/** A warning in plain words. `applies` is the list of the node or paper that owns the warning (unused by a plan mismatch). */
export function describeWarning(
  w: Warning | PlanMismatch,
  applies: Applies,
  dictionary: Dictionary,
  /** Route names by id (stored names over the dictionary); pass the dictionary names when there are no stored ones. */
  routeNames: object,
) {
  const t = dictionary.taskTemplates.labels.warning;
  if (w.code === "PAPER_NEVER_SHOWS") return t.paperNeverShows;
  if (w.code === "PLAN_MISMATCH")
    return t.planMismatch
      .replace("{ref}", t.ref[w.ref])
      .replace("{name}", () =>
        w.ref === "route"
          ? label(routeNames, w.expected)
          : w.expected,
      );
  const filter = applies[w.filter];
  const name = filter
    ? referenceName(filter, w.ref, routeNames)
    : w.id;
  return t[w.reason]
    .replace("{ref}", t.ref[w.ref])
    .replace("{name}", () => name || String(w.id));
}

/** Dictionary-backed labels for the template enums. */
export function useTemplateLabels() {
  const { dictionary, locale } = useLocale();
  const l = dictionary.taskTemplates.labels;
  return {
    stage: (v: Stage | (string & {})) => label(l.stage, v),
    /** A page stage's name: the dictionary for a built-in, the staff title for a staff stage (Myanmar empty = English). */
    stageTitle: (s: { stage: string; custom?: { title: Text } | null }) =>
      s.custom ? localized(s.custom.title, locale) : label(l.stage, s.stage),
    actor: (v: Actor) => label(l.actor, v),
    completion: (v: Completion) => label(l.completion, v),
    kind: (v: Kind) => label(l.kind, v),
    requirement: (v: Requirement) => label(l.requirement, v),
    group: (v: string) => label(l.group, v),
    slot: (v: string) => label(l.slot, v),
    text: (t: Text) => localized(t, locale),
  };
}
