"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { ClaimButton } from "@/features/dashboard/components/ClaimButton";
import {
  dayLabel,
  elapsed,
  timeLabel,
  yangonDay,
} from "@/features/dashboard/lib/format";
import type { DashboardRow } from "@/features/dashboard/types";
import { ActorBadge } from "@/features/students/components/StudentStatus";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));

/** A bilingual stored title by locale; an empty Myanmar shows the English. */
const pick = (title: { en: string; mm: string } | undefined, locale: "en" | "my") =>
  (locale === "my" && title?.mm.trim() ? title.mm : title?.en) ?? "";

/** The owner's initial; the full name is the tooltip and the accessible name. */
function OwnerAvatar({ name }: { name: string }) {
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white"
    >
      {(Array.from(name.trim())[0] ?? "?").toUpperCase()}
    </span>
  );
}

export function QueueRow({ row, now }: { row: DashboardRow; now: number }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.today;
  const r = t.row;
  const overdue = row.group === "overdue";
  const mode = row.detail.mode ? r[row.detail.mode] : "";
  // Takes a Yangon day (YYYY-MM-DD) or an ISO instant.
  const day = (value: string) =>
    dayLabel(value.length > 10 ? yangonDay(value) : value, locale);
  const at = row.at;

  // When column: first (bold) line, optional second line; `late` turns the second line red.
  let when: [string, string?] = ["—"];
  let late = overdue;
  let title = "";
  let detail = "";
  let label = "";
  let href = `/students/${row.student.id}`;
  switch (row.kind) {
    case "review":
      title = fill(r.reviewTitle, {
        step: pick(row.detail.stepTitle, locale),
        task: pick(row.detail.taskTitle, locale),
      });
      if ((row.detail.count ?? 1) > 1) detail = fill(r.reviewCount, { count: row.detail.count ?? 0 });
      when = [at ? day(at) : "—", row.dueDay ? fill(r.promised, { date: day(row.dueDay) }) : undefined];
      label = t.action.openReview;
      href = `/students/${row.student.id}/review/${row.detail.documentId ?? ""}`;
      break;
    case "chat": {
      title = r.chatTitle;
      detail = fill(r.chatText, { text: (row.detail.text ?? "").split("\n")[0] });
      const wait = at ? elapsed(at, now) : null;
      when = [wait ? fill(r.waiting, { duration: fill(r[wait.unit], { n: wait.n }) }) : "—"];
      label = t.action.reply;
      href = `/inbox?student=${row.student.id}`;
      break;
    }
    case "consultation":
    case "outcome": {
      const base = fill(row.detail.purpose === "interview_practice" ? r.interview : r.consultation, { mode });
      title = base;
      const time = at ? timeLabel(at, locale) : "";
      if (row.kind === "consultation") {
        detail = mode;
        when = [fill(row.group === "today" ? r.todayAt : r.tomorrowAt, { time })];
        label = t.action.openConsultations;
      } else {
        detail = r.outcomeDetail;
        when = [fill(r.was, { date: at ? day(at) : "", time })];
        late = true;
        label = t.action.recordOutcome;
      }
      href = `/consultations?day=${row.dueDay ?? ""}`;
      break;
    }
    case "plan":
    case "changeRequest":
      title = row.kind === "plan" ? r.planTitle : r.changeTitle;
      detail = fill(row.kind === "plan" ? r.planDetail : r.changeDetail, { date: at ? day(at) : "" });
      when = [row.dueDay ? fill(r.promised, { date: day(row.dueDay) }) : "—"];
      label = t.action.openPlan;
      href = `/students/${row.student.id}/plan`;
      break;
    case "noNextAction":
      title = r.noActionTitle;
      detail = row.detail.customAction || r.noActionNothing;
      when = [
        "—",
        row.detail.nextCheck ? fill(r.checkWas, { date: day(row.detail.nextCheck) }) : r.noDate,
      ];
      late = true;
      label = t.action.setNextAction;
      break;
  }

  const [first, second] = when;
  // Consultation, plan and chat rows have one line: red when overdue.
  const firstRed = overdue && second === undefined;
  const journey = row.journey;
  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 xl:grid xl:grid-cols-[12rem_10rem_minmax(0,1fr)_6rem_5rem_14rem] xl:gap-x-3 xl:px-4",
      )}
    >
      <p className="order-1 min-w-0 text-sm xl:order-none">
        {(first !== "—" || !second) && (
          <span className={cn("font-semibold", firstRed && "text-destructive")}>{first}</span>
        )}
        {second && (
          <>
            {first !== "—" && " · "}
            <span className={cn("text-muted-foreground", late && "text-destructive")}>{second}</span>
          </>
        )}
      </p>
      <Link
        href={`/students/${row.student.id}`}
        className="order-2 min-w-0 flex-1 rounded-sm font-semibold wrap-anywhere hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:order-none xl:flex-none"
      >
        {row.student.name}
      </Link>
      <span aria-hidden="true" className="order-3 basis-full xl:hidden" />
      <p className="order-4 min-w-0 flex-1 basis-16 text-sm wrap-anywhere xl:order-none">
        <span className="font-semibold">{title}</span>
        {detail && <span className="hidden text-xs text-muted-foreground sm:inline"> · {detail}</span>}
      </p>
      <div className={cn("order-5 xl:order-none", journey && !journey.owner && "max-sm:hidden")}>{journey && <ActorBadge actor={journey.turn} />}</div>
      <div className="order-6 xl:order-none xl:flex xl:justify-center">
        {journey &&
          (journey.owner ? (
            <OwnerAvatar name={journey.owner.name} />
          ) : (
            <ClaimButton student={row.student} journey={journey} />
          ))}
      </div>
      <Link
        href={href}
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          // Long or Myanmar labels wrap inside the row instead of overflowing the card.
          "order-7 ml-auto h-auto min-h-9 max-w-full min-w-0 whitespace-normal py-1 text-center xl:order-none xl:justify-self-end",
        )}
      >
        {label}
      </Link>
    </li>
  );
}
