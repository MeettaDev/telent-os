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
  Text,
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
