"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLocale } from "@/providers/locale-provider";
import { useAnnouncements } from "../queries";
import {
  ANNOUNCEMENTS_PAGE_SIZE,
  announcementListQuerySchema,
  type AnnouncementListItem,
} from "../schemas";
import { AnnouncementDetailDialog } from "./AnnouncementDetailDialog";
import { AnnouncementsView, type AnnouncementsCopy } from "./AnnouncementsView";
import { NewAnnouncementDialog } from "./NewAnnouncementDialog";

/** The Announcements page: the page number lives in the URL; the list, the write dialog and the detail dialog. */
export function AnnouncementsPage() {
  const t = useLocale().dictionary.announcements;
  const router = useRouter();
  const pathname = usePathname();
  const { page } = announcementListQuerySchema.parse(
    Object.fromEntries(useSearchParams()),
  );
  const { data, isError, refetch } = useAnnouncements(page);
  const [writing, setWriting] = useState(false);
  const [opened, setOpened] = useState<AnnouncementListItem | null>(null);

  const goTo = (next: number) =>
    router.replace(next === 1 ? pathname : `${pathname}?page=${next}`, {
      scroll: false,
    });
  // A page past the end shows the last page.
  const lastPage = data ? Math.max(1, Math.ceil(data.total / ANNOUNCEMENTS_PAGE_SIZE)) : 1;
  useEffect(() => {
    if (data && page > lastPage) router.replace(lastPage === 1 ? pathname : `${pathname}?page=${lastPage}`, { scroll: false });
  }, [data, page, lastPage, router, pathname]);

  const copy: AnnouncementsCopy = {
    title: t.title,
    description: t.description,
    newAnnouncement: t.new,
    columns: t.columns,
    phones: t.phones,
    sending: t.sending,
    unfinished: t.unfinished,
    empty: t.empty,
    emptyHint: t.emptyHint,
    error: t.error,
    retry: t.retry,
  };

  return (
    <>
      <AnnouncementsView
        copy={copy}
        data={data}
        error={isError && !data}
        onRetry={() => void refetch()}
        onNew={() => setWriting(true)}
        onOpen={setOpened}
        page={page}
        pageSize={ANNOUNCEMENTS_PAGE_SIZE}
        onPageChange={goTo}
      />
      <NewAnnouncementDialog open={writing} onOpenChange={setWriting} />
      <AnnouncementDetailDialog item={opened} onClose={() => setOpened(null)} />
    </>
  );
}
