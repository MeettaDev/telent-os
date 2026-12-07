"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import type { MockEntry } from "../mocks/composer-mocks";
import { ActionDrawer, DrawerBody, DrawerFooter, DrawerLabel } from "./ActionDrawer";
import { RequestableFileRow } from "./RequestableFileRow";

type Common = { open: boolean; onOpenChange: (open: boolean) => void; entries: MockEntry[]; studentName: string };

function Entries({ entries, picked, onPick }: { entries: MockEntry[]; picked: string | null; onPick: (id: string) => void }) {
  const { locale } = useLocale();
  return (
    <div className="space-y-2">
      {entries.map((entry) => (
        <RequestableFileRow
          key={entry.id}
          title={entry.title[locale]}
          subLine={entry.detail[locale]}
          status="to_send"
          selected={picked === entry.id}
          onSelect={() => onPick(entry.id)}
        />
      ))}
    </div>
  );
}

/** Share a guide (sample guides until 13.5): posts "📘 <title>", a new line and the summary as an ordinary staff message, with an optional note above. */
export function GuideDrawer({ open, onOpenChange, entries, studentName, onSend }: Common & { onSend: (text: string) => boolean }) {
  const { locale, dictionary } = useLocale();
  const t = dictionary.inboxWorkspace.action.mock;
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const entry = entries.find((e) => e.id === picked);
  const [failed, setFailed] = useState(false);

  function send() {
    if (!entry) return;
    const body = `📘 ${entry.title[locale]}\n${entry.detail[locale]}`;
    if (onSend(note.trim() ? `${note.trim()}\n${body}` : body)) onOpenChange(false);
    else setFailed(true);
  }

  return (
    <ActionDrawer open={open} onOpenChange={onOpenChange} title={t.shareGuide} description={studentName}>
      <form onSubmit={(event) => { event.preventDefault(); send(); }} className="flex min-h-0 flex-1 flex-col">
        <DrawerBody>
          <p role="note" className="rounded-2xl bg-muted px-4 py-3 text-sm font-medium text-muted-foreground">{t.guideNote}</p>
          <Entries entries={entries} picked={picked} onPick={setPicked} />
          <section aria-labelledby="guide-note">
            <DrawerLabel id="guide-note">{t.noteLabel}</DrawerLabel>
            <Textarea aria-labelledby="guide-note" value={note} maxLength={500} rows={3} onChange={(event) => setNote(event.target.value)} />
          </section>
          {failed && <p role="alert" className="text-sm font-medium text-destructive">{t.sendFailed}</p>}
        </DrawerBody>
        <DrawerFooter>
          <Button type="submit" className="min-h-11 rounded-full px-6" disabled={!entry}>{t.send}</Button>
        </DrawerFooter>
      </form>
    </ActionDrawer>
  );
}

/** Templates (sample until 13.5): a pick puts its text in the composer for the staff member to edit and send. */
export function TemplatesDrawer({ open, onOpenChange, entries, studentName, onInsert }: Common & { onInsert: (text: string) => void }) {
  const { locale, dictionary } = useLocale();
  const t = dictionary.inboxWorkspace.action.mock;
  return (
    <ActionDrawer open={open} onOpenChange={onOpenChange} title={t.templates} description={studentName}>
      <div className="flex min-h-0 flex-1 flex-col">
        <DrawerBody>
          <p role="note" className="rounded-2xl bg-muted px-4 py-3 text-sm font-medium text-muted-foreground">{t.templatesNote}</p>
          <Entries
            entries={entries}
            picked={null}
            onPick={(id) => {
              const entry = entries.find((e) => e.id === id);
              if (!entry) return;
              onInsert(entry.detail[locale]);
              onOpenChange(false);
            }}
          />
        </DrawerBody>
        <DrawerFooter>{null}</DrawerFooter>
      </div>
    </ActionDrawer>
  );
}
