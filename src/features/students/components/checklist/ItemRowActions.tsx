"use client";
import { useState } from "react";
import Link from "next/link";
import { Ellipsis } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmForStudentDialog } from "@/features/students/components/long-term/ConfirmForStudentDialog";
import { useStudent } from "@/features/students/queries";
import { staffItemDocumentId } from "@/features/students/review-documents";
import { localized } from "@/features/task-templates/labels";
import { useLocale } from "@/providers/locale-provider";
import type { ChecklistStep } from "../../types/checklist";
import { MarkDoneDialog, SetAppointmentDialog, UndoDoneDialog } from "./ItemDialogs";

type Action = "appointment" | "done" | "doneForStudent" | "undo";

/** What the row menu offers on a staff-added step (the server enforces the same rules). */
export function itemActions(step: ChecklistStep): Action[] {
  if (!step.item || step.status === "locked") return [];
  const completed = step.status === "completed";
  const timed = step.kind === "appointment" || step.kind === "external_milestone";
  return [
    ...(step.kind === "appointment" && !completed ? (["appointment"] as const) : []),
    ...(timed && !completed ? (["done"] as const) : []),
    // 36.4: staff mark a student-actor confirmation step done for the student.
    ...(step.confirmable && step.status === "current" ? (["doneForStudent"] as const) : []),
    ...((timed || step.kind === "confirmation") && completed ? (["undo"] as const) : []),
  ];
}

/** The ⋯ menu of a staff-added step: Set appointment, Mark done, Undo done, Open review. Dialogs mount per open. */
export function ItemRowActions({ step, studentId }: { step: ChecklistStep; studentId: number }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.students.items;
  const [open, setOpen] = useState<Action>();
  const item = step.item;
  const studentName = useStudent(studentId).data?.name ?? "";
  const actions = itemActions(step);
  // 36.1 Q7: an open step staff can upload on (`uploadable`, current or changes_requested) opens its review page with no attempt too.
  const reviewable =
    !!item?.latestAttempt ||
    (step.uploadable === true && (step.status === "current" || step.status === "changes_requested"));
  if (!item || (actions.length === 0 && !reviewable)) return null;
  const title = localized(step.content.title, locale);
  const dialog = { studentId, stepId: step.id, title, item, onClose: () => setOpen(undefined) };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            aria-label={t.menu.replace("{item}", () => title)}
            className="size-8 rounded-lg p-0"
          >
            <Ellipsis aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          {reviewable && (
            <DropdownMenuItem asChild>
              <Link href={`/students/${studentId}/review/${staffItemDocumentId(step.stepKey)}`}>
                {t.openReview}
              </Link>
            </DropdownMenuItem>
          )}
          {actions.includes("appointment") && (
            <DropdownMenuItem onSelect={() => setOpen("appointment")}>
              {item.appointment ? t.changeAppointment : t.setAppointment}
            </DropdownMenuItem>
          )}
          {actions.includes("done") && (
            <DropdownMenuItem onSelect={() => setOpen("done")}>{t.markDone.action}</DropdownMenuItem>
          )}
          {actions.includes("doneForStudent") && (
            <DropdownMenuItem onSelect={() => setOpen("doneForStudent")}>
              {dictionary.confirmForStudent.markDone}
            </DropdownMenuItem>
          )}
          {actions.includes("undo") && (
            <DropdownMenuItem onSelect={() => setOpen("undo")}>{t.undo.action}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {open === "appointment" && <SetAppointmentDialog {...dialog} />}
      {open === "done" && <MarkDoneDialog {...dialog} />}
      {open === "doneForStudent" && (
        <ConfirmForStudentDialog
          studentId={studentId}
          studentName={studentName}
          target={{ kind: "markDone", stepId: step.id, expectedLatestId: item.latestRecordId, itemTitle: title }}
          onClose={dialog.onClose}
        />
      )}
      {open === "undo" && <UndoDoneDialog {...dialog} />}
    </>
  );
}
