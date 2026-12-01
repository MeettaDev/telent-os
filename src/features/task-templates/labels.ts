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
) {
  const t = dictionary.taskTemplates.labels.warning;
  if (w.code === "PAPER_NEVER_SHOWS") return t.paperNeverShows;
  if (w.code === "PLAN_MISMATCH")
    return t.planMismatch
      .replace("{ref}", t.ref[w.ref])
      .replace("{name}", () =>
        w.ref === "route"
          ? label(dictionary.universityWorkspace.routes, w.expected)
          : w.expected,
      );
  const filter = applies[w.filter];
  const name = filter
    ? referenceName(filter, w.ref, dictionary.universityWorkspace.routes)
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
    stage: (v: Stage) => label(l.stage, v),
    actor: (v: Actor) => label(l.actor, v),
    completion: (v: Completion) => label(l.completion, v),
    kind: (v: Kind) => label(l.kind, v),
    requirement: (v: Requirement) => label(l.requirement, v),
    group: (v: string) => label(l.group, v),
    slot: (v: string) => label(l.slot, v),
    text: (t: Text) => localized(t, locale),
  };
}
