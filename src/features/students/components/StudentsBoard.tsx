"use client";
import { useState, useSyncExternalStore } from "react";
import { ChevronDown } from "lucide-react";
import { StudentCard } from "@/features/students/components/StudentCard";
import {
  journeyStages,
  type RouteGroup,
  type StudentsBoard as BoardData,
} from "@/features/students/types/list";
import { StageGlyph, useStageName } from "@/features/students/hooks/useStageName";
import { useLocale } from "@/providers/locale-provider";
import { cn } from "@/lib/utils";

const PREVIEW = 3;

/** True from the tablet breakpoint (md) up: columns are always open there. */
function useWide() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia("(min-width: 768px)");
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia("(min-width: 768px)").matches,
    () => true,
  );
}

function Pulse({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded bg-muted motion-safe:animate-pulse", className)}
    />
  );
}

function Tile({
  label,
  value,
  pressed,
  accent,
  onClick,
}: {
  label: string;
  value: number | undefined;
  pressed: boolean;
  accent?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex min-h-24 max-sm:last:col-span-2 flex-col items-center justify-center gap-1 rounded-2xl border bg-card px-3 py-3 text-center shadow-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ring-inset",
        pressed && "border-primary ring-2 ring-primary",
      )}
    >
      <span className="text-sm text-muted-foreground wrap-anywhere">
        {label}
      </span>
      {value === undefined ? (
        <Pulse className="h-8 w-10" />
      ) : (
        <span
          className={cn(
            "text-3xl font-bold tabular-nums",
            accent && value > 0 && "text-warning",
          )}
        >
          {value}
        </span>
      )}
    </button>
  );
}

export function StudentsBoard({
  data,
  error,
  activeRoute,
  confirmActive,
  deadlineActive,
  onSelectRoute,
  onToggleConfirm,
  onToggleDeadline,
}: {
  /** undefined while loading: shows the skeleton. */
  data: BoardData | undefined;
  /** The page shows its own error block when a load fails with no data. */
  error?: boolean;
  activeRoute: Exclude<RouteGroup, "other"> | undefined;
  confirmActive: boolean;
  deadlineActive: boolean;
  onSelectRoute: (route: Exclude<RouteGroup, "other">) => void;
  onToggleConfirm: () => void;
  onToggleDeadline: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.boardView;
  const wide = useWide();
  const stageName = useStageName(data?.stages, t.stages);
  const [expanded, setExpanded] = useState<
    Partial<Record<string, boolean>>
  >({});
  const [opened, setOpened] = useState<Partial<Record<string, boolean>>>(
    {},
  );
  if (error && !data) return null;

  const byStage = (stage: string) =>
    data?.rows.filter((row) => row.stage === stage) ?? [];
  // 35.5: the columns are the response's stages (the six plus every staff stage); the six while loading.
  const columns = data?.stages.map((item) => item.key) ?? journeyStages;
  const firstFilled = columns.find((stage) => byStage(stage).length > 0);
  const counts = data?.counts;
  const routes = [
    ["e7m", counts?.route.e7m],
    ["root", counts?.route.root],
    ["caregiver", counts?.route.caregiver],
  ] as const;

  return (
    <div className="space-y-5">
      <div
        role="group"
        aria-label={t.tilesLabel}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"
      >
        {routes.map(([route, value]) => (
          <Tile
            key={route}
            label={t.tiles[route]}
            value={value}
            pressed={activeRoute === route}
            onClick={() => onSelectRoute(route)}
          />
        ))}
        <Tile
          label={t.tiles.plansToConfirm}
          value={counts?.plansToConfirm}
          pressed={confirmActive}
          accent
          onClick={onToggleConfirm}
        />
        <Tile
          label={t.tiles.deadlineThisWeek}
          value={counts?.deadlineThisWeek}
          pressed={deadlineActive}
          accent
          onClick={onToggleDeadline}
        />
      </div>

      {data && data.rows.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {t.empty}
        </p>
      ) : (
        <div className="xl:-mx-1 xl:overflow-x-auto xl:px-1">
        <div
          aria-label={t.columnsLabel}
          aria-busy={!data}
          role="group"
          className="grid gap-x-3 gap-y-3 md:grid-cols-3 md:gap-y-6 xl:[grid-template-columns:repeat(var(--stage-count),minmax(8.5rem,1fr))]"
          style={{ "--stage-count": columns.length } as React.CSSProperties}
        >
          {columns.map((stage) => {
            const rows = byStage(stage);
            const open =
              wide ||
              (opened[stage] ??
                stage === (data ? firstFilled : columns[0]));
            const showAll = expanded[stage] === true;
            const shown = showAll ? rows : rows.slice(0, PREVIEW);
            const hidden = rows.length - shown.length;
            const title =
              stageName(stage) + " · " + (counts ? (counts.stage[stage] ?? 0) : "…");
            const heading = (
              <span>
                <StageGlyph stages={data?.stages} stage={stage} className="me-1.5 inline size-4 align-[-3px]" />
                {title}
              </span>
            );
            const panelId = "board-" + stage;
            return (
              <section key={stage} className="min-w-0">
                {wide ? (
                  <h2 className="mb-3 flex min-h-12 items-end text-base font-semibold">
                    {heading}
                  </h2>
                ) : (
                  <h2 className="rounded-2xl border bg-card text-base font-semibold">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={panelId}
                      disabled={!data}
                      onClick={() =>
                        setOpened((prev) => ({ ...prev, [stage]: !open }))
                      }
                      className="flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl px-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {heading}
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-4 transition-transform",
                          open && "rotate-180",
                        )}
                      />
                    </button>
                  </h2>
                )}
                <div
                  id={panelId}
                  hidden={!open}
                  className="mt-3 space-y-3 md:mt-0"
                >
                  {!data ? (
                    <>
                      <Pulse className="h-24 rounded-2xl" />
                      <Pulse className="h-24 rounded-2xl" />
                    </>
                  ) : rows.length === 0 ? (
                    <p className="px-1 text-sm text-muted-foreground">
                      {t.noStudents}
                    </p>
                  ) : (
                    <>
                      {shown.map((student) => (
                        <StudentCard key={student.id} student={student} />
                      ))}
                      {(hidden > 0 || showAll) && rows.length > PREVIEW && (
                        <button
                          type="button"
                          aria-expanded={showAll}
                          onClick={() =>
                            setExpanded((prev) => ({
                              ...prev,
                              [stage]: !showAll,
                            }))
                          }
                          className="min-h-9 rounded-sm px-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {showAll
                            ? t.showFewer
                            : t.more.replace("{n}", String(hidden))}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
        </div>
      )}

      {data && data.withoutJourney > 0 && (
        <p className="text-sm text-muted-foreground">
          {t.withoutJourney.replace("{n}", String(data.withoutJourney))}
        </p>
      )}
      {data?.truncated && (
        <p className="text-sm text-muted-foreground">{t.truncated}</p>
      )}
    </div>
  );
}
