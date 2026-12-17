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
  MAX_VISA_LABEL_KEY,
  defaultLabelKey,
  visaCodeSchema,
  visaLabelKeySchema,
  type VisaRow,
} from "../schemas";

export type VisaDialogTarget =
  { kind: "add" } | { kind: "edit"; visa: VisaRow };

/** Add a visa (code, label key, active) or edit one; the code is the id other tables use, so an edit keeps it. */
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
  const keyId = useId();
  const activeId = useId();
  const editing = target.kind === "edit" ? target.visa : null;
  const [code, setCode] = useState(editing?.code ?? "");
  const [labelKey, setLabelKey] = useState(editing?.labelKey ?? "");
  // Until the label key is typed by hand it follows the code (D-2-1 → catalog.visas.d_2_1).
  const [keyTouched, setKeyTouched] = useState(editing !== null);
  const [active, setActive] = useState(editing?.active ?? true);
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [takenCode, setTakenCode] = useState<string | null>(null);

  const shownKey = keyTouched
    ? labelKey
    : code.trim()
      ? defaultLabelKey(code)
      : "";
  const codeCheck = visaCodeSchema.safeParse(code);
  const keyCheck = visaLabelKeySchema.safeParse(shownKey);
  const taken = takenCode !== null && takenCode === code.trim().toLowerCase();
  const codeError = taken
    ? t.errors.duplicate
    : showErrors && !editing && !codeCheck.success
      ? code.trim()
        ? t.errors.codeInvalid.replace("{max}", String(MAX_VISA_CODE))
        : t.errors.codeRequired
      : undefined;
  const keyError =
    showErrors && !keyCheck.success
      ? shownKey.trim()
        ? t.errors.keyInvalid.replace("{max}", String(MAX_VISA_LABEL_KEY))
        : t.errors.keyRequired
      : undefined;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return;
    setShowErrors(true);
    if ((!editing && !codeCheck.success) || !keyCheck.success) {
      requestAnimationFrame(() =>
        document
          .getElementById(codeError || !editing ? codeId : keyId)
          ?.focus(),
      );
      return;
    }
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = editing
        ? await updateVisaAction({
            id: editing.id,
            labelKey: keyCheck.data,
            active,
          })
        : codeCheck.success
          ? await createVisaAction({
              code: codeCheck.data,
              labelKey: keyCheck.data,
              active,
            })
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
        <FormField id={keyId} label={t.labelKeyLabel} error={keyError}>
          <Input
            id={keyId}
            autoFocus={editing !== null}
            value={shownKey}
            maxLength={MAX_VISA_LABEL_KEY + 20}
            autoComplete="off"
            aria-invalid={keyError ? true : undefined}
            aria-describedby={keyError ? `${keyId}-error` : undefined}
            onChange={(event) => {
              setKeyTouched(true);
              setLabelKey(event.target.value);
            }}
          />
          <p className="text-sm text-muted-foreground">{t.labelKeyHelp}</p>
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
