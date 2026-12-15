"use client";

import { useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { FormField } from "@/common/components/FormField";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { createDepartment, renameDepartment } from "../actions";
import { invalidateDepartments } from "../queries";
import { MAX_DEPARTMENT_NAME } from "@/features/universities/catalog-schemas";
import { checkDepartmentName } from "../schemas";

export type DepartmentNameTarget =
  { kind: "add" } | { kind: "rename"; id: string; name: string };

/** Add or rename a department: one name field. A rename changes the name everywhere it is linked. */
export function DepartmentNameDialog({
  target,
  onClose,
  onGone,
}: {
  /** null keeps the dialog closed. */
  target: DepartmentNameTarget | null;
  onClose: () => void;
  /** The renamed department no longer exists (deleted by someone else). */
  onGone: () => void;
}) {
  const t = useLocale().dictionary.departmentsPage;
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
              {target.kind === "add" ? t.addTitle : t.renameTitle}
            </DialogTitle>
            <DialogDescription>
              {target.kind === "add" ? t.addDescription : t.renameDescription}
            </DialogDescription>
            <NameForm
              target={target}
              pendingRef={pendingRef}
              onClose={onClose}
              onGone={onGone}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Inside the dialog content, so closing discards everything typed.
function NameForm({
  target,
  pendingRef,
  onClose,
  onGone,
}: {
  target: DepartmentNameTarget;
  pendingRef: { current: boolean };
  onClose: () => void;
  onGone: () => void;
}) {
  const t = useLocale().dictionary.departmentsPage;
  const queryClient = useQueryClient();
  const id = useId();
  const initial = target.kind === "rename" ? target.name : "";
  const [value, setValue] = useState(initial);
  // The name this rename is based on; a stale answer moves it to the name now stored.
  const [expectedName, setExpectedName] = useState(initial);
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  // A refused name stays shown until the field is edited.
  const [taken, setTaken] = useState<string | null>(null);
  const check = checkDepartmentName(value);
  const normalized = check.ok ? check.name.toLowerCase() : null;
  const takenShown = taken !== null && taken === normalized;
  const fieldError = takenShown
    ? t.errors.duplicate
    : showErrors && !check.ok
      ? t.errors[check.error].replace("{max}", String(MAX_DEPARTMENT_NAME))
      : undefined;
  const unchanged =
    target.kind === "rename" && check.ok && check.name === expectedName;

  const focusField = () =>
    requestAnimationFrame(() => document.getElementById(id)?.focus());

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return; // double-click guard: state is stale inside handlers
    setShowErrors(true);
    if (!check.ok) {
      focusField();
      return;
    }
    if (unchanged) {
      onClose();
      return;
    }
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result =
        target.kind === "add"
          ? await createDepartment({ name: check.name })
          : await renameDepartment({
              id: target.id,
              expectedName,
              name: check.name,
            });
      if (result.ok) {
        await invalidateDepartments(queryClient);
        toast.success(target.kind === "add" ? t.created : t.renamed);
        pendingRef.current = false;
        onClose();
        return;
      }
      const { code } = result;
      if (code === "DUPLICATE_NAME") {
        setTaken(check.name.toLowerCase());
        focusField();
      } else if (code === "STALE") {
        void invalidateDepartments(queryClient);
        setExpectedName(result.current.name);
        setFormError(t.errors.stale.replace("{name}", result.current.name));
      } else if (code === "NOT_FOUND") {
        void invalidateDepartments(queryClient);
        toast.error(t.errors.gone);
        pendingRef.current = false;
        onGone();
        return;
      } else setFormError(t.errors.invalid);
    } catch {
      void invalidateDepartments(queryClient);
      setFormError(t.errors.failed);
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  return (
    <form noValidate className="mt-5" onSubmit={submit}>
      <fieldset disabled={isPending} className="min-w-0 space-y-5">
        <FormField id={id} label={t.nameLabel} error={fieldError}>
          <Input
            id={id}
            autoFocus
            value={value}
            maxLength={MAX_DEPARTMENT_NAME + 40}
            autoComplete="off"
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${id}-error` : undefined}
            onChange={(event) => setValue(event.target.value)}
          />
        </FormField>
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
        <Button type="submit" disabled={isPending || takenShown}>
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {target.kind === "add"
            ? isPending
              ? t.creating
              : t.create
            : isPending
              ? t.saving
              : t.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
