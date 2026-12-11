"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { AddStudentDialog } from "@/features/students/components/AddStudentDialog";
import { StudentReloadButton } from "@/features/students/components/StudentReloadButton";
import { StudentsBoard } from "@/features/students/components/StudentsBoard";
import { StudentsTable } from "@/features/students/components/StudentsTable";
import { StudentsToolbar } from "@/features/students/components/StudentsToolbar";
import { useStudentsUrlState } from "@/features/students/hooks/useStudentsUrlState";
import {
  studentKeys,
  useStudentsBoard,
  useStudentsList,
} from "@/features/students/queries";
import type { StudentCounts } from "@/features/students/types/list";
import { useLocale } from "@/providers/locale-provider";
import { cn } from "@/lib/utils";

type Url = ReturnType<typeof useStudentsUrlState>;

/** What the visible view tells the shared header: counts, the search spinner and the reload control. */
type Report = {
  counts: StudentCounts | undefined;
  loading: boolean;
  fetching: boolean;
  reload: () => Promise<unknown>;
};
const NO_REPORT: Report = { counts: undefined, loading: false, fetching: false, reload: async () => {} };

const filterOf = (list: Url) => ({
  q: list.q,
  turn: list.turn === "all" ? undefined : list.turn,
  attention: list.attention,
  changes: list.changes,
  plans: list.plans,
  review: list.review,
  deactivated: list.deactivated,
  owner: list.owner,
  route: list.route,
  confirm: list.confirm,
  deadline: list.deadline,
});

/** The search spinner shows only while results for a new search load, not on page or filter changes. */
function useSearchLoading(q: string, hasData: boolean) {
  const [shownQ, setShownQ] = useState(q);
  if (hasData && shownQ !== q) setShownQ(q);
  return !hasData && q !== shownQ;
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  const { dictionary } = useLocale();
  return (
    <div role="alert" className="py-12 text-center">
      <p className="text-sm text-muted-foreground">{dictionary.students.listError}</p>
      <Button type="button" variant="outline" className="mt-3" onClick={onRetry}>
        {dictionary.students.listRetry}
      </Button>
    </div>
  );
}

function ListData({ list, report }: { list: Url; report: (r: Report) => void }) {
  const { dictionary } = useLocale();
  const queryClient = useQueryClient();
  const filter = filterOf(list);
  const { data, isError, isFetching, refetch } = useStudentsList({
    page: list.page,
    pageSize: list.pageSize,
    ...filter,
  });
  const loading = useSearchLoading(list.q, !!data);
  const counts = data?.counts;
  useEffect(
    () => report({ counts, loading, fetching: isFetching, reload: () => refetch({ throwOnError: true }) }),
    [report, counts, loading, isFetching, refetch],
  );
  // Mine or Unassigned alone gets its own empty text; any other filter or search keeps the generic one.
  const aloneOwner =
    !list.q && list.turn === "all" && !list.attention && !list.changes && !list.plans && !list.review && !list.deactivated && !list.route && !list.confirm && !list.deadline
      ? list.owner
      : undefined;
  const emptyText =
    aloneOwner === "me"
      ? dictionary.students.owner.emptyMine
      : aloneOwner === "none"
        ? dictionary.students.owner.emptyUnassigned
        : undefined;
  // Last known total keeps the pagination row usable while a new page loads.
  const [lastTotal, setLastTotal] = useState(0);
  if (data && data.total !== lastTotal) setLastTotal(data.total);

  // A page past the end comes back as the last page: follow it in the URL.
  const { update } = list;
  useEffect(() => {
    if (!data || data.page === list.page) return;
    // Cache it under the real page so the skeleton doesn't flash after the URL changes.
    queryClient.setQueryData(
      studentKeys.list({ page: data.page, pageSize: list.pageSize, ...filterOf(list) }),
      data,
    );
    update({ page: data.page });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list is rebuilt each render; its fields below are the real inputs
  }, [data, list.page, list.pageSize, list.q, list.attention, list.changes, list.plans, list.review, list.deactivated, list.owner, list.turn, list.route, list.confirm, list.deadline, queryClient, update]);

  return (
    <>
      <p aria-live="polite" className="sr-only">
        {data &&
          (data.total === 1
            ? dictionary.students.listCountOne
            : dictionary.students.listCount
          ).replace("{count}", String(data.total))}
      </p>
      {isError && !data ? (
        <LoadError onRetry={() => void refetch()} />
      ) : (
        // rows is undefined until the page arrives: the table draws its skeleton.
        <StudentsTable
          rows={data?.rows}
          total={data?.total ?? lastTotal}
          page={list.page}
          pageSize={list.pageSize}
          onPageChange={(page) => list.update({ page })}
          onPageSizeChange={(pageSize) => list.update({ pageSize })}
          emptyText={emptyText}
        />
      )}
    </>
  );
}

function BoardData({ list, report }: { list: Url; report: (r: Report) => void }) {
  const { dictionary } = useLocale();
  const { data, isError, isFetching, refetch } = useStudentsBoard(filterOf(list));
  const loading = useSearchLoading(list.q, !!data);
  const counts = data?.counts;
  useEffect(
    () => report({ counts, loading, fetching: isFetching, reload: () => refetch({ throwOnError: true }) }),
    [report, counts, loading, isFetching, refetch],
  );
  const { update, route, confirm, deadline } = list;
  return (
    <>
      <p aria-live="polite" className="sr-only">
        {data &&
          (data.total === 1
            ? dictionary.students.listCountOne
            : dictionary.students.listCount
          ).replace("{count}", String(data.total))}
      </p>
      {isError && !data ? (
        <LoadError onRetry={() => void refetch()} />
      ) : (
        <StudentsBoard
          data={data}
          activeRoute={route === "other" ? undefined : route}
          confirmActive={confirm}
          deadlineActive={deadline}
          onSelectRoute={(next) => update({ route: route === next ? undefined : next })}
          onToggleConfirm={() => update({ confirm: !confirm })}
          onToggleDeadline={() => update({ deadline: !deadline })}
        />
      )}
    </>
  );
}

export function StudentJourneys() {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const list = useStudentsUrlState();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  // The visible view reports its counts and state; the last known counts stay on screen while a new query loads.
  const [header, setHeader] = useState<Report>(NO_REPORT);
  const report = useCallback(
    (next: Report) => setHeader((prev) => ({ ...next, counts: next.counts ?? prev.counts })),
    [],
  );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={t.title}
        description={t.description}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div
              role="group"
              aria-label={t.view.label}
              className="flex rounded-full border bg-card p-0.5"
            >
              {(["board", "list"] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  aria-pressed={list.view === view}
                  // Each view has its own chip group: drop the hidden group's filter so nothing filters out of sight.
                  onClick={() =>
                    list.update(
                      view === "list"
                        ? { view, ...(list.route || list.confirm || list.deadline ? { route: undefined, confirm: false, deadline: false } : {}) }
                        : { view, ...(list.turn !== "all" || list.attention ? { turn: "all", attention: false } : {}) },
                    )
                  }
                  className={cn(
                    "h-8 rounded-full px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    list.view === view
                      ? "bg-foreground text-background"
                      : "text-foreground/70 hover:text-foreground",
                  )}
                >
                  {t.view[view]}
                </button>
              ))}
            </div>
            <StudentReloadButton
              fetching={header.fetching}
              onReload={header.reload}
              errorMessage={dictionary.students.listError}
            />
            <Button
              ref={addButton}
              type="button"
              className="flex-1 sm:flex-none"
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" />
              {t.addStudent}
            </Button>
          </div>
        }
        toolbar={
          <StudentsToolbar
            q={list.q}
            onSearch={(q) => list.update({ q })}
            loading={header.loading}
            state={list}
            onChange={list.update}
            counts={header.counts}
            view={list.view}
          />
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        {list.view === "list" ? (
          <ListData list={list} report={report} />
        ) : (
          <BoardData list={list} report={report} />
        )}
      </div>
      {adding && (
        <AddStudentDialog
          onClose={() => setAdding(false)}
          returnFocus={() => addButton.current?.focus()}
        />
      )}
    </main>
  );
}
