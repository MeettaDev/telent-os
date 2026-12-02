"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { StudentDetail } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";
import { RecordOutcomeSheet } from "./RecordOutcomeSheet";

/** The banner's Record outcome button: opens the sheet on the student's open or completed booking. */
export function BannerAction({ student }: { student: StudentDetail }) {
  const { dictionary } = useLocale();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={opener}
        type="button"
        size="sm"
        className="text-sm"
        onClick={() => setOpen(true)}
      >
        {dictionary.recordOutcome.title}
      </Button>
      <RecordOutcomeSheet
        student={student}
        open={open}
        source="banner"
        onOpenChange={setOpen}
        returnFocus={() => opener.current?.focus()}
      />
    </>
  );
}
