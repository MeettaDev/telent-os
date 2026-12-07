"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { LoadingStatus, SkeletonBlock } from "@/common/components/RegionSkeleton";
import { useActiveTemplates } from "@/features/chat-content/queries";
import { useLocale } from "@/providers/locale-provider";
import { pickText } from "../lib/ask-file";
import { ActionDrawer, DrawerBody, DrawerFooter } from "./ActionDrawer";
import { RequestableFileRow } from "./RequestableFileRow";

type Props = { open: boolean; onOpenChange: (open: boolean) => void; studentName: string; onInsert: (text: string) => void };

/** Templates (13.5): a pick puts the template text, in the staff member's language, in the composer. */
export function TemplatesDrawer({ open, onOpenChange, studentName, onInsert }: Props) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace.action.template;
  const templates = useActiveTemplates(open);
  const rows = templates.data?.rows ?? [];
  const text = (v: { en: string; mm: string }) => pickText({ en: v.en, mm: v.mm || undefined }, locale);
  return (
    <ActionDrawer open={open} onOpenChange={onOpenChange} title={t.title} description={studentName}>
      <div className="flex min-h-0 flex-1 flex-col">
        <DrawerBody>
          {templates.isPending ? (
            <div aria-busy="true" className="space-y-2">
              <LoadingStatus />
              {[0, 1, 2].map((i) => <SkeletonBlock key={i} className="h-16 rounded-2xl" />)}
            </div>
          ) : templates.isError ? (
            <div role="alert" className="space-y-2 rounded-2xl bg-destructive-tint p-4 text-destructive-foreground">
              <p className="text-sm font-medium">{t.loadError}</p>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => void templates.refetch()}>{dictionary.inboxWorkspace.action.retry}</Button>
            </div>
          ) : rows.length === 0 ? (
            <p role="status" className="space-y-1 rounded-2xl bg-muted p-4 text-sm text-muted-foreground">
              <span className="block">{t.empty}</span>
              <Link href="/settings/guides?tab=templates" className="font-semibold text-primary-hover underline">{t.emptyLink}</Link>
            </p>
          ) : (
            <>
              <p role="note" className="rounded-2xl bg-muted px-4 py-3 text-sm font-medium text-muted-foreground">{t.hint}</p>
              <div className="space-y-2">
                {rows.map((row) => (
                  <RequestableFileRow
                    key={row.id}
                    title={text(row.label)}
                    subLine={text(row.body)}
                    status="to_send"
                    onSelect={() => {
                      onInsert(text(row.body));
                      onOpenChange(false);
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </DrawerBody>
        <DrawerFooter>{null}</DrawerFooter>
      </div>
    </ActionDrawer>
  );
}
