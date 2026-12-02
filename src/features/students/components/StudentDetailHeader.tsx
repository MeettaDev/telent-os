"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { ProgressBadges } from "@/features/students/components/StudentStatus";
import { RecordConsultationDialog } from "@/features/students/components/RecordConsultationDialog";
import { EditUnclaimedStudentDialog } from "@/features/students/components/EditUnclaimedStudentDialog";
import type { StudentDetail } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

export function StudentDetailHeader({
  student,
  onSetNext,
}: {
  student: StudentDetail;
  onSetNext: (opener: HTMLElement) => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState(false);
  const recordButton = useRef<HTMLButtonElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const recordBlocked =
    !student.journey || !!student.openBookingDate || student.consultationDone;
  const planNext =
    student.consultationDone && !!student.journey && !student.planSent;
  const signedUp = student.signUp.state === "signedUp";
  const initial = (Array.from(student.name.trim())[0] ?? "?").toUpperCase();
  return (
    <>
      <WorkspacePageHeader
        title={student.name}
        back={{ href: "/students", label: t.breadcrumb }}
        avatar={
          student.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote Google photo, no loader configured
            <img
              src={student.image}
              alt=""
              referrerPolicy="no-referrer"
              className="mt-0.5 size-10 shrink-0 rounded-full object-cover sm:size-14"
            />
          ) : (
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-tint text-xl font-semibold text-primary-hover sm:size-14 sm:text-2xl"
            >
              {initial}
            </span>
          )
        }
        breadcrumbs={[
          { label: t.breadcrumb, href: "/students" },
          { label: student.name },
        ]}
        actions={
          <>
            <Button
              ref={recordButton}
              type="button"
              size="sm"
              variant="outline"
              className="text-sm"
              disabled={recordBlocked}
              aria-describedby={recordBlocked ? "record-hint" : undefined}
              onClick={() => setRecording(true)}
            >
              {s.recordAction}
            </Button>
            <Link
              href={"/students/" + student.id + "/plan"}
              className={
                buttonVariants({
                  variant: planNext ? "default" : "outline",
                  size: "sm",
                }) + " text-sm"
              }
            >
              {s.planLink}
            </Link>
            <Link
              href={"/students/" + student.id + "/checklist"}
              className={
                buttonVariants({ variant: "outline", size: "sm" }) + " text-sm"
              }
            >
              {s.checklistLink}
            </Link>
            {student.journey && (
              <Button
                type="button"
                size="sm"
                className="text-sm"
                onClick={(event) => onSetNext(event.currentTarget)}
              >
                {s.detailSetNext}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          {student.signUp.state === "signedUp" ? (
            <Badge
              variant="tint"
              className="whitespace-normal px-2 text-sm leading-4"
            >
              {s.signUpAt.replace(
                "{date}",
                new Intl.DateTimeFormat(locale === "my" ? "my-MM" : "en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "Asia/Yangon",
                }).format(new Date(student.signUp.at)),
              )}
            </Badge>
          ) : (
            <>
              <Badge
                variant="secondary"
                className="whitespace-normal px-2 text-sm leading-4"
              >
                {s.signUpNot}
              </Badge>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={s.editAction.replace("{name}", student.name)}
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setEditing(true);
                }}
              >
                <Pencil aria-hidden="true" className="size-4" />
              </Button>
            </>
          )}
          <span className="min-w-0 text-sm text-muted-foreground wrap-anywhere">
            {student.email ?? "—"}
          </span>
        </div>
        <ProgressBadges
          className="mt-2"
          onboardingDone={student.onboardingDone}
          consultationDone={student.consultationDone}
        />
        {recordBlocked && (
          <p id="record-hint" className="mt-2 text-sm text-muted-foreground">
            {!student.journey
              ? s.recordHintNoJourney.replace("{name}", student.name)
              : student.consultationDone
                ? planNext
                  ? s.recordAlreadyDone + " " + s.recordNextPlan
                  : s.recordAlreadyDone
                : s.recordHintOpenBooking}{" "}
            {student.journey && student.openBookingDate && (
              <Link
                href={"/consultations?day=" + student.openBookingDate}
                className="font-semibold underline"
              >
                {s.recordHintLink}
              </Link>
            )}
          </p>
        )}
      </WorkspacePageHeader>
      {recording && (
        <RecordConsultationDialog
          studentId={student.id}
          studentName={student.name}
          openBookingDate={student.openBookingDate}
          onClose={() => setRecording(false)}
          returnFocus={() => recordButton.current?.focus()}
        />
      )}
      {editing && !signedUp && (
        <EditUnclaimedStudentDialog
          student={student}
          onClose={() => setEditing(false)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
    </>
  );
}
