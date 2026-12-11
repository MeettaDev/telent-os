"use client";

import { LoaderCircle } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { inboxHref, notificationHref } from "../lib/notification-target";
import { messageText, notificationText, timeAgo } from "../lib/notification-text";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  type NotificationsShow,
} from "../queries";

const rowClassName =
  "flex min-h-11 w-full min-w-0 cursor-pointer items-start gap-3 px-4 py-3 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

function Dot({ on }: { on: boolean }) {
  return <span aria-hidden="true" className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", on && "bg-primary")} />;
}

/** The Notifications page: Messages on top, then stored rows (20 per page); tab kept in `?show=`. */
export function NotificationsView() {
  const { dictionary, locale } = useLocale();
  const copy = dictionary.notifications;
  const router = useRouter();
  const pathname = usePathname();
  const show: NotificationsShow = useSearchParams().get("show") === "unread" ? "unread" : "all";
  const query = useNotifications(show);
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();

  const data = query.data;
  const items = data?.items ?? [];
  const messages = data?.messages ?? [];
  const status = query.isPending ? "loading" : query.isError && !data ? "error" : "ready";
  const empty = status === "ready" && !items.length && !messages.length;

  const setShow = (next: NotificationsShow) =>
    router.replace(next === "unread" ? `${pathname}?show=unread` : pathname, { scroll: false });

  const tabs: { id: NotificationsShow; label: string }[] = [
    { id: "all", label: copy.tabAll },
    { id: "unread", label: copy.tabUnread },
  ];

  return (
    <StudentWorkspace>
      <main id="main-content">
        <WorkspacePageHeader
          title={copy.title}
          actions={
            <Button
              disabled={!items.some((item) => !item.read) || markAll.isPending}
              onClick={() => {
                const newest = items[0]?.id;
                if (newest) markAll.mutate(newest);
              }}
              type="button"
              variant="outline"
            >
              {copy.markAllRead}
            </Button>
          }
          toolbar={
            <div aria-label={copy.title} className="inline-flex max-w-full gap-1 self-start overflow-x-auto rounded-full border bg-card p-1 shadow-sm" role="tablist">
              {tabs.map((tab) => (
                <button
                  aria-selected={show === tab.id}
                  className={cn(
                    "shrink-0 cursor-pointer rounded-full px-5 py-1.5 text-sm font-semibold sm:py-2 pointer-coarse:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    show === tab.id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                  )}
                  key={tab.id}
                  onClick={() => setShow(tab.id)}
                  role="tab"
                  type="button"
                >
                  {tab.label}
                </button>
              ))}
            </div>
          }
        />
        <div className="px-4 pb-10 md:px-6 xl:px-8">
          <Card className="max-w-3xl overflow-hidden">
            <CardContent className="p-0">
              {status === "loading" && (
                <div aria-busy="true" aria-label={copy.loading} className="space-y-4 p-4" role="status">
                  {[0, 1, 2, 3].map((index) => (
                    <div className="flex gap-3" key={index}>
                      <div className="mt-1 size-2.5 rounded-full bg-muted motion-safe:animate-pulse" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 w-4/5 rounded bg-muted motion-safe:animate-pulse" />
                        <div className="h-3 w-2/5 rounded bg-muted motion-safe:animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {status === "error" && (
                <div className="flex flex-col items-center gap-3 px-4 py-12 text-center" role="alert">
                  <p className="text-sm leading-relaxed">{copy.error}</p>
                  <Button onClick={() => void query.refetch()} size="sm" type="button" variant="outline">
                    {copy.retry}
                  </Button>
                </div>
              )}
              {empty && (
                <p className="px-4 py-12 text-center text-sm leading-relaxed text-muted-foreground">
                  {show === "unread" ? copy.caughtUp : copy.empty}
                </p>
              )}
              {status === "ready" && messages.length > 0 && (
                <section aria-label={copy.messagesHeading} className="border-b">
                  <h2 className="px-4 pb-1 pt-3 text-xs font-semibold uppercase leading-relaxed text-muted-foreground">
                    {copy.messagesHeading}
                  </h2>
                  {messages.map((message) => (
                    <button
                      className={rowClassName}
                      key={message.studentId}
                      onClick={() => router.push(inboxHref(message.studentId))}
                      type="button"
                    >
                      <Dot on />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold leading-5 wrap-anywhere">
                          {messageText(message.studentName, copy)}
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">{timeAgo(message.lastAt, copy.time)}</span>
                      </span>
                    </button>
                  ))}
                </section>
              )}
              {status === "ready" && items.length > 0 && (
                <ul className="divide-y">
                  {items.map((item) => (
                    <li key={item.id}>
                      <button
                        className={rowClassName}
                        onClick={() => {
                          if (!item.read) markRead.mutate(item.id);
                          router.push(notificationHref(item));
                        }}
                        type="button"
                      >
                        <Dot on={!item.read} />
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-sm leading-5 wrap-anywhere", item.read ? "text-muted-foreground" : "font-semibold")}>
                            {notificationText(item, copy, locale)}
                          </span>
                          <span className="mt-1 flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
                            <span className="min-w-0 truncate">{item.studentName}</span>
                            <span className="shrink-0">{timeAgo(item.createdAt, copy.time)}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {status === "ready" && query.hasNextPage && (
                <div className="border-t p-2">
                  <Button
                    className="w-full"
                    disabled={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {query.isFetchingNextPage && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
                    {copy.loadMore}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </StudentWorkspace>
  );
}
