"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { StudentStatusBadge } from "@/features/students/components/detail/StudentStatusBadge";
import { pillActionClass } from "@/features/students/components/detail/ConsultationSteps";
import { DeactivateStudentDialog } from "@/features/students/components/DeactivateStudentDialog";
import { RecordContactDialog } from "@/features/students/components/RecordContactDialog";
import { RecordOutcomeSheet } from "@/features/students/components/detail/RecordOutcomeSheet";
import { recordOutcomeTarget } from "@/features/students/lib/consultation-outcome";
import {
  channelLabel,
  yangonDate,
} from "@/features/students/lib/detail-labels";
import type { DetailBannerState } from "@/features/students/lib/detail-banner";
import { cameInByChannels } from "@/features/students/types/create";
import type { StudentDetail } from "@/features/students/types/detail";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export function StudentDetailHeader({
  student,
  banner,
  reloadAction,
  onSetNext,
}: {
  student: StudentDetail;
  banner: DetailBannerState;
  reloadAction: ReactNode;
  onSetNext: (opener: HTMLElement) => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const [recording, setRecording] = useState(false);
  const recordButton = useRef<HTMLButtonElement | null>(null);
  // Record contact: the header button, or Open record from Add student (?recordContact=<came in by>).
  const [contactOpen, setContactOpen] = useState(false);
  const contactButton = useRef<HTMLButtonElement | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fromParam = params.get("recordContact");
  const paramChannel = cameInByChannels.find((c) => c === fromParam);
  // Only a real "came in by" channel opens the card; any other ?recordContact is dropped.
  const fromAddStudent = paramChannel !== undefined;
  const dropParam = () => {
    const next = new URLSearchParams(params.toString());
    next.delete("recordContact");
    const qs = next.toString();
    router.replace(qs ? pathname + "?" + qs : pathname, { scroll: false });
  };
  const closeContact = () => {
    setContactOpen(false);
    if (fromParam !== null) dropParam();
  };
  useEffect(() => {
    if (fromParam !== null && paramChannel === undefined) dropParam();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the param changes
  }, [fromParam]);
  // Header Record outcome per the doc's rule (hidden before the booking starts, or once recorded).
  const [now, setNow] = useState(() => Date.now());
  const startsAt = student.openBooking?.startsAt;
  useEffect(() => {
    // Record outcome appears when the open booking starts, without a reload.
    const delay = startsAt ? Date.parse(startsAt) - Date.now() : 0;
    if (delay <= 0 || delay > 2 ** 31 - 1) return;
    const timer = setTimeout(() => setNow(Date.now()), delay + 500);
    return () => clearTimeout(timer);
  }, [startsAt]);
  // 16.2: a deactivated student's page is read-only; a past booking's outcome can still be recorded.
  const readOnly = student.deactivation !== null;
  // A walk-in writes a new outcome, which the server refuses on a deactivated student.
  const outcomeTarget = recordOutcomeTarget(student, now, "header");
  const canRecord = outcomeTarget !== null && !(readOnly && outcomeTarget.kind === "walkIn");
  const initial = (Array.from(student.name.trim())[0] ?? "?").toUpperCase();
  const channels: Record<string, string> = s.addChannels;
  const channel = student.journey?.contactChannel;
  const origin = student.addedBy
    ? dictionary.detailBanner.addedBy
        .replace("{date}", yangonDate(student.addedBy.at, locale))
        .replace("{name}", student.addedBy.name)
    : student.signUp.state === "signedUp"
      ? s.signUpAt.replace("{date}", yangonDate(student.signUp.at, locale))
      : s.signUpNot;
  const contact = [
    channelLabel(channels, channel),
    student.onboarding?.phone,
    origin,
  ].filter(Boolean);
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
              className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-semibold text-primary-foreground sm:size-14 sm:text-2xl"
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
            {reloadAction}
            <Link
              href={"/students/" + student.id + "/plan"}
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                pillActionClass,
              )}
            >
              {s.planLink}
            </Link>
            {!readOnly && (
            <Button
              ref={contactButton}
              type="button"
              size="sm"
              variant="outline"
              className={pillActionClass}
              onClick={() => setContactOpen(true)}
            >
              {dictionary.recordContact.button}
            </Button>
            )}
            {canRecord && (
              <Button
                ref={recordButton}
                type="button"
                size="sm"
                variant="outline"
                className={pillActionClass}
                onClick={() => setRecording(true)}
              >
                {dictionary.recordOutcome.title}
              </Button>
            )}
            {student.journey && !readOnly && (
              <Button
                type="button"
                size="sm"
                className={pillActionClass}
                onClick={(event) => onSetNext(event.currentTarget)}
              >
                {s.detailSetNext}
              </Button>
            )}
            <Link
              href={"/inbox?filter=all&student=" + student.id}
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                pillActionClass,
              )}
            >
              {t.detail.message}
            </Link>
            <DeactivateStudentDialog
              student={student}
              mode={readOnly ? "reactivate" : "deactivate"}
              expectedKind={student.deactivation?.kind}
            />
            {student.deactivation?.kind === "self" && (
              // Decision 3: staff may deactivate a self-deleted student, so signing in no longer restores it.
              <DeactivateStudentDialog student={student} mode="deactivate" />
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StudentStatusBadge kind={banner.badge} />
          <p className="min-w-0 text-sm text-muted-foreground wrap-anywhere">
            {contact.join(" · ")}
          </p>
        </div>
      </WorkspacePageHeader>
      {(contactOpen || fromAddStudent) && !readOnly && (
        <RecordContactDialog
          studentId={student.id}
          studentName={student.name}
          initialChannel={paramChannel}
          requireConfirm={fromAddStudent}
          onClose={closeContact}
          returnFocus={() => contactButton.current?.focus()}
        />
      )}
      <RecordOutcomeSheet
        student={student}
        open={recording}
        onOpenChange={setRecording}
        returnFocus={() => recordButton.current?.focus()}
      />
    </>
  );
}
