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
import { OwnerAvatar } from "@/features/students/components/OwnerAvatar";
import { useRouteLabel } from "@/features/students/components/StudentCard";
import { ProgressSteps } from "@/features/students/components/ProgressSteps";
import { ActorBadge } from "@/features/students/components/StudentStatus";
import { yangonToday } from "@/features/students/lib/student-workflow";
import {
  journeyStages,
  type StudentListRow,
} from "@/features/students/types/list";
import { useLocale } from "@/providers/locale-provider";

const DAY = 86_400_000;

function daysBetween(from: string, to: string) {
  return Math.round(
    (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / DAY,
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
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const s = dictionary.students;
  const l = s.list;
  const tag = "en-US";
  const today = yangonToday();
  const fmt = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(tag, { ...options, timeZone: "UTC" });
  const signUpDate = new Intl.DateTimeFormat(tag, {
    month: "short",
    day: "numeric",
    timeZone: "Asia/Yangon",
  });
  const sameYearDate = fmt({ month: "short", day: "numeric" });
  const otherYearDate = fmt({
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const monthYear = fmt({ month: "short", year: "numeric" });
  const routeLabel = useRouteLabel();
  const channels: Record<string, string> = s.addChannels;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const [editing, setEditing] = useState<StudentListRow | null>(null);
  const router = useRouter();
  const changeLabel = dictionary.detailBanner.changeRequested;
  const opener = useRef<HTMLButtonElement | null>(null);
  const dash = <span className="text-muted-foreground">—</span>;

  const dateText = (student: StudentListRow) => {
    const date = student.nextCheck;
    if (!date) return <span className="text-destructive">{t.noDate}</span>;
    if (date === today) return t.today;
    const parsed = new Date(date + "T00:00:00Z");
    return (
      date.slice(0, 4) === today.slice(0, 4) ? sameYearDate : otherYearDate
    ).format(parsed);
  };
  const overdue = (student: StudentListRow) => {
    if (!student.nextCheck || student.nextCheck >= today) return null;
    const days = daysBetween(student.nextCheck, today);
    return days === 1
      ? l.overdueOne
      : l.overdueMany.replace("{n}", String(days));
  };
  const subLine = (student: StudentListRow) => {
    if (!student.stage) return l.noJourney;
    const parts =
      student.signUp.state === "signedUp"
        ? [
            s.signUpAt.replace(
              "{date}",
              signUpDate.format(new Date(student.signUp.at)),
            ),
          ]
        : [s.signUpNot];
    if (student.contactChannel)
      parts.push(
        l.channelLinked.replace(
          "{channel}",
          channels[student.contactChannel] ?? student.contactChannel,
        ),
      );
    return parts.join(" · ");
  };
  const schoolLine = (student: StudentListRow) => {
    const route = student.route ? routeLabel(student.route) : l.routeNotSet;
    return student.startDate
      ? route +
          " · " +
          monthYear.format(new Date(student.startDate + "T00:00:00Z"))
      : route;
  };
  const step = (student: StudentListRow) => {
    if (!student.stage) return null;
    const order: readonly string[] = student.stageOrder ?? journeyStages;
    return t.journeyLabel
      .replace("{step}", String(order.indexOf(student.stage) + 1))
      .replace("{total}", String(order.length));
  };
  const nextStep = (student: StudentListRow) =>
    student.stage ? (
      student.customAction?.trim() ? (
        <span className="font-semibold wrap-anywhere">
          {student.customAction}
        </span>
      ) : (
        <span className="font-semibold text-destructive">{l.noAction}</span>
      )
    ) : (
      dash
    );

  const studentName = (student: StudentListRow) => (
    <>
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
          aria-label={changeLabel.replace("{name}", student.name)}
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
    </>
  );
  const editButton = (student: StudentListRow) =>
    student.signUp.state === "notSignedUp" && (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label={s.editAction.replace("{name}", student.name)}
        onClick={(event) => {
          opener.current = event.currentTarget;
          setEditing(student);
        }}
      >
        <Pencil aria-hidden="true" className="size-4" />
      </Button>
    );
  const ownerAvatar = (student: StudentListRow) =>
    student.owner ? (
      <span
        role="img"
        aria-label={student.owner.name}
        title={student.owner.name}
      >
        <OwnerAvatar name={student.owner.name} />
      </span>
    ) : (
      <span title={l.unassigned} aria-label={l.unassigned}>
        {dash}
      </span>
    );

  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        {!rows ? (
          <>
            <TableSkeleton
              rows={pageSize}
              label={t.title}
              className="hidden md:table [&>tbody>tr>td]:px-2.5! [&>thead>tr>th]:px-2.5! xl:[&>tbody>tr>td]:px-4! xl:[&>thead>tr>th]:px-4!"
              compact
              columns={[
                {
                  label: l.columns.student,
                  placeholder: "text",
                  width: "w-36",
                },
                { label: l.columns.school, placeholder: "text", width: "w-40" },
                {
                  label: l.columns.progress,
                  placeholder: "text",
                  width: "w-28",
                },
                {
                  label: l.columns.nextStep,
                  placeholder: "text",
                  width: "w-40",
                },
                { label: l.columns.turn, placeholder: "badge", width: "w-16" },
                { label: l.columns.date, placeholder: "text", width: "w-16" },
                {
                  label: l.columns.owner,
                  placeholder: "text",
                  width: "size-8 rounded-full",
                },
              ]}
            />
            <div aria-hidden="true" className="divide-y md:hidden">
              {Array.from({ length: Math.min(pageSize, 5) }, (_, index) => (
                <div key={index} className="space-y-2 p-4">
                  <div className="h-4 w-40 rounded bg-muted motion-safe:animate-pulse" />
                  <div className="h-4 w-56 rounded bg-muted motion-safe:animate-pulse" />
                  <div className="h-4 w-32 rounded bg-muted motion-safe:animate-pulse" />
                </div>
              ))}
            </div>
          </>
        ) : rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {emptyText ?? t.empty}
          </p>
        ) : (
          <>
            <Table
              aria-label={t.title}
              className="hidden md:table [&>tbody>tr>td]:px-2.5! [&>thead>tr>th]:px-2.5! xl:[&>tbody>tr>td]:px-4! xl:[&>thead>tr>th]:px-4!"
              compact
            >
              <TableHeader>
                <TableRow>
                  <TableHead>{l.columns.student}</TableHead>
                  <TableHead>{l.columns.school}</TableHead>
                  <TableHead>{l.columns.progress}</TableHead>
                  <TableHead>{l.columns.nextStep}</TableHead>
                  <TableHead>{l.columns.turn}</TableHead>
                  <TableHead className="whitespace-nowrap">
                    {l.columns.date}
                  </TableHead>
                  <TableHead className="whitespace-nowrap">
                    {l.columns.owner}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((student) => {
                  const late = overdue(student);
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
                      <TableCell className="min-w-32 py-3">
                        {studentName(student)}
                        <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground wrap-anywhere">
                          {subLine(student)}
                          {editButton(student)}
                        </p>
                      </TableCell>
                      <TableCell className="min-w-24">
                        {student.stage ? (
                          <>
                            <p className="wrap-anywhere">
                              {student.school ?? dash}
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">
                              {schoolLine(student)}
                            </p>
                          </>
                        ) : (
                          dash
                        )}
                      </TableCell>
                      <TableCell>
                        {student.stage ? (
                          <ProgressSteps
                            stage={student.stage}
                            order={student.stageOrder}
                            label={step(student) ?? ""}
                          />
                        ) : (
                          dash
                        )}
                      </TableCell>
                      <TableCell className="min-w-24">
                        {nextStep(student)}
                        {late && (
                          <p className="mt-1 text-sm text-destructive">
                            {late}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        {student.turn ? (
                          <ActorBadge actor={student.turn} />
                        ) : (
                          dash
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-semibold">
                        {student.stage ? dateText(student) : dash}
                      </TableCell>
                      <TableCell>{ownerAvatar(student)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <ul aria-label={t.title} className="divide-y md:hidden">
              {rows.map((student) => {
                const late = overdue(student);
                return (
                  <li key={student.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        {studentName(student)}
                        <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground wrap-anywhere">
                          {subLine(student)}
                          {editButton(student)}
                        </p>
                      </div>
                      {student.turn && <ActorBadge actor={student.turn} />}
                    </div>
                    {student.stage && (
                      <ProgressSteps
                        stage={student.stage}
                        order={student.stageOrder}
                        label={step(student) ?? ""}
                      />
                    )}
                    {student.stage && (
                      <>
                        <div>
                          {nextStep(student)}
                          {late && (
                            <p className="text-sm text-destructive">{late}</p>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground wrap-anywhere">
                          {[student.school, schoolLine(student)]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold">
                        {student.stage ? dateText(student) : dash}
                      </span>
                      {ownerAvatar(student)}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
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
