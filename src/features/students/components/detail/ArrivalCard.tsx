"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys, useStudent } from "@/features/students/queries";
import { ConfirmForStudentDialog, type ConfirmTarget } from "@/features/students/components/long-term/ConfirmForStudentDialog";
import { UploadDialog } from "@/features/students/components/long-term/UploadDialog";
import type { SendBlock } from "@/lib/server/staff-upload-steps";
import type { ArrivalCase } from "@/lib/server/arrival-case";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { arrivalRows, type ConfirmRow, type SendRow } from "./arrival-card-rows";
import { FlightDetailsEditor } from "./FlightDetailsEditor";
import { showsAction } from "./shows-action";

/** One arrival row as the card draws it (12.1): the Visa card's layout. */
export type ArrivalRowView = {
  key: string;
  /** Row title, already localized. */
  title: string;
  /** Secondary line, already localized; null hides it. */
  detail: string | null;
  badge: { label: string; variant: "secondary" | "warning" | "tint" | "destructive" | "success" };
  /** Pill on the right: a link (View) or a button (Add / Change). */
  action: { label: string; ariaLabel: string; href?: string; onClick?: (element: HTMLElement) => void } | null;
};

const sendStepKey = { ticket: "book-flight", dorm: "school-check-in", arc: "alien-registration" } as const;

// Same pill as the Visa card; full width on a phone.
const actionPill = "h-11 w-full rounded-full border-primary-hover px-4 text-sm text-primary-hover @xl:h-9 @xl:w-auto";

export function ArrivalCardView({
  title,
  rows,
  readOnly = false,
}: {
  title: string;
  rows: ArrivalRowView[];
  readOnly?: boolean;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="@container">
        <ul>
          {rows.map((row) => (
            <ArrivalRow key={row.key} row={row} readOnly={readOnly} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function ArrivalRow({ row, readOnly }: { row: ArrivalRowView; readOnly: boolean }) {
  // 16.2: a deactivated student keeps the View link; the Add and Change button goes.
  const action = showsAction(readOnly, row.action) ? row.action : null;
  const wrap = "col-span-full @xl:col-span-1 @xl:justify-self-end";
  return (
    <li
      aria-label={row.title}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t py-3 first:border-t-0 @xl:grid-cols-[minmax(0,1fr)_9rem_auto]"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 wrap-anywhere">{row.title}</p>
        {row.detail && <p className="text-xs leading-5 text-muted-foreground wrap-anywhere">{row.detail}</p>}
      </div>
      <Badge variant={row.badge.variant} className="justify-self-end text-xs @xl:justify-self-start">
        {row.badge.label}
      </Badge>
      {action?.href ? (
        <Link
          href={action.href}
          aria-label={action.ariaLabel}
          className={cn(buttonVariants({ variant: "outline" }), actionPill, wrap)}
        >
          {action.label}
        </Link>
      ) : action ? (
        <Button
          type="button"
          variant="outline"
          aria-label={action.ariaLabel}
          className={cn(actionPill, wrap)}
          onClick={(event) => action.onClick?.(event.currentTarget)}
        >
          {action.label}
        </Button>
      ) : (
        <span aria-hidden="true" className="hidden @xl:block" />
      )}
    </li>
  );
}

/** The Arrival card's read: GET /api/students/[id]/arrival, refetched after every save. */
function useArrivalCase(studentId: number, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.arrival(studentId),
    enabled,
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: false,
    retry: (count, error) => !(error instanceof Error && /: 4\d\d$/.test(error.message)) && count < 3,
    queryFn: async (): Promise<{ case: ArrivalCase | null }> => {
      const response = await fetch(`/api/students/${studentId}/arrival`, { cache: "no-store" });
      if (response.status === 401) {
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      }
      if (!response.ok) throw new Error(`Arrival request failed: ${response.status}`);
      return response.json();
    },
  });
}

/** The student page's Arrival card (feature doc 12.1): hidden until the visa is Issued, then one row per step. */
export function ArrivalCard({
  studentId,
  stage,
  readOnly = false,
}: {
  studentId: number;
  stage: string;
  /** 16.2: a deactivated student: no Add or Change button. */
  readOnly?: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.arrival;
  // The arrival task opens at Issued, so the stage is arrival or later; the server hides it otherwise.
  const { data, isError, refetch } = useArrivalCase(studentId, stage === "arrival" || stage === "study");
  const [open, setOpen] = useState<number | null>(null);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const studentName = useStudent(stage === "arrival" || stage === "study" ? studentId : null).data?.name ?? "";
  // 36.2: the row's send block at click; the dialog keeps it.
  const [sending, setSending] = useState<{ row: SendRow; send: SendBlock } | null>(null);

  // 36.4: the confirm's step id and version at click; the dialog keeps them.
  const [confirming, setConfirming] = useState<ConfirmTarget | null>(null);

  if (stage !== "arrival" && stage !== "study") return null;
  if (isError || !data) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          {isError ? (
            <p role="alert" className="text-sm text-muted-foreground">
              {t.loadError}{" "}
              <button type="button" className="font-semibold underline" onClick={() => void refetch()}>
                {t.retry}
              </button>
            </p>
          ) : (
            <SkeletonBlock className="h-24 rounded-xl" />
          )}
        </CardContent>
      </Card>
    );
  }
  const arrival = data.case;
  if (!arrival) return null;

  const close = () => setOpen(null);
  // Someone else saved first: load the latest and reopen the dialog on it; a failed load closes it.
  const reload = async () => {
    const latest = await refetch();
    if (latest.isError || !latest.data?.case?.steps.bookFlight) {
      toast.error(t.errors.failed);
      close();
      return;
    }
    setOpen((current) => (current === null ? current : current + 1));
  };
  const rows = arrivalRows({
    c: arrival,
    studentId,
    t,
    locale,
    openFlight: (element) => {
      setTrigger(element);
      setOpen(0);
    },
    sendLabel: dictionary.sendForStudent.button,
    openSend: (row, element) => {
      setTrigger(element);
      const step = { ticket: arrival.steps.bookFlight, dorm: arrival.steps.schoolCheckIn, arc: arrival.steps.alienRegistration }[row];
      if (step?.send) setSending({ row, send: step.send });
    },
    confirmLabel: dictionary.confirmForStudent.confirm,
    openConfirm: (row: ConfirmRow, element) => {
      setTrigger(element);
      const step = row === "beforeFlight" ? arrival.steps.beforeFlight : arrival.steps.confirmArrival;
      if (step) setConfirming({ kind: row, stepId: step.stepId, expectedLatestId: step.latestRecordId });
    },
  });
  const { bookFlight } = arrival.steps;
  const itinerary = arrival.itinerary;

  return (
    <>
      <ArrivalCardView title={t.title} rows={rows} readOnly={readOnly} />
      {sending && (
        <UploadDialog
          kind="send"
          studentId={studentId}
          studentName={studentName}
          stepKey={sendStepKey[sending.row]}
          document={sending.row}
          send={sending.send}
          onClose={() => setSending(null)}
        />
      )}
      {confirming && (
        <ConfirmForStudentDialog
          studentId={studentId}
          studentName={studentName}
          target={confirming}
          onClose={() => setConfirming(null)}
        />
      )}
      {open !== null && bookFlight && (
        <FlightDetailsEditor
          key={open}
          studentId={studentId}
          stepId={bookFlight.stepId}
          latest={itinerary && { id: itinerary.id, details: itinerary.details, staffNote: itinerary.staffNote }}
          onClose={close}
          onStale={() => void reload()}
          returnFocus={() => trigger?.focus()}
        />
      )}
    </>
  );
}
