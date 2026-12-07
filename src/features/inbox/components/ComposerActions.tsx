"use client";

import { useState } from "react";
import { useLocale } from "@/providers/locale-provider";
import { AskForFileDrawer } from "./AskForFileDrawer";
import { BookCallDrawer } from "./BookCallDrawer";
import { ComposerBadge } from "./ComposerBadge";
import { GuideDrawer } from "./GuideDrawer";
import { TemplatesDrawer } from "./TemplatesDrawer";

type Props = {
  studentId: number;
  studentName: string;
  /** False when the student has no active journey: Book a call is disabled with the reason. */
  canBook: boolean;
  /** Puts text in the composer (a Templates pick). */
  onInsert: (text: string) => void;
};

/** The badge row above the composer (SCREEN-008).  */
export function ComposerActions({ studentId, studentName, canBook, onInsert }: Props) {
  const t = useLocale().dictionary.inboxWorkspace.action;
  const [open, setOpen] = useState<"file" | "call" | "guide" | "templates" | null>(null);
  return (
    <>
      <div role="group" aria-label={t.badges} className="inbox-scroll-hidden -mx-1 flex flex-nowrap gap-2 overflow-x-auto px-1">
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
          {t.guide.badge}
        </ComposerBadge>
        <ComposerBadge active={open === "templates"} onClick={() => setOpen("templates")}>
          {t.template.badge} ▾
        </ComposerBadge>
        {!canBook && <span id="book-call-reason" className="sr-only">{t.noJourney}</span>}
      </div>
      <AskForFileDrawer open={open === "file"} onOpenChange={(o) => setOpen(o ? "file" : null)} studentId={studentId} studentName={studentName} />
      <BookCallDrawer open={open === "call"} onOpenChange={(o) => setOpen(o ? "call" : null)} studentId={studentId} studentName={studentName} />
      <GuideDrawer open={open === "guide"} onOpenChange={(o) => setOpen(o ? "guide" : null)} studentId={studentId} studentName={studentName} />
      <TemplatesDrawer open={open === "templates"} onOpenChange={(o) => setOpen(o ? "templates" : null)} studentName={studentName} onInsert={onInsert} />
    </>
  );
}
