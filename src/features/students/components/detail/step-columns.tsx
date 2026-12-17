"use client";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { useStudentChecklist } from "@/features/students/queries";
import type { ChecklistStep } from "@/features/students/types/checklist";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { findStep } from "./stage-step-entries";

// 38.1: the columns every stage card shares, as the old task card had them (Document, App shows,
// Whose turn, Due, action). Phone: title and due on one line, the badges under it, buttons last.

export const stepGrid =
  "grid grid-cols-1 items-start gap-x-3 gap-y-2 @lg:grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_3.5rem_7.5rem] @lg:items-center";

/** The card's list with its column header (wide only); `first` names the first column. */
export function StepList({ first, children }: { first: "document" | "step"; children: ReactNode }) {
  const { dictionary } = useLocale();
  const d = dictionary.detailLayout;
  return (
    <div className="@container">
      <div
        aria-hidden="true"
        className={cn(stepGrid, "hidden pb-1 text-xs font-semibold uppercase text-muted-foreground @lg:grid")}
      >
        <span>{first === "document" ? d.stage.columns.document : d.stageSteps.columns.step}</span>
        <span>{d.stage.columns.appShows}</span>
        <span>{d.stage.columns.turn}</span>
        <span>{d.stage.columns.due}</span>
        <span />
      </div>
      <ol>{children}</ol>
    </div>
  );
}

export type Turn = "student" | "meetta" | "longTerm" | null;

const turnVariant = { student: "warning", meetta: "tint", longTerm: "purple" } as const;

export function TurnBadge({ turn }: { turn: Turn }) {
  const { dictionary } = useLocale();
  if (!turn) return <span className="hidden text-muted-foreground @lg:inline">—</span>;
  return (
    <Badge variant={turnVariant[turn]} className="text-xs">
      {turn === "meetta" ? dictionary.detailLayout.stage.turns.meetta : dictionary.detailLayout.stage.turns.student}
    </Badge>
  );
}

/** Whose turn a step is: sent and waiting → Meetta; open → the student when they act, else Meetta; done or locked → none. */
export function stepTurn(step: Pick<ChecklistStep, "status" | "actor" | "kind">): Turn {
  if (step.status === "submitted") return "meetta";
  if (step.status !== "current" && step.status !== "changes_requested") return null;
  if (step.kind === "information") return null;
  return step.actor === "student" ? "student" : "meetta";
}

/** "13 Dec" in Yangon time, or null. */
export const dueDay = (iso: string | null | undefined): string | null =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Yangon" }).format(new Date(iso)) : null;

/** Turn and due of a card's rich row, read from the checklist step with that id (none while it loads). */
export function useStepColumns(studentId: number, stepId: string): { turn: Turn; due: string | null; step: ChecklistStep | null } {
  const checklist = useStudentChecklist(studentId, "active").data?.checklist ?? null;
  const step = checklist ? (findStep(checklist.tasks, stepId)?.step ?? null) : null;
  return { turn: step ? stepTurn(step) : null, due: dueDay(step?.dueAt), step };
}
