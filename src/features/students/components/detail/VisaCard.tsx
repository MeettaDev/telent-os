"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { clearPlanDrafts } from "@/features/students/lib/plan-form";
import { studentKeys } from "@/features/students/queries";
import type { JourneyStage } from "@/features/students/types/list";
import type { VisaCase } from "@/lib/server/visa-case";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { EmbassyDetailsDialog } from "./EmbassyDetailsDialog";
import { VisaResultDialog } from "./VisaResultDialog";
import { resentSinceMoreDocuments, visaRows, type VisaAction, type VisaBadge, type VisaRow } from "./visa-card-rows";

const badgeVariant = {
  locked: "secondary",
  todo: "warning",
  checking: "tint",
  fixNeeded: "destructive",
  done: "success",
  issued: "success",
  moreDocuments: "warning",
  refused: "destructive",
  waiting: "secondary",
} as const satisfies Record<VisaBadge, string>;

// Same pill as the stage tasks rows; full width on a phone.
const actionPill = "h-11 w-full rounded-full border-primary-hover px-4 text-sm text-primary-hover @xl:h-9 @xl:w-auto";

/** The Visa card's read: GET /api/students/[id]/visa, cached until a write invalidates `studentKeys.all`. */
function useVisaCase(studentId: number, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: studentKeys.visa(studentId),
    enabled,
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: false,
    retry: (count, error) => !(error instanceof Error && /: 4\d\d$/.test(error.message)) && count < 3,
    queryFn: async (): Promise<{ case: VisaCase | null }> => {
      const response = await fetch(`/api/students/${studentId}/visa`, { cache: "no-store" });
      if (response.status === 401) {
        queryClient.clear();
        clearPlanDrafts();
        window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      }
      if (!response.ok) throw new Error(`Visa request failed: ${response.status}`);
      return response.json();
    },
  });
}

type Open = { kind: "embassy" | "result"; nonce: number };

/** The student page's Visa card (feature doc 11.2): one row per visa step, with its dialogs. */
export function VisaCard({ studentId, stage }: { studentId: number; stage: JourneyStage }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const { data, isError, refetch } = useVisaCase(studentId, stage === "visa");
  const [open, setOpen] = useState<Open | null>(null);
  const trigger = useRef<HTMLElement | null>(null);

  if (stage !== "visa") return null;
  if (isError)
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <p role="alert" className="text-sm text-muted-foreground">
            {t.loadError}{" "}
            <button type="button" className="font-semibold underline" onClick={() => void refetch()}>
              {t.retry}
            </button>
          </p>
        </CardContent>
      </Card>
    );
  if (!data)
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>{t.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <SkeletonBlock className="h-24 rounded-xl" />
        </CardContent>
      </Card>
    );
  const visa = data.case;
  if (!visa) return null;

  const rows = visaRows(visa, studentId);
  const { visaNumber, visaResult } = visa.steps;

  const openDialog = (kind: Open["kind"], element: HTMLElement) => {
    trigger.current = element;
    setOpen({ kind, nonce: 0 });
  };
  const close = () => setOpen(null);
  // Someone else saved first: load the latest, then reopen the dialog on it only if the row still
  // offers that action; a failed load closes the dialog.
  const reload = async () => {
    const latest = await refetch();
    const next = latest.isError ? null : latest.data?.case;
    if (!next) {
      toast.error(t.errors.failed);
      close();
      return;
    }
    const offered = visaRows(next, studentId).some((row) =>
      open?.kind === "result"
        ? row.action?.kind === "recordResult" || row.action?.kind === "changeResult"
        : row.action?.kind === "addEmbassy" || row.action?.kind === "changeEmbassy",
    );
    if (!offered) {
      close();
      return;
    }
    setOpen((current) => (current ? { ...current, nonce: current.nonce + 1 } : current));
  };
  const returnFocus = () => trigger.current?.focus();

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>{t.title}</CardTitle>
      </CardHeader>
      <CardContent className="@container">
        <ul>
          {rows.map((row) => (
            <VisaRowItem key={row.key} row={row} onOpen={openDialog} />
          ))}
        </ul>
      </CardContent>
      {open?.kind === "embassy" && visaNumber && (
        <EmbassyDetailsDialog
          key={open.nonce}
          stepId={visaNumber.stepId}
          visa={visa}
          latest={visaNumber.appointment}
          onClose={close}
          onStale={() => void reload()}
          returnFocus={returnFocus}
        />
      )}
      {open?.kind === "result" && visaResult && (
        <VisaResultDialog
          key={open.nonce}
          stepId={visaResult.stepId}
          latest={visaResult.result}
          embassyAt={visa.embassyAt}
          handedInAt={visa.steps.embassySubmit?.handedInAt ?? null}
          resent={resentSinceMoreDocuments(visa)}
          paperOptions={visa.paperOptions}
          onClose={close}
          onStale={() => void reload()}
          returnFocus={returnFocus}
        />
      )}
    </Card>
  );
}

function VisaRowItem({ row, onOpen }: { row: VisaRow; onOpen: (kind: Open["kind"], element: HTMLElement) => void }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const hospitals: Record<string, string> = dictionary.studentWorkspace.review.hospitals;
  const tag = locale === "my" ? "my-MM" : "en-GB";
  const day = (iso: string) =>
    new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "Asia/Yangon" }).format(new Date(iso));
  const d = row.detail;
  const detail = !d
    ? null
    : d.kind === "notAdded"
      ? t.detail.notAdded
      : d.kind === "waiting"
        ? t.detail.waiting
        : d.kind === "embassy"
          ? t.detail.embassy
              .replace("{number}", d.applicationNumber)
              .replace("{date}", yangonDay(d.embassyAt, locale))
              .replace("{time}", yangonTime(d.embassyAt, locale))
              .replace("{location}", locale === "my" && d.location.mm ? d.location.mm : d.location.en)
          : d.kind === "tb"
            ? (() => {
                const hospital = d.hospitalId ? (hospitals[d.hospitalId] ?? d.hospitalId) : t.detail.tbNoHospital;
                return d.attempt === null
                  ? t.detail.tbNoAttempt.replace("{hospital}", hospital)
                  : t.detail.tb.replace("{hospital}", hospital).replace("{n}", String(d.attempt));
              })()
            : d.kind === "papers"
              ? t.detail.papers
                  .replace("{approved}", String(d.approved))
                  .replace("{total}", String(d.total))
                  .replace("{reused}", String(d.reused))
              : d.kind === "handedIn"
                ? d.at
                  ? t.detail.handedIn.replace("{date}", day(d.at))
                  : null
                : d.outcome === "issued" && d.issuedOn
                  ? t.detail.issued.replace("{date}", day(d.issuedOn + "T12:00:00+06:30"))
                  : t.detail.result
                    .replace(
                      "{outcome}",
                      t.badge[d.outcome === "issued" ? "issued" : d.outcome === "refused" ? "refused" : "moreDocuments"],
                    )
                    .replace("{date}", day(d.at));
  const title = t.rows[row.key];

  return (
    <li
      aria-label={title}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t py-3 first:border-t-0 @xl:grid-cols-[minmax(0,1fr)_9rem_auto]"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 wrap-anywhere">{title}</p>
        {detail && <p className="text-xs leading-5 text-muted-foreground wrap-anywhere">{detail}</p>}
      </div>
      <Badge variant={badgeVariant[row.badge]} className="justify-self-end text-xs @xl:justify-self-start">
        {t.badge[row.badge]}
      </Badge>
      {row.action ? (
        <ActionControl action={row.action} title={title} onOpen={onOpen} />
      ) : (
        <span aria-hidden="true" className="hidden @xl:block" />
      )}
    </li>
  );
}

function ActionControl({
  action,
  title,
  onOpen,
}: {
  action: VisaAction;
  title: string;
  onOpen: (kind: Open["kind"], element: HTMLElement) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.visa;
  const label = t.actions[action.kind];
  const accessible = t.actionLabel.replace("{action}", label).replace("{row}", title);
  // Phone: the action sits last on its own line, full width.
  const wrap = "col-span-full @xl:col-span-1";
  if ("href" in action)
    return (
      <Link
        href={action.href}
        aria-label={accessible}
        className={cn(buttonVariants({ variant: "outline" }), actionPill, wrap, "@xl:justify-self-end")}
      >
        {label}
      </Link>
    );
  const kind = action.kind === "recordResult" || action.kind === "changeResult" ? "result" : "embassy";
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={accessible}
      className={cn(actionPill, wrap, "@xl:justify-self-end")}
      onClick={(event) => onOpen(kind, event.currentTarget)}
    >
      {label}
    </Button>
  );
}
