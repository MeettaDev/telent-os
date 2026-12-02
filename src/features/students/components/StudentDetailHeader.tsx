"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { StudentStatusBadge } from "@/features/students/components/detail/StudentStatusBadge";
import { RecordConsultationDialog } from "@/features/students/components/RecordConsultationDialog";
import {
  channelLabel,
  yangonDate,
} from "@/features/students/lib/detail-labels";
import type { DetailBannerState } from "@/features/students/lib/detail-banner";
import type { StudentDetail } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

export function StudentDetailHeader({
  student,
  banner,
  onSetNext,
}: {
  student: StudentDetail;
  banner: DetailBannerState;
  onSetNext: (opener: HTMLElement) => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const [recording, setRecording] = useState(false);
  const recordButton = useRef<HTMLButtonElement | null>(null);
  // Record consultation only while it can work: a journey, no open booking, no consultation yet.
  const canRecord =
    !!student.journey && !student.openBookingDate && !student.consultationDone;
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
            {student.journey && (
              <Button
                type="button"
                className="rounded-full px-6 text-sm"
                onClick={(event) => onSetNext(event.currentTarget)}
              >
                {s.detailSetNext}
              </Button>
            )}
            <Link
              href={"/students/" + student.id + "/plan"}
              className={
                buttonVariants({ variant: "outline", size: "sm" }) +
                " rounded-full px-4 text-sm"
              }
            >
              {s.planLink}
            </Link>
            <Link
              href={"/students/" + student.id + "/checklist"}
              className={
                buttonVariants({ variant: "outline", size: "sm" }) +
                " rounded-full px-4 text-sm"
              }
            >
              {s.checklistLink}
            </Link>
            {canRecord && (
              <Button
                ref={recordButton}
                type="button"
                size="sm"
                variant="outline"
                className="rounded-full px-4 text-sm"
                onClick={() => setRecording(true)}
              >
                {s.recordAction}
              </Button>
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
      {recording && (
        <RecordConsultationDialog
          studentId={student.id}
          studentName={student.name}
          openBookingDate={student.openBookingDate}
          onClose={() => setRecording(false)}
          returnFocus={() => recordButton.current?.focus()}
        />
      )}
    </>
  );
}
