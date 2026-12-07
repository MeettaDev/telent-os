"use client";

import { useState } from "react";
import { useLocale } from "@/providers/locale-provider";
import { AskForFileDrawer } from "./AskForFileDrawer";
import { BookCallDrawer } from "./BookCallDrawer";
import { mockGuides, mockTemplates } from "../mocks/composer-mocks";
import { ComposerBadge } from "./ComposerBadge";
import { GuideDrawer, TemplatesDrawer } from "./MockDrawer";

type Props = {
  studentId: number;
  studentName: string;
  /** False when the student has no active journey: Book a call is disabled with the reason. */
  canBook: boolean;
  /** Sends an ordinary staff text message (the Share a guide sample); false when it can't go. */
  onSend: (text: string) => boolean;
  /** Puts text in the composer (a Templates pick). */
  onInsert: (text: string) => void;
};

/** The badge row above the composer (SCREEN-008). Share a guide and Templates are samples until 13.5. */
export function ComposerActions({ studentId, studentName, canBook, onSend, onInsert }: Props) {
  const t = useLocale().dictionary.inboxWorkspace.action;
  const [open, setOpen] = useState<"file" | "call" | "guide" | "templates" | null>(null);
  return (
    <>
      <div role="group" aria-label={t.badges} className="flex gap-2 overflow-x-auto">
        <ComposerBadge active={open === "file"} onClick={() => setOpen("file")}>
          {t.askFile}
        </ComposerBadge>
        <ComposerBadge
          active={open === "call"}
          disabled={!canBook}
          title={canBook ? undefined : t.noJourney}
          aria-describedby={canBook ? undefined : "book-call-reason"}
          onClick={() => setOpen("call")}
        >
          {t.bookCall}
        </ComposerBadge>
        <ComposerBadge active={open === "guide"} onClick={() => setOpen("guide")}>
          {t.mock.shareGuide}
        </ComposerBadge>
        <ComposerBadge active={open === "templates"} onClick={() => setOpen("templates")}>
          {t.mock.templates} ▾
        </ComposerBadge>
        {!canBook && <span id="book-call-reason" className="sr-only">{t.noJourney}</span>}
      </div>
      <AskForFileDrawer open={open === "file"} onOpenChange={(o) => setOpen(o ? "file" : null)} studentId={studentId} studentName={studentName} />
      <BookCallDrawer open={open === "call"} onOpenChange={(o) => setOpen(o ? "call" : null)} studentId={studentId} studentName={studentName} />
      <GuideDrawer open={open === "guide"} onOpenChange={(o) => setOpen(o ? "guide" : null)} entries={mockGuides} studentName={studentName} onSend={onSend} />
      <TemplatesDrawer open={open === "templates"} onOpenChange={(o) => setOpen(o ? "templates" : null)} entries={mockTemplates} studentName={studentName} onInsert={onInsert} />
    </>
  );
}
