"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { createVisaAction, updateVisaAction } from "../actions";
import {
  MAX_VISA_CODE,
  MAX_VISA_NAME,
  visaCodeSchema,
  visaNameSchema,
  type VisaRow,
} from "../schemas";

export type VisaDialogTarget =
  { kind: "add" } | { kind: "edit"; visa: VisaRow };

/** Add a visa (code, English and Myanmar name, active) or edit one; the code is the id other tables use, so an edit keeps it. */
export function VisaDialog({
  target,
  onClose,
}: {
  /** null keeps the dialog closed. */
  target: VisaDialogTarget | null;
  onClose: () => void;
}) {
  const t = useLocale().dictionary.visasPage;
  const pendingRef = useRef(false); // no closing while a save is in flight
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next && !pendingRef.current) onClose();
      }}
    >
      <DialogContent closeLabel={t.close} className="max-w-md">
        {target && (
          <>
            <DialogTitle>
              {target.kind === "add" ? t.addTitle : t.editTitle}
            </DialogTitle>
            <DialogDescription>
              {target.kind === "add" ? t.addDescription : t.editDescription}
            </DialogDescription>
            <VisaForm
              target={target}
              pendingRef={pendingRef}
              onClose={onClose}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Inside the dialog content, so closing discards everything typed.
function VisaForm({
  target,
  pendingRef,
  onClose,
}: {
  target: VisaDialogTarget;
  pendingRef: { current: boolean };
  onClose: () => void;
}) {
  const t = useLocale().dictionary.visasPage;
  const router = useRouter();
  const codeId = useId();
  const nameEnId = useId();
  const nameMmId = useId();
  const activeId = useId();
  const editing = target.kind === "edit" ? target.visa : null;
  const [code, setCode] = useState(editing?.code ?? "");
  const [nameEn, setNameEn] = useState(editing?.nameEn ?? "");
  const [nameMm, setNameMm] = useState(editing?.nameMm ?? "");
  const [active, setActive] = useState(editing?.active ?? true);
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [takenCode, setTakenCode] = useState<string | null>(null);

  const codeCheck = visaCodeSchema.safeParse(code);
  const enCheck = visaNameSchema.safeParse(nameEn);
  const mmTooLong = nameMm.trim().length > MAX_VISA_NAME;
  const mmNeedsEn = nameMm.trim() !== "" && !enCheck.success;
  const taken = takenCode !== null && takenCode === code.trim().toLowerCase();
  const codeError = taken
    ? t.errors.duplicate
    : showErrors && !editing && !codeCheck.success
      ? code.trim()
        ? t.errors.codeInvalid.replace("{max}", String(MAX_VISA_CODE))
        : t.errors.codeRequired
      : undefined;
  const enError =
    showErrors && !enCheck.success
      ? nameEn.trim()
        ? t.errors.nameInvalid.replace("{max}", String(MAX_VISA_NAME))
        : t.errors.nameRequired
      : undefined;
  const mmError =
    showErrors && mmTooLong
      ? t.errors.nameInvalid.replace("{max}", String(MAX_VISA_NAME))
      : undefined;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return;
    setShowErrors(true);
    if (
      (!editing && !codeCheck.success) ||
      !enCheck.success ||
      mmTooLong ||
      mmNeedsEn
    ) {
      const firstBad =
        !editing && !codeCheck.success
          ? codeId
          : !enCheck.success
            ? nameEnId
            : nameMmId;
      requestAnimationFrame(() => document.getElementById(firstBad)?.focus());
      return;
    }
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const names = { nameEn: enCheck.data, nameMm, active };
      const result = editing
        ? await updateVisaAction({ id: editing.id, ...names })
        : codeCheck.success
          ? await createVisaAction({ code: codeCheck.data, ...names })
          : null;
      if (result?.ok) {
        router.refresh();
        toast.success(editing ? t.saved : t.created);
        pendingRef.current = false;
        onClose();
        return;
      }
      if (result?.code === "DUPLICATE_CODE") {
        setTakenCode(code.trim().toLowerCase());
        requestAnimationFrame(() => document.getElementById(codeId)?.focus());
      } else if (result?.code === "NOT_FOUND") {
        router.refresh();
        toast.error(t.errors.gone);
        pendingRef.current = false;
        onClose();
        return;
      } else setFormError(t.errors.invalid);
    } catch {
      setFormError(t.errors.failed);
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  return (
    <form noValidate className="mt-5" onSubmit={submit}>
      <fieldset disabled={isPending} className="min-w-0 space-y-5">
        <FormField id={codeId} label={t.codeLabel} error={codeError}>
          <Input
            id={codeId}
            autoFocus={!editing}
            value={code}
            disabled={editing !== null}
            maxLength={MAX_VISA_CODE + 10}
            autoComplete="off"
            aria-invalid={codeError ? true : undefined}
            aria-describedby={codeError ? `${codeId}-error` : undefined}
            onChange={(event) => setCode(event.target.value)}
          />
        </FormField>
        <FormField id={nameEnId} label={t.nameEnLabel} error={enError}>
          <Input
            id={nameEnId}
            autoFocus={editing !== null}
            value={nameEn}
            maxLength={MAX_VISA_NAME + 20}
            autoComplete="off"
            aria-invalid={enError ? true : undefined}
            aria-describedby={enError ? `${nameEnId}-error` : undefined}
            onChange={(event) => setNameEn(event.target.value)}
          />
        </FormField>
        <FormField id={nameMmId} label={t.nameMmLabel} error={mmError}>
          <Input
            id={nameMmId}
            value={nameMm}
            maxLength={MAX_VISA_NAME + 20}
            autoComplete="off"
            aria-invalid={mmError ? true : undefined}
            aria-describedby={mmError ? `${nameMmId}-error` : undefined}
            onChange={(event) => setNameMm(event.target.value)}
          />
          <p className="text-sm text-muted-foreground">{t.nameMmHelp}</p>
        </FormField>
        <div className="flex items-center gap-2">
          <Checkbox
            id={activeId}
            checked={active}
            onCheckedChange={(next) => setActive(next === true)}
          />
          <label htmlFor={activeId} className="text-sm font-semibold">
            {t.activeLabel}
          </label>
        </div>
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
        <Button type="submit" disabled={isPending || taken}>
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {editing
            ? isPending
              ? t.saving
              : t.save
            : isPending
              ? t.creating
              : t.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
