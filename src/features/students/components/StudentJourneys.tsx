"use client";
import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { AddStudentDialog } from "@/features/students/components/AddStudentDialog";
import { StudentReloadButton } from "@/features/students/components/StudentReloadButton";
import { StudentsTable } from "@/features/students/components/StudentsTable";
import { StudentsToolbar } from "@/features/students/components/StudentsToolbar";
import { useStudentsUrlState } from "@/features/students/hooks/useStudentsUrlState";
import { studentKeys, useStudentsList } from "@/features/students/queries";
import { useLocale } from "@/providers/locale-provider";

export function StudentJourneys() {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace;
  const list = useStudentsUrlState();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const turn = list.turn === "all" ? undefined : list.turn;
  const { data, isError, isFetching, refetch } = useStudentsList({
    page: list.page,
    pageSize: list.pageSize,
    q: list.q,
    turn,
    attention: list.attention,
    changes: list.changes,
    plans: list.plans,
    review: list.review,
    deactivated: list.deactivated,
    owner: list.owner,
  });
  // Mine or Unassigned alone gets its own empty text; any other filter or search keeps the generic one.
  const aloneOwner =
    !list.q && list.turn === "all" && !list.attention && !list.changes && !list.plans && !list.review && !list.deactivated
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

  // The search spinner shows only while results for a new search load, not on page or filter changes.
  const [shownQ, setShownQ] = useState(list.q);
  if (data && shownQ !== list.q) setShownQ(list.q);

  // A page past the end comes back as the last page: follow it in the URL.
  const { update } = list;
  useEffect(() => {
    if (!data || data.page === list.page) return;
    // Cache it under the real page so the skeleton doesn't flash after the URL changes.
    queryClient.setQueryData(
      studentKeys.list({
        page: data.page,
        pageSize: list.pageSize,
        q: list.q,
        turn,
        attention: list.attention,
        changes: list.changes,
        plans: list.plans,
        review: list.review,
        deactivated: list.deactivated,
        owner: list.owner,
      }),
      data,
    );
    update({ page: data.page });
  }, [data, list.page, list.pageSize, list.q, list.attention, list.changes, list.plans, list.review, list.deactivated, list.owner, turn, queryClient, update]);

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={t.title}
        description={t.description}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <StudentReloadButton
              fetching={isFetching}
              onReload={() => refetch({ throwOnError: true })}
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
            loading={!data && list.q !== shownQ}
            turn={list.turn}
            onTurnChange={(turn) => list.update({ turn })}
            attention={list.attention}
            onClearAttention={() => list.update({ attention: false })}
            changes={list.changes}
            onClearChanges={() => list.update({ changes: false })}
            plans={list.plans}
            onClearPlans={() => list.update({ plans: false })}
            review={list.review}
            onClearReview={() => list.update({ review: false })}
            deactivated={list.deactivated}
            onSetDeactivated={(on) => list.update({ deactivated: on })}
            owner={list.owner}
            onOwnerChange={(owner) => list.update({ owner })}
          />
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <p aria-live="polite" className="sr-only">
          {data &&
            (data.total === 1
              ? dictionary.students.listCountOne
              : dictionary.students.listCount
            ).replace("{count}", String(data.total))}
        </p>
        {isError && !data ? (
          <div role="alert" className="py-12 text-center">
            <p className="text-sm text-muted-foreground">
              {dictionary.students.listError}
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-3"
              onClick={() => void refetch()}
            >
              {dictionary.students.listRetry}
            </Button>
          </div>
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
