"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { ParamSearchInput } from "@/common/components/ParamSearchInput";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { dateLabel } from "@/features/students/lib/student-workflow";
import { attachmentLabel } from "../lib/attachment-label";
import { rowTime } from "../lib/format";
import { inboxKeys, useInboxThread, useInboxThreads } from "../queries";
import { inboxFilters, type InboxFilter, type InboxThreadDetail } from "../types";
import { useViewportHeight } from "../hooks/useViewportHeight";
import { Conversation } from "./Conversation";
import { SidePanel } from "./SidePanel";
import { ThreadList } from "./ThreadList";

const SEARCH_DEBOUNCE_MS = 1800;

function useInboxParams() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const rawFilter = params.get("filter");
  const urlFilter = inboxFilters.find((f) => f === rawFilter) ?? null;
  const filter: InboxFilter = urlFilter ?? "waiting";
  const q = (params.get("q") ?? "").trim();
  const rawStudent = Number(params.get("student"));
  const studentId = Number.isInteger(rawStudent) && rawStudent > 0 ? rawStudent : null;
  // Replace, so Back leaves the Inbox. The tab is always written: with none in the URL, the first
  // open picks Waiting or All (see InboxView).
  function update(next: { filter?: InboxFilter; student?: number | null }) {
    const search = new URLSearchParams(window.location.search);
    if (next.filter !== undefined) {
      search.set("filter", next.filter);
    }
    if (next.student !== undefined) {
      if (next.student === null) search.delete("student");
      else search.set("student", String(next.student));
    }
    const query = search.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }
  return { filter, urlFilter, q, studentId, update };
}

export function InboxView() {
  useViewportHeight();
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace;
  const s = dictionary.studentWorkspace;
  const queryClient = useQueryClient();
  const { filter, urlFilter, q, studentId, update } = useInboxParams();
  const list = useInboxThreads({ filter, q });
  const detail = useInboxThread(studentId);
  const [infoOpen, setInfoOpen] = useState(false);
  const threads = list.data?.threads ?? [];
  const waitingCount = list.data?.waitingCount ?? 0;

  // First open with no tab in the URL: Waiting when someone is waiting, otherwise All.
  const noWaiting = list.data !== undefined && waitingCount === 0;
  useEffect(() => {
    if (urlFilter === null && !q && noWaiting) update({ filter: "all" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update only reads the live URL
  }, [urlFilter, q, noWaiting]);

  // Mine follows the owner, which changes outside the Inbox: refresh it when the tab regains focus.
  useEffect(() => {
    if (filter !== "mine") return;
    const refresh = () => void queryClient.invalidateQueries({ queryKey: inboxKeys.threads() });
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [filter, queryClient]);

  function select(id: number) {
    // Neon data in the header and side panel is read when the thread opens.
    void queryClient.invalidateQueries({ queryKey: inboxKeys.thread(id) });
    update({ student: id });
  }

  const row = threads.find((thread) => thread.studentId === studentId);
  const name = detail.data?.name ?? row?.name ?? "";
  const open = studentId !== null;

  return (
    <main
      id="main-content"
      className={cn(
        "flex h-[var(--inbox-vh,100dvh)] min-w-0 flex-col overflow-hidden [&>header]:shrink-0",
        open && "max-md:[&>header]:hidden",
      )}
    >
      <WorkspacePageHeader
        title={dictionary.sidebar.inbox}
        description={
          list.data ? t.description.replace("{count}", String(waitingCount)) : <SkeletonBlock className="h-5 w-64 max-w-full" />
        }
      />
      <div className="grid min-h-0 flex-1 grid-rows-1 gap-4 px-4 pb-4 md:grid-cols-5 md:px-6 xl:grid-cols-12 xl:px-8">
        <Card className={cn("min-h-0 min-w-0 overflow-hidden p-2 md:col-span-2 md:flex xl:col-span-3", open && "max-md:hidden")}>
          <ThreadList
            loading={list.isPending}
            error={
              list.isError ? (
                <div className="space-y-2 p-3">
                  <p role="alert" className="text-sm text-destructive">
                    {t.loadError}
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={() => void list.refetch()}>
                    {t.retryLoad}
                  </Button>
                </div>
              ) : undefined
            }
            filters={inboxFilters.map((id) => ({
              id,
              label: t.filters[id],
              count: id === "waiting" && list.data ? waitingCount : undefined,
            }))}
            activeFilter={filter}
            onFilter={(id) => update({ filter: id as InboxFilter, student: null })}
            filterLabel={t.filterLabel}
            search={
              <ParamSearchInput
                initialValue={q}
                debounceMs={SEARCH_DEBOUNCE_MS}
                placeholder={t.searchPlaceholder}
                loadingLabel={t.searching}
              />
            }
            threads={threads.map((thread) => ({
              id: String(thread.studentId),
              name: thread.name,
              studentId: thread.studentId,
              image: thread.image,
              time: rowTime(thread.lastMessage?.at, locale, t.yesterday),
              preview:
                thread.lastMessage?.text ||
                (thread.lastMessage ? attachmentLabel(t, thread.lastMessage.attachments) : ""),
              waiting: thread.waiting,
              selected: thread.studentId === studentId,
              onSelect: () => select(thread.studentId),
            }))}
            listLabel={t.threadList}
            emptyLabel={t.emptyFilter}
            footer={
              list.hasNextPage && (
                <div className="shrink-0 p-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="w-full pointer-coarse:min-h-11"
                    disabled={list.isFetchingNextPage}
                    onClick={() => void list.fetchNextPage()}
                  >
                    {list.isFetchingNextPage ? t.loadMore : t.loadMoreAction}
                  </Button>
                </div>
              )
            }
          />
        </Card>

        {open ? (
          <Conversation
            key={studentId}
            studentId={studentId}
            channelId={`student-${studentId}`}
            name={name}
            image={detail.data?.image ?? row?.image}
            stepLoading={detail.isPending}
            stepLine={stepLine(detail.data, s.stages, locale)}
            canBook={detail.data ? detail.data.stage !== null : true}
            onBack={() => update({ student: null })}
            onInfo={() => setInfoOpen(true)}
          />
        ) : (
          <Card className="hidden min-w-0 items-start p-6 md:col-span-3 md:flex xl:col-span-6">
            <p className="text-sm text-muted-foreground">{t.selectThread}</p>
          </Card>
        )}

        {open && (
          <aside className="hidden min-w-0 self-start xl:col-span-3 xl:block">
            <Card className="p-1">{detail.data ? <Panel detail={detail.data} locale={locale} /> : <PanelSkeleton />}</Card>
          </aside>
        )}
      </div>
      <Sheet open={infoOpen} onOpenChange={setInfoOpen}>
        <SheetContent side="right" className="w-full sm:w-80 xl:hidden">
          <SheetTitle className="sr-only">{t.info}</SheetTitle>
          <SheetDescription className="sr-only">{name}</SheetDescription>
          <div className="flex justify-end p-2">
            <SheetClose asChild>
              <Button type="button" size="sm" variant="ghost" className="min-h-11 min-w-11">
                {t.closeDetails}
              </Button>
            </SheetClose>
          </div>
          {detail.data ? <Panel detail={detail.data} locale={locale} /> : <PanelSkeleton />}
        </SheetContent>
      </Sheet>
    </main>
  );
}

type Stages = Record<string, string>;

function stepLine(detail: InboxThreadDetail | undefined, stages: Stages, locale: "en" | "my") {
  if (!detail) return undefined;
  const pick = (text: { en: string; mm: string } | null | undefined) =>
    text ? (locale === "my" && text.mm ? text.mm : text.en) : "";
  const parts = [detail.stage ? stages[detail.stage] : "", pick(detail.step?.task), pick(detail.step?.step)];
  return parts.filter((part, index) => part && parts.indexOf(part) === index).join(" · ");
}

function Panel({ detail, locale }: { detail: InboxThreadDetail; locale: "en" | "my" }) {
  const { dictionary } = useLocale();
  const t = dictionary.inboxWorkspace;
  const s = dictionary.studentWorkspace;
  const { university, nextAction } = detail;
  const program = university ? [university.name, university.program, university.intake].filter(Boolean).join(" · ") : undefined;
  const due = nextAction?.nextCheck ? t.due.replace("{date}", dateLabel(nextAction.nextCheck, locale, s.today, s.noDate)) : "";
  const title = nextAction ? [nextAction.text, due].filter(Boolean).join(" · ") : "";
  return (
    <SidePanel
      name={detail.name}
      openStudent={{ href: `/students/${detail.studentId}`, label: t.openStudent }}
      program={program}
      next={
        nextAction && title
          ? {
              label: t.nowLabel.replace("{turn}", s.filters[nextAction.turn] ?? ""),
              title,
              action: nextAction.reviewDocumentId
                ? { href: `/students/${detail.studentId}/review/${nextAction.reviewDocumentId}`, label: t.openReview }
                : undefined,
            }
          : undefined
      }
    />
  );
}

/** Side panel placeholder: same blocks as SidePanel (name, open-student button, program, next action). */
function PanelSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3 p-4">
      <LoadingStatus />
      <div className="space-y-2">
        <SkeletonBlock className="h-5 w-2/3" />
        <SkeletonBlock className="h-4 w-4/5" />
      </div>
      <SkeletonBlock className="h-24 w-full rounded-xl" />
    </div>
  );
}
