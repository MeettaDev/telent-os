"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { setSuccessFlashToast } from "@/common/toasts/flash-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { createRoute } from "../actions";
import { invalidateRoute } from "../queries";
import { RouteIdentityFields } from "./RouteIdentityFields";
import { RouteSettingsFields } from "./RouteSettingsFields";
import {
  checkIdentity,
  emptySettings,
  focusFirstError,
  toDraft,
  type IdentityDraft,
  type SettingsDraft,
} from "./route-form";

/** Add route: code, names, program type, degrees and every 17.2 setting. A save opens the new (inactive) route. */
export function RouteAddDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useLocale().dictionary.universityWorkspace.routeEditor;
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
        className="flex max-h-[calc(100dvh-2rem)] max-w-4xl flex-col overflow-hidden"
      >
        <DialogTitle>{t.addTitle}</DialogTitle>
        <DialogDescription>{t.addDescription}</DialogDescription>
        <AddForm pendingRef={pendingRef} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Inside the dialog content, so closing discards everything typed.
function AddForm({
  pendingRef,
  onClose,
}: {
  pendingRef: { current: boolean };
  onClose: () => void;
}) {
  const t = useLocale().dictionary.universityWorkspace.routeEditor;
  const router = useRouter();
  const queryClient = useQueryClient();
  const prefix = useId();
  const [code, setCode] = useState("");
  const [identity, setIdentity] = useState<IdentityDraft>({
    nameEn: "",
    nameMm: "",
    programType: "",
    degrees: [],
  });
  const [settings, setSettings] = useState<SettingsDraft>(emptySettings);
  const formRef = useRef<HTMLFormElement>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const identityCheck = checkIdentity(identity, code);
  const { value, errors } = useMemo(
    () => toDraft("new", settings),
    [settings],
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return;
    setShowErrors(true);
    if (!identityCheck.ok || !value) {
      focusFirstError(formRef.current);
      return;
    }
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await createRoute({
        code,
        nameEn: identity.nameEn,
        nameMm: identity.nameMm,
        programType: identity.programType,
        degrees: identity.degrees,
        settings: value.settings, // `active` is dropped: a new route is always inactive
        tags: value.tags,
      });
      if (result.ok) {
        invalidateRoute(queryClient, result.id);
        setSuccessFlashToast(t.created);
        router.push("/routes/" + encodeURIComponent(result.id));
        pendingRef.current = false;
        onClose();
        return;
      }
      if (result.error === "DUPLICATE_CODE") {
        // A create whose answer was lost may have worked: refresh the lists.
        invalidateRoute(queryClient, code);
        setDuplicate(code);
        requestAnimationFrame(() =>
          document.getElementById(prefix + "code")?.focus(),
        );
      } else setFormError(t.invalid);
    } catch {
      invalidateRoute(queryClient, code);
      setFormError(t.failed);
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  return (
    <form
      ref={formRef}
      noValidate
      className="mt-5 flex min-h-0 flex-1 flex-col"
      onSubmit={submit}
    >
      {/* A div scrolls: a fieldset ignores min-height and overflow in flex layouts. */}
      <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pb-4">
        <fieldset disabled={isPending} className="min-w-0 space-y-6">
          <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
            {t.inactiveNote}
          </p>
          <RouteIdentityFields
            draft={identity}
            edit={(patch) => setIdentity({ ...identity, ...patch })}
            errors={identityCheck.errors}
            showErrors={showErrors}
            idPrefix={prefix}
            code={code}
            onCodeChange={(next) => {
              setCode(next);
              setDuplicate(null);
            }}
            codeError={
              duplicate !== null && duplicate === code
                ? t.errors.codeTaken
                : undefined
            }
            codeTakenHref={
              duplicate !== null && duplicate === code
                ? "/routes/" + encodeURIComponent(code)
                : undefined
            }
          />
          <h3 className="border-t pt-5 text-base font-semibold">
            {t.settingsTitle}
          </h3>
          <RouteSettingsFields
            draft={settings}
            edit={(patch) => setSettings({ ...settings, ...patch })}
            errors={errors}
            showErrors={showErrors}
            idPrefix={prefix}
            showActive={false}
          />
        </fieldset>
      </div>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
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
        <Button type="submit" disabled={isPending}>
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {isPending ? t.creating : t.create}
        </Button>
      </DialogFooter>
    </form>
  );
}
