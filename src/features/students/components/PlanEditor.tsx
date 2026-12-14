"use client";
import { useMemo, useRef, useState } from "react";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { PlanChangeRequest } from "@/features/students/components/PlanChangeRequest";
import { PlanDraftNotices } from "@/features/students/components/PlanDraftNotices";
import { PlanFields } from "@/features/students/components/PlanFields";
import { PlanPreview } from "@/features/students/components/PlanPreview";
import { PlanConfirmBar } from "@/features/students/components/PlanConfirmBar";
import { PlanSendBar } from "@/features/students/components/PlanSendBar";
import { buildPlanChoices } from "@/features/students/components/planChoices";
import { usePlanDraft } from "@/features/students/hooks/usePlanDraft";
import { usePlanSend } from "@/features/students/hooks/usePlanSend";
import {
  isPlanComplete,
  normalizePlanValues,
  samePlanValues,
  serverValues,
  type PlanValues,
} from "@/features/students/lib/plan-form";
import { whyLines, type PlanPage } from "@/features/students/types/plan";
import { useLocale } from "@/providers/locale-provider";
import { useRouteNames } from "@/features/universities/route-names";

/** One status for the page badge and the phone preview. A pending request on this version wins. */
function planDisplayStatus(data: PlanPage) {
  if (data.changePending) return "changeRequested";
  if (data.plan?.status === "confirmed") return "confirmed";
  return data.plan ? "sent" : "new";
}

/** The plan form beside the phone preview; the typed values live here and survive a reload of `data`. */
export function PlanEditor({ data }: { data: PlanPage }) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const p = t.plan;
  const { student, plan, options } = data;
  // Prepare replacement unlocks a confirmed plan; keyed by version so a new confirm locks it again.
  const [replacing, setReplacing] = useState<number | null>(null);
  const formTop = useRef<HTMLDivElement>(null);
  const confirmed = plan?.status === "confirmed";
  const unlocked = confirmed && replacing === plan.version;
  const locked = !!plan && plan.status !== "sent" && !unlocked;
  const draft = usePlanDraft(data, locked);
  const { values } = draft;
  const [error, setError] = useState<string | null>(null);
  const { routes: routeNames } = useRouteNames();
  const choices = useMemo(
    () => buildPlanChoices(data, routeNames, values.routeId),
    [data, routeNames, values.routeId],
  );

  function change(patch: Partial<PlanValues>) {
    setError(null);
    draft.update(patch);
  }
  function pickProgram(programId: string) {
    const picked = options.programs.find((item) => item.id === programId);
    change({
      programId,
      backupIds: values.backupIds.filter((id) => id !== programId),
      // The program's visa fills an empty visa only; a visa staff chose stays.
      ...(picked?.visaId && !values.visaId ? { visaId: picked.visaId } : {}),
    });
  }

  const dirty =
    !locked &&
    !samePlanValues(
      values,
      normalizePlanValues(serverValues(data), options).values,
    );
  const send = usePlanSend(data, values, unlocked, setError, (latest) =>
    draft.reset(latest),
  );

  const route = options.routes.find((item) => item.id === values.routeId);
  const program = options.programs.find((item) => item.id === values.programId);
  const visa = options.visas.find((item) => item.id === values.visaId);
  const backupsOffered = values.backupIds.every((id) =>
    options.programs.some((item) => item.id === id),
  );
  const complete = isPlanComplete(values) && backupsOffered;
  const canSend =
    complete && data.consultationDone && !locked && !!student.journeyId;
  const shownVersion = plan ? (locked ? plan.version : plan.version + 1) : 1;
  const status = planDisplayStatus(data);
  const sendProps = {
    studentId: student.id,
    canSend,
    pending: send.isPending,
    consultationDone: data.consultationDone,
    complete,
    locked,
    replacementVersion: unlocked ? shownVersion : null,
    nextVersion: shownVersion,
    answersRequest: !!data.changeRequest,
    onCancel: () => {
      setReplacing(null);
      setError(null);
      draft.reset();
    },
    error,
    onPrepare: prepareReplacement,
    onSend: () => send.mutate(),
  };
  function prepareReplacement() {
    if (confirmed && !unlocked) {
      setReplacing(plan.version);
      draft.restoreStored();
    }
    // Wait a frame so the unlocked form is rendered before it scrolls into view.
    requestAnimationFrame(() =>
      formTop.current?.scrollIntoView({ block: "start" }),
    );
  }
  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={p.title}
        description={p.description}
        back={{ href: "/students/" + student.id, label: student.name }}
        breadcrumbs={[
          { label: t.breadcrumb, href: "/students" },
          { label: student.name, href: "/students/" + student.id },
          { label: p.title },
        ]}
        actions={
          <>
            <Badge
              variant={
                status === "confirmed"
                  ? "success"
                  : status === "changeRequested"
                    ? "warning"
                    : status === "sent"
                      ? "tint"
                      : "secondary"
              }
            >
              {plan ? "v" + plan.version + " · " : ""}
              {p.status[status]}
            </Badge>
            {student.journeyId && (
              <>
                <PlanConfirmBar
                  part="actions"
                  data={data}
                  locked={locked}
                  dirty={dirty}
                />
                <PlanSendBar part="actions" {...sendProps} />
              </>
            )}
          </>
        }
      />
      <div className="grid items-start gap-5 px-4 pb-10 md:px-6 xl:grid-cols-3 xl:px-8">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          {!student.journeyId ? (
            <p
              role="status"
              className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground"
            >
              {dictionary.students.recordHintNoJourney.replace(
                "{name}",
                student.name,
              )}
            </p>
          ) : (
            <>
              <PlanChangeRequest data={data} onPrepare={prepareReplacement} />
              <div className="space-y-2 empty:hidden">
                <PlanConfirmBar
                  part="notes"
                  data={data}
                  locked={locked}
                  dirty={dirty}
                />
                <PlanSendBar part="notes" {...sendProps} />
              </div>
              <div ref={formTop} className="scroll-mt-20" />
              <PlanDraftNotices
                locked={locked}
                restored={draft.restored}
                offeredFor={draft.offered ? (plan?.version ?? null) : undefined}
                onDiscard={() => draft.reset()}
                onRestore={draft.restoreOffered}
                onDismiss={draft.discardOffered}
              />
              <PlanFields
                values={values}
                choices={choices}
                gone={draft.gone}
                locked={locked}
                onChange={change}
                onPickProgram={pickProgram}
              />
            </>
          )}
        </div>
        {/* From xl the student's view stays beside the form while staff scroll, under the sticky header. */}
        <div className="min-w-0 self-start xl:sticky xl:top-40 xl:max-h-[calc(100dvh-11rem)] xl:overflow-y-auto">
          <PlanPreview
            status={
              status === "new" || status === "sent" ? "toConfirm" : status
            }
            university={program?.universityName ?? ""}
            program={program?.label ?? ""}
            visaCode={visa?.code ?? ""}
            routeLabel={route ? (routeNames[route.id] ?? route.code) : ""}
            schedule={values.schedule.trim()}
            topik={values.topik.trim()}
            reasons={whyLines(values.why)}
            backups={values.backupIds
              .map((id) => {
                const found = choices.allPrograms.find(
                  (item) => item.id === id,
                );
                return found?.label ?? "";
              })
              .filter(Boolean)}
            switchIf={values.switchIf.trim()}
            note={values.note.trim()}
            version={shownVersion}
            counselorName={data.counselorName ?? undefined}
          />
        </div>
      </div>
    </main>
  );
}
