"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Pagination, type PageSize } from "@/common/components/Pagination";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { EditUnclaimedStudentDialog } from "@/features/students/components/EditUnclaimedStudentDialog";
import {
  ActorBadge,
  ProgressBadges,
} from "@/features/students/components/StudentStatus";
import {
  journeyStages,
  type StudentListRow,
} from "@/features/students/types/list";
import { useLocale } from "@/providers/locale-provider";
import { cn } from "@/lib/utils";

function initials(name: string) {
  return (Array.from(name.trim())[0] ?? "?").toUpperCase();
}

function Avatar({
  name,
  image,
  className,
}: {
  name: string;
  image?: string | null;
  className?: string;
}) {
  const base = "size-8 shrink-0 rounded-full";
  if (image)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote Google photo, no loader configured
      <img
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        className={cn(base, "object-cover", className)}
      />
    );
  return (
    <span
      aria-hidden="true"
      className={cn(
        base,
        "inline-flex items-center justify-center bg-primary text-sm font-semibold text-white",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function StudentsTable({
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  emptyText,
}: {
  /** undefined while the page is loading: shows the skeleton. */
  rows: StudentListRow[] | undefined;
  total: number;
  page: number;
  pageSize: PageSize;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSize) => void;
  /** Shown when the page has no rows; defaults to the generic text. */
  emptyText?: string;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const tag = locale === "my" ? "my-MM" : "en-US";
  const signUpDate = new Intl.DateTimeFormat(tag, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Yangon",
  });
  const checkDate = new Intl.DateTimeFormat(tag, {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Yangon",
  });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const [editing, setEditing] = useState<StudentListRow | null>(null);
  const router = useRouter();
  const changeLabel = dictionary.detailBanner.changeRequested;
  const opener = useRef<HTMLButtonElement | null>(null);
  const dash = <span className="text-muted-foreground">—</span>;

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        {!rows ? (
          <TableSkeleton
            rows={pageSize}
            label={t.title}
            className="min-w-5xl"
            compact
            columns={[
              {
                label: t.columns.student,
                placeholder: "text",
                width: "w-36",
                extra: (
                  <div className="size-8 rounded-full bg-muted" aria-hidden />
                ),
              },
              { label: s.signUpColumn, placeholder: "badge", width: "w-32" },
              { label: t.columns.journey, placeholder: "text", width: "w-24" },
              { label: t.columns.now, placeholder: "text", width: "w-40" },
              { label: t.columns.turn, placeholder: "badge", width: "w-16" },
              {
                label: t.columns.nextCheck,
                placeholder: "text",
                width: "w-16",
              },
              {
                label: t.columns.owner,
                placeholder: "text",
                width: "size-8 rounded-full",
              },
            ]}
          />
        ) : rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {emptyText ?? t.empty}
          </p>
        ) : (
          <Table aria-label={t.title} className="min-w-5xl" compact>
            <TableHeader>
              <TableRow>
                <TableHead>{t.columns.student}</TableHead>
                <TableHead>{s.signUpColumn}</TableHead>
                <TableHead>{t.columns.journey}</TableHead>
                <TableHead>{t.columns.now}</TableHead>
                <TableHead>{t.columns.turn}</TableHead>
                <TableHead className="whitespace-nowrap">
                  {t.columns.nextCheck}
                </TableHead>
                <TableHead className="whitespace-nowrap">
                  {t.columns.owner}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((student) => {
                const step = student.stage
                  ? journeyStages.findIndex(
                      (stage) => stage === student.stage,
                    ) + 1
                  : 0;
                return (
                  <TableRow
                    key={student.id}
                    className="cursor-pointer"
                    onClick={(event) => {
                      // The name link stays the keyboard path; clicks on buttons and links keep their own action.
                      if (
                        event.target instanceof Element &&
                        event.target.closest("a, button")
                      )
                        return;
                      router.push("/students/" + student.id);
                    }}
                  >
                    <TableCell className="min-w-64">
                      <div className="flex items-center gap-3">
                        <Avatar name={student.name} image={student.image} />
                        <div className="min-w-0">
                          <Link
                            href={"/students/" + student.id}
                            className="rounded-sm font-semibold wrap-anywhere hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {student.name}
                          </Link>
                          {student.deactivated && (
                            <Badge variant="secondary" className="ms-2 align-middle">
                              {s.deactivation.badge}
                            </Badge>
                          )}
                          {student.changePending && (
                            // Red dot to the plan page; the label shows on hover and keyboard focus.
                            <Link
                              href={"/students/" + student.id + "/plan"}
                              aria-label={changeLabel.replace(
                                "{name}",
                                student.name,
                              )}
                              className="group relative ms-2 inline-flex size-4 items-center justify-center rounded-full align-middle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span className="size-2.5 rounded-full bg-destructive ring-2 ring-destructive/20" />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute bottom-full start-1/2 z-30 mb-1.5 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-semibold text-background shadow-md group-hover:block group-focus-visible:block rtl:translate-x-1/2"
                              >
                                {changeLabel.replace("{name}", student.name)}
                              </span>
                            </Link>
                          )}
                          <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">
                            {student.email ?? "—"}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {student.signUp.state === "signedUp" ? (
                        <Badge variant="success">
                          {s.signUpAt.replace(
                            "{date}",
                            signUpDate.format(new Date(student.signUp.at)),
                          )}
                        </Badge>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Badge variant="secondary">{s.signUpNot}</Badge>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            aria-label={s.editAction.replace(
                              "{name}",
                              student.name,
                            )}
                            onClick={(event) => {
                              opener.current = event.currentTarget;
                              setEditing(student);
                            }}
                          >
                            <Pencil aria-hidden="true" className="size-4" />
                          </Button>
                        </span>
                      )}
                      <ProgressBadges
                        className="mt-1 max-sm:flex-col max-sm:items-start"
                        onboardingDone={student.onboardingDone}
                        consultationDone={student.consultationDone}
                      />
                    </TableCell>
                    <TableCell className="w-32">
                      {step ? (
                        <div
                          role="img"
                          aria-label={t.journeyLabel.replace(
                            "{step}",
                            String(step),
                          )}
                          className="grid grid-cols-6 gap-1"
                        >
                          {journeyStages.map((stage, index) => (
                            <span
                              key={stage}
                              className={cn(
                                "h-1.5 min-w-3 rounded-full",
                                index < step - 1
                                  ? "bg-emerald-700"
                                  : index === step - 1
                                    ? "bg-primary"
                                    : "bg-border",
                              )}
                            />
                          ))}
                        </div>
                      ) : (
                        dash
                      )}
                    </TableCell>
                    <TableCell className="min-w-56 font-semibold">
                      {student.customAction || dash}
                    </TableCell>
                    <TableCell>
                      {student.turn ? (
                        <ActorBadge actor={student.turn} />
                      ) : (
                        dash
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-semibold">
                      {student.nextCheck
                        ? checkDate.format(
                            new Date(student.nextCheck + "T00:00:00+06:30"),
                          )
                        : dash}
                    </TableCell>
                    <TableCell>
                      {student.owner ? (
                        <span
                          role="img"
                          aria-label={student.owner.name}
                          title={student.owner.name}
                        >
                          <Avatar name={student.owner.name} />
                        </span>
                      ) : (
                        dash
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {total > 0 && (
          <Pagination
            currentPage={Math.min(page, totalPages)}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            pageSize={pageSize}
            tableLabel={t.title}
            totalPages={totalPages}
            totalRows={total}
          />
        )}
      </CardContent>
      {editing && (
        <EditUnclaimedStudentDialog
          student={editing}
          onClose={() => setEditing(null)}
          returnFocus={() => opener.current?.focus()}
        />
      )}
    </Card>
  );
}
