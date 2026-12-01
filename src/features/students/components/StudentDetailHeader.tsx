"use client";
import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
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
  const opener = useRef<HTMLElement | null>(null);
  const signedUp = student.signUp.state === "signedUp";
  const initial = (Array.from(student.name.trim())[0] ?? "?").toUpperCase();
  return (
    <>
      <WorkspacePageHeader
        title={student.name}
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
          student.journey && (
            <Button
              type="button"
              size="sm"
              className="text-sm"
              onClick={(event) => onSetNext(event.currentTarget)}
            >
              {s.detailSetNext}
            </Button>
          )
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
      </WorkspacePageHeader>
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
