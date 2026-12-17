"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ButtonId, CardRow, RowButton, RowLine } from "./application-rows";
import { yangonDateDay, yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { localized } from "@/features/task-templates/labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { StepRow, stepLineTone, type StepState } from "./StepRow";

export type { StepState };

const pill =
  "h-8 shrink-0 rounded-full border-primary/60 px-3 text-sm text-primary-hover @xl:h-auto @xl:min-h-8 @xl:whitespace-normal @xl:py-1";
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

/** The small outline pill every step card uses for its buttons. */
export function ActionButton({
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
  extraButtons = [],
  status,
  turn,
  due,
}: {
  n: number;
  row: CardRow;
  state: StepState;
  schoolName: string | null;
  onButton: (id: ButtonId, row: CardRow, opener: HTMLElement) => void;
  /** 16.2: a deactivated student: Record and Change are hidden; View and History stay. */
  readOnly?: boolean;
  /** 38.1: more buttons after the row's own (the Remind pill). */
  extraButtons?: ReactNode[];
  /** 38.1: the stage card columns (App shows, Whose turn, Due). */
  status?: ReactNode;
  turn?: ReactNode;
  due?: string | null;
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
    <StepRow
      n={n}
      state={state}
      title={title}
      status={status}
      turn={turn}
      due={due}
      lines={row.lines.map((l, i) => {
        const d = line(l);
        const text =
          l.kind === "result" && l.state === "waiting"
            ? schoolName ? fill(t.waitingFor, { school: schoolName }) : t.waitingForSchool
            : d.text;
        const tone = stepLineTone(state);
        return (
          <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {d.href ? (
              <Link href={d.href} className={cn(tone, "underline-offset-2 hover:underline")}>{text}</Link>
            ) : (
              <p className={tone}>{text}</p>
            )}
            {d.button && <ActionButton b={d.button} label={label(d.button.id)} onClick={() => {}} />}
          </div>
        );
      })}
      buttons={[
        ...buttons.map((b) => (
          <ActionButton key={b.id} b={b} label={label(b.id)} className="max-sm:w-full" onClick={(opener) => onButton(b.id, row, opener)} />
        )),
        ...extraButtons,
      ]}
    />
  );
}
