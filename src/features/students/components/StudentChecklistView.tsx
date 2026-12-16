"use client";
import Link from "next/link";
import { notFound, usePathname, useSearchParams } from "next/navigation";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { formatTimestamp } from "@/features/universities/format";
import { ChecklistTaskList } from "@/features/students/components/checklist/ChecklistTaskList";
import {
  isNotFoundError,
  useStudent,
  useStudentChecklist,
} from "@/features/students/queries";
import { useTemplateLabels } from "@/features/task-templates/labels";
import { StageGlyph } from "@/features/students/hooks/useStageName";
import { visibleStages } from "@/shared/checklist/status";

/** The student's checklist page: header, stage nav and Active / Previous switch around the read-only task tree. */
export function StudentChecklistView({ studentId }: { studentId: string }) {
  const { dictionary } = useLocale();
  const l = useTemplateLabels();
  const t = dictionary.checklist;
  const pathname = usePathname();
  const params = useSearchParams();
  const id = /^[1-9]\d{0,9}$/.test(studentId) ? Number(studentId) : null;
  // Anything but ?view=previous is the active checklist.
  const view = params.get("view") === "previous" ? "previous" : "active";
  const stageParam = params.get("stage");
  const { data, error, isError, refetch } = useStudentChecklist(id, view);
  const student = useStudent(id).data;
  const stageInfos = data?.checklist?.stages ?? [];
  const stageName = (key: string) => {
    const title = stageInfos.find((item) => item.key === key)?.title;
    return l.stageTitle({ stage: key, custom: title ? { title } : null });
  };
  if (id === null || (isError && isNotFoundError(error))) notFound();

  // The view switch passes no stage, so the new checklist opens on its first stage with tasks.
  const hrefFor = (next: { view: string; stage?: string }) => {
    const query = new URLSearchParams();
    if (next.view === "previous") query.set("view", "previous");
    if (next.stage) query.set("stage", next.stage);
    const qs = query.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  const header = (children?: React.ReactNode) => (
    <WorkspacePageHeader
      title={t.title}
      description={t.description}
      back={
        student
          ? { href: "/students/" + student.id, label: student.name }
          : { href: "/students", label: dictionary.studentWorkspace.breadcrumb }
      }
      breadcrumbs={[
        { label: dictionary.studentWorkspace.breadcrumb, href: "/students" },
        ...(student
          ? [{ label: student.name, href: "/students/" + student.id }]
          : []),
        { label: t.title },
      ]}
    >
      {children}
    </WorkspacePageHeader>
  );

  if (isError)
    return (
      <main id="main-content">
        {header()}
        <div role="alert" className="px-4 py-12 text-center">
          <p className="text-sm text-muted-foreground">{t.loadError}</p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => void refetch()}
          >
            {t.retry}
          </Button>
        </div>
      </main>
    );
  if (!data)
    return (
      <main id="main-content" aria-busy="true">
        <LoadingStatus />
        {header()}
        <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[14rem_minmax(0,1fr)] xl:px-8">
          <SkeletonBlock className="h-10 lg:h-64" />
          <SkeletonBlock className="h-64 rounded-2xl" />
        </div>
      </main>
    );

  const checklist = data.checklist;
  const shown = checklist?.view ?? view;
  const viewSwitch = data.hasPrevious && (
    <div
      role="group"
      aria-label={t.views.label}
      className="inline-flex gap-1 rounded-lg bg-muted p-1 text-sm font-medium"
    >
      {(["active", "previous"] as const).map((v) => (
        <Link
          key={v}
          href={hrefFor({ view: v })}
          scroll={false}
          aria-current={shown === v || undefined}
          className={cn(
            "rounded-md px-3 py-1 focus-visible:outline-2 focus-visible:outline-ring",
            shown === v
              ? "bg-background shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.views[v]}
        </Link>
      ))}
    </div>
  );
  if (!checklist) {
    const empty = data.hasJourney ? t.notConfirmed : t.noJourney;
    return (
      <main id="main-content">
        {header(viewSwitch)}
        <div className="mx-4 rounded-xl border border-dashed px-4 py-8 text-center md:mx-6 xl:mx-8">
          <p className="font-medium">{empty.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{empty.body}</p>
        </div>
      </main>
    );
  }

  // A stage with no tasks is not listed. An absent, unknown or hidden ?stage= opens the first stage that has tasks.
  const navStages = visibleStages(
    checklist.tasks,
    checklist.stages.map((item) => item.key),
  );
  const stage: string =
    navStages.find((s) => s === stageParam) ??
    navStages.find((s) => checklist.tasks.some((task) => task.stage === s)) ??
    navStages[0];
  const tasks = checklist.tasks.filter((task) => task.stage === stage);
  const meta = [
    t.header.planVersion.replace("{version}", String(checklist.planVersion)),
    t.header.templateRevision.replace(
      "{revision}",
      String(checklist.templateRevision),
    ),
    t.header.confirmed.replace("{date}", formatTimestamp(checklist.assignedAt)),
    [checklist.school, checklist.program].filter(Boolean).join(" · "),
  ].filter(Boolean);
  return (
    <main id="main-content">
      {header(
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{meta.join(" · ")}</p>
          {viewSwitch}
        </div>,
      )}
      <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[14rem_minmax(0,1fr)] xl:px-8">
        <nav aria-label={t.stages.label} className="min-w-0 content-start">
          <ul className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5 lg:overflow-visible">
            {navStages.map((s, i) => (
              <li key={s}>
                <Link
                  href={hrefFor({ view: checklist.view, stage: s })}
                  scroll={false}
                  aria-current={s === stage || undefined}
                  className={cn(
                    "flex min-h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2 text-sm font-medium transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring",
                    s === stage &&
                      "bg-primary-tint text-primary-hover hover:bg-primary-tint",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums text-muted-foreground",
                      s === stage &&
                        "border-transparent bg-primary text-primary-foreground",
                    )}
                  >
                    {i + 1}
                  </span>
                  <span className="flex flex-1 items-center gap-1.5">
                    <StageGlyph stages={stageInfos} stage={s} className="size-3.5 shrink-0" />
                    {stageName(s)}
                  </span>
                  <span className="min-w-5 rounded-full bg-muted px-1.5 text-center text-xs tabular-nums text-muted-foreground">
                    {checklist.tasks.filter((task) => task.stage === s).length}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-4">
          {checklist.readOnly && (
            <div
              role="note"
              className="flex items-center gap-2 rounded-xl bg-muted/60 px-4 py-3 text-sm font-medium"
            >
              <Badge variant="secondary">{t.views.previous}</Badge>
              {t.views.previousNote}
            </div>
          )}
          {tasks.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {t.nothingHere}
            </p>
          ) : (
            <ChecklistTaskList
              tasks={tasks}
              focusTaskId={params.get("task")}
              studentId={id}
              readOnly={checklist.readOnly}
            />
          )}
        </div>
      </div>
    </main>
  );
}
