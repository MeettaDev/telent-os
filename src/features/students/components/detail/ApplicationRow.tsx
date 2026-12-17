"use client";
import { Check } from "lucide-react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ButtonId, CardRow, RowButton, RowLine } from "./application-rows";
import { yangonDateDay, yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { localized } from "@/features/task-templates/labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export type StepState = "done" | "current" | "later";

const pill =
  "h-8 shrink-0 rounded-full border-primary/60 px-3 text-sm text-primary-hover";
const yangonDayKey = (iso: string) => new Date(Date.parse(iso) + 6.5 * 3_600_000).toISOString().slice(0, 10);

export function useApplicationCopy() {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.application;
  const modes = dictionary.detailLayout.steps;
  const fill = (s: string, v: Record<string, string | number>) =>
    Object.entries(v).reduce((acc, [k, x]) => acc.replace(`{${k}}`, String(x)), s);

  const money = (minor: number, currency: string) =>
    new Intl.NumberFormat(locale === "my" ? "my-MM" : "en-GB", {
      style: "currency",
      currency: currency === "USD" ? "USD" : "KRW",
    }).format(currency === "USD" ? minor / 100 : minor);

  /** The text of one detail line, and the link it carries (the practice day), if any. */
  function line(l: RowLine): { text: string; href?: string; button?: RowButton | null } {
    const day = (iso: string) => yangonDay(iso);
    switch (l.kind) {
      case "writing": {
        const names = dictionary.studentWorkspace.review.papers;
        const name = names[l.doc];
        const status = l.attempt
          ? { submitted: t.status.checking, changes_requested: t.status.fixNeeded, approved: t.status.approved }[l.attempt.status]
          : t.status.toSend;
        return {
          text: l.attempt
            ? fill(t.writingLine, { name, status, n: l.attempt.attempt })
            : fill(t.writingLineNoVersion, { name, status }),
          button: l.button,
        };
      }
      case "toSend":
        return { text: t.toSend };
      case "sent": {
        const date = yangonDateDay(l.date);
        return { text: l.number ? fill(t.sent, { date, number: l.number }) : fill(t.sentNoNumber, { date }) };
      }
      case "practice": {
        const p = t.practice;
        if (l.state === "none") return { text: p.none };
        if (l.state === "done") {
          const date = yangonDay(l.at!);
          return { text: l.by ? fill(p.done, { date, name: l.by }) : fill(p.doneNoName, { date }) };
        }
        const href = `/consultations?day=${yangonDayKey(l.at!)}`;
        return l.state === "missed"
          ? { text: fill(p.missed, { day: day(l.at!) }), href }
          : {
              text: fill(p.booked, { day: day(l.at!), time: yangonTime(l.at!), mode: modes[l.mode!] }),
              href,
            };
      }
      case "interview":
        return {
          text: l.date
            ? fill(l.date > yangonToday() ? t.interviewScheduled : t.interviewDone, { date: yangonDateDay(l.date) })
            : t.interviewNotRecorded,
        };
      case "result":
        return l.state === "waiting"
          ? { text: fill(t.waitingFor, { school: "" }) }
          : { text: fill(l.state === "accepted" ? t.accepted : t.rejected, { date: yangonDateDay(l.date ?? "") }) };
      case "invoice":
        return { text: fill(t.invoice, { amount: money(l.amountMinor, l.currency), date: yangonDateDay(l.payBy) }), button: l.button };
      case "receipt":
        return { text: l.sentAt ? fill(t.receiptSent, { date: yangonDay(l.sentAt) }) : t.receiptWaiting, button: l.button };
      case "certificate":
        return { text: fill(t.certificateReceived, { date: yangonDateDay(l.date) }), button: l.button };
      case "certificateWaiting":
        return { text: t.certificateWaiting };
    }
  }
  const label = (id: ButtonId) =>
    id === "sendForStudent"
      ? dictionary.sendForStudent.button
      : id === "bookPractice" || id === "movePractice" || id === "cancelBooking"
        ? dictionary.bookingForStudent.buttons[id]
        : t.buttons[id === "changeSent" || id === "changeInterview" ? "change" : id];
  return { t, line, label, fill, locale };
}

function ActionButton({
  b,
  label,
  onClick,
  className,
}: {
  b: RowButton;
  label: string;
  onClick: (opener: HTMLElement) => void;
  className?: string;
}) {
  if (b.href) {
    const external = !b.href.startsWith("/");
    const props = { className: cn(buttonVariants({ variant: "outline", size: "sm" }), pill, className) };
    return external ? (
      <a href={b.href} target="_blank" rel="noopener noreferrer" {...props}>{label}</a>
    ) : (
      <Link href={b.href} {...props}>{label}</Link>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={b.disabled}
      className={cn(pill, className)}
      onClick={(e) => onClick(e.currentTarget)}
    >
      {label}
    </Button>
  );
}

/** Design as ConsultationSteps: green check done, blue number for the first open step, grey after. */
export function ApplicationRow({
  n,
  row,
  state,
  schoolName,
  onButton,
  readOnly = false,
}: {
  n: number;
  row: CardRow;
  state: StepState;
  schoolName: string | null;
  onButton: (id: ButtonId, row: CardRow, opener: HTMLElement) => void;
  /** 16.2: a deactivated student: Record and Change are hidden; View and History stay. */
  readOnly?: boolean;
}) {
  const { t, line, label, fill, locale } = useApplicationCopy();
  const title = row.step ? localized(row.step.title, locale) : "";
  // A locked "Change" or an unopened "Record" is not offered; only the certificate shows disabled (with its hint line).
  const buttons = row.buttons.filter(
    (b) =>
      (!b.disabled || b.id === "recordCertificate") &&
      !(readOnly && /^(record|change|send|book|move|cancel)/.test(b.id)),
  );
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white",
          state === "done" && "bg-emerald-700",
          state === "current" && "bg-primary text-primary-foreground",
          state === "later" && "bg-muted-foreground/70",
        )}
      >
        {state === "done" ? <Check className="size-3.5" /> : n}
      </span>
      <div className="min-w-0 flex-1 basis-40 space-y-1">
        <p className={cn("text-sm font-semibold leading-5", state === "later" && "text-muted-foreground")}>{title}</p>
        {row.lines.map((l, i) => {
          const d = line(l);
          const text =
            l.kind === "result" && l.state === "waiting"
              ? schoolName ? fill(t.waitingFor, { school: schoolName }) : t.waitingForSchool
              : d.text;
          const tone = cn("text-xs leading-5 wrap-anywhere", state === "current" ? "text-primary" : "text-muted-foreground");
          return (
            <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {d.href ? (
                <Link href={d.href} className={cn(tone, "underline-offset-2 hover:underline")}>{text}</Link>
              ) : (
                <p className={tone}>{text}</p>
              )}
              {d.button && (
                <ActionButton b={d.button} label={label(d.button.id)} onClick={() => {}} />
              )}
            </div>
          );
        })}
      </div>
      {buttons.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-2 max-sm:w-full max-sm:flex-col max-sm:pl-9">
          {buttons.map((b) => (
            <ActionButton key={b.id} b={b} label={label(b.id)} className="max-sm:w-full" onClick={(opener) => onButton(b.id, row, opener)} />
          ))}
        </div>
      )}
    </li>
  );
}
