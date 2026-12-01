"use client";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";

export type PlanPreviewProps = {
  university: string;
  program: string;
  visaCode: string;
  routeLabel: string;
  schedule: string;
  topik: string;
  reasons: string[];
  backups: string[];
  switchIf: string;
  note: string;
  /** The plan's state, for the badge. */
  status: "toConfirm" | "confirmed" | "changeRequested";
  version?: number;
  counselorName?: string;
};

function Hint({ children }: { children: string }) {
  return (
    <span className="font-normal text-muted-foreground/70">{children}</span>
  );
}

/** The student's plan as the app shows it. Buttons are shown but inactive. */
export function PlanPreview({
  university,
  program,
  visaCode,
  routeLabel,
  schedule,
  topik,
  reasons,
  backups,
  switchIf,
  note,
  status,
  version,
  counselorName,
}: PlanPreviewProps) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const programLine = [program, visaCode].filter(Boolean).join(" · ");
  const timing = [schedule, topik && "TOPIK " + topik].filter(Boolean);
  const meta = [
    version ? t.plan.preview.version.replace("{n}", String(version)) : "",
    counselorName
      ? t.plan.preview.counselor.replace("{name}", counselorName)
      : "",
  ].filter(Boolean);
  return (
    <aside className="min-w-0" aria-label={t.plan.preview.title}>
      <h2 className="mb-3 text-xs font-bold uppercase text-primary-hover">
        {t.plan.preview.title}
      </h2>
      <div className="rounded-4xl border-6 border-foreground bg-card p-4 sm:p-6">
        <p className="mb-3 flex items-center gap-1 text-sm font-semibold text-primary-hover">
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t.plan.preview.back}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold leading-6">
            {t.plan.preview.heading}
          </h3>
          <Badge
            variant={
              status === "confirmed"
                ? "success"
                : status === "changeRequested"
                  ? "warning"
                  : "tint"
            }
          >
            {t.plan.preview[status]}
          </Badge>
        </div>
        {meta.length > 0 && (
          <p className="mt-1 text-xs leading-4.5 text-muted-foreground">
            {meta.join(" · ")}
          </p>
        )}
        <div className="mt-3 rounded-xl bg-primary-tint/70 p-3">
          {routeLabel && (
            <p className="mb-1 text-xs font-semibold leading-4.5 text-primary-hover">
              {routeLabel}
            </p>
          )}
          <h4 className="break-words text-sm font-semibold leading-5">
            {university || <Hint>{t.plan.preview.universityHint}</Hint>}
          </h4>
          <p className="mt-2 break-words text-xs leading-4.5 text-muted-foreground">
            {programLine || <Hint>{t.plan.preview.programHint}</Hint>}
          </p>
          <p className="mt-1 break-words text-xs font-semibold leading-4.5 text-primary-hover">
            {timing.length ? (
              timing.join(" · ")
            ) : (
              <Hint>
                {t.plan.preview.scheduleHint + " · " + t.plan.preview.topikHint}
              </Hint>
            )}
          </p>
        </div>
        <h4 className="mt-4 text-xs font-bold uppercase text-primary-hover">
          {t.plan.preview.why}
        </h4>
        {reasons.length ? (
          <ul className="mt-2 list-disc space-y-1 pl-4 text-sm leading-5 text-foreground/80">
            {reasons.map((line, index) => (
              <li key={index} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm leading-5 text-muted-foreground/70">
            {t.plan.preview.reasonsHint}
          </p>
        )}
        {(backups.length > 0 || switchIf) && (
          <div className="mt-3 space-y-1 text-sm leading-5 text-muted-foreground">
            {backups.length > 0 && (
              <p className="font-semibold text-foreground/80">
                {t.plan.preview.backups}
              </p>
            )}
            {backups.map((name, index) => (
              <p key={index} className="break-words">
                {index + 1}. {name}
              </p>
            ))}
            {switchIf && (
              <p className="break-words">
                {t.plan.preview.switchIf}: {switchIf}
              </p>
            )}
          </div>
        )}
        {note && (
          <p className="mt-3 whitespace-pre-line break-words text-sm leading-5">
            {note}
          </p>
        )}
        <Button
          type="button"
          disabled
          aria-disabled="true"
          className="mt-4 h-auto min-h-9 w-full whitespace-normal px-3 py-2 text-sm leading-5"
        >
          {t.plan.preview.confirm}
        </Button>
        <Button
          type="button"
          disabled
          aria-disabled="true"
          variant="app-text"
          className="mt-2 h-auto p-0 text-sm text-primary-hover"
        >
          {t.plan.preview.request}
        </Button>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {t.plan.preview.buttons}
        </p>
      </div>
    </aside>
  );
}
