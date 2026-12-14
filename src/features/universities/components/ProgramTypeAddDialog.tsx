"use client";

import { useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { createProgramType } from "../actions";
import { invalidateProgramTypes, universityKeys } from "../queries";
import type { ProgramTypeList } from "../program-types";
import { checkProgram, type ProgramDraft } from "./program-type-form";
import { ProgramTypeFields } from "./ProgramTypeFields";

/** Add program: code (typed once), names and sort order. A new program starts active; a save opens its modal to connect routes. */
export function ProgramTypeAddDialog({
  open,
  onOpenChange,
  nextSortOrder,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The list's highest sort order plus one, offered as the default. */
  nextSortOrder: number;
  onCreated: (id: string) => void;
}) {
  const t = useLocale().dictionary.programTypes;
  const pendingRef = useRef(false); // no closing while a save is in flight
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pendingRef.current) onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={t.close}
        className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto"
      >
        <DialogTitle>{t.addTitle}</DialogTitle>
        <DialogDescription>{t.addDescription}</DialogDescription>
        <AddForm
          pendingRef={pendingRef}
          nextSortOrder={nextSortOrder}
          onClose={() => onOpenChange(false)}
          onCreated={onCreated}
        />
      </DialogContent>
    </Dialog>
  );
}

// Inside the dialog content, so closing discards everything typed.
function AddForm({
  pendingRef,
  nextSortOrder,
  onClose,
  onCreated,
}: {
  pendingRef: { current: boolean };
  nextSortOrder: number;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const t = useLocale().dictionary.programTypes;
  const queryClient = useQueryClient();
  const prefix = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<ProgramDraft>({
    code: "",
    nameEn: "",
    nameMm: "",
    sortOrder: String(nextSortOrder),
    active: true,
  });
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  // A refused code or name stays shown until that field is edited.
  const [duplicateCode, setDuplicateCode] = useState<string | null>(null);
  const [duplicateName, setDuplicateName] = useState<string | null>(null);
  const check = checkProgram(draft, true);

  const focusError = () =>
    requestAnimationFrame(() =>
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], [role="alert"]')
        ?.focus(),
    );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return; // double-click guard: state is stale inside handlers
    setShowErrors(true);
    if (!check.ok) {
      focusError();
      return;
    }
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await createProgramType({
        code: draft.code,
        nameEn: draft.nameEn,
        nameMm: draft.nameMm,
        sortOrder: check.sortOrder,
      });
      if (result.ok) {
        await invalidateProgramTypes(queryClient);
        toast.success(t.created);
        pendingRef.current = false;
        onClose();
        onCreated(draft.code); // a program's id equals its code
        return;
      }
      if (result.code === "DUPLICATE_CODE") {
        // A create whose answer was lost may have worked: if the refreshed list holds this code
        // with the same English name, it is ours.
        await invalidateProgramTypes(queryClient);
        const mine = queryClient
          .getQueryData<ProgramTypeList>(universityKeys.programTypes())
          ?.rows.find(
            (row) =>
              row.code.toLowerCase() === draft.code.toLowerCase() &&
              row.nameEn.trim().toLowerCase() ===
                draft.nameEn.trim().toLowerCase(),
          );
        if (mine) {
          toast.success(t.created);
          pendingRef.current = false;
          onClose();
          onCreated(mine.id);
          return;
        }
        setDuplicateCode(draft.code);
        focusError();
      } else if (result.code === "DUPLICATE_NAME") {
        setDuplicateName(draft.nameEn.trim().toLowerCase());
        focusError();
      } else setFormError(t.invalid);
    } catch {
      void invalidateProgramTypes(queryClient);
      setFormError(t.failed);
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  return (
    <form ref={formRef} noValidate className="mt-5" onSubmit={submit}>
      <fieldset disabled={isPending} className="min-w-0 space-y-5">
        <ProgramTypeFields
          draft={draft}
          edit={(patch) => setDraft({ ...draft, ...patch })}
          errors={check.errors}
          showErrors={showErrors}
          idPrefix={prefix}
          showActive={false}
          onCodeChange={(code) => setDraft({ ...draft, code })}
          codeError={
            duplicateCode !== null && duplicateCode === draft.code
              ? t.errors.codeTaken
              : undefined
          }
          nameError={
            duplicateName !== null &&
            duplicateName === draft.nameEn.trim().toLowerCase()
              ? t.errors.nameTaken
              : undefined
          }
        />
      </fieldset>
      {formError && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {formError}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={isPending}
          onClick={onClose}
        >
          {t.cancel}
        </Button>
        <Button
          type="submit"
          disabled={
            isPending ||
            (duplicateCode !== null && duplicateCode === draft.code) ||
            (duplicateName !== null &&
              duplicateName === draft.nameEn.trim().toLowerCase())
          }
        >
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {isPending ? t.creating : t.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
