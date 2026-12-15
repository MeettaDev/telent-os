"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { deleteProgramType, saveProgramType } from "../actions";
import { formatTimestamp } from "../format";
import {
  programName,
  type ProgramTypeDetail,
  type ProgramTypeRow,
} from "../program-types";
import {
  CatalogNotFoundError,
  invalidateProgramTypes,
  universityKeys,
  useProgramType,
} from "../queries";
import { checkProgram, type ProgramDraft } from "./program-type-form";
import { ProgramTypeFields } from "./ProgramTypeFields";
import { ProgramTypeRoutes } from "./ProgramTypeRoutes";

const draftOf = (program: ProgramTypeRow): ProgramDraft => ({
  code: program.code,
  nameEn: program.nameEn,
  nameMm: program.nameMm ?? "",
  sortOrder: program.sortOrder === null ? "" : String(program.sortOrder),
  active: program.active,
});

/** The program detail modal: its fields, its routes (connect, move, remove) and Delete while it has none. */
export function ProgramTypeDialog({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.programTypes;
  const queryClient = useQueryClient();
  const { data, error, refetch, isFetching } = useProgramType(id);
  const busyRef = useRef(false); // one write at a time; no closing while it runs
  const gone = error instanceof CatalogNotFoundError;

  // Deleted in another tab: close and show the list without it.
  useEffect(() => {
    if (!gone) return;
    toast.error(t.gone);
    void invalidateProgramTypes(queryClient);
    onClose();
  }, [gone, onClose, queryClient, t.gone]);

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busyRef.current) onClose();
      }}
    >
      <DialogContent
        closeLabel={t.close}
        className="flex max-h-[calc(100dvh-2rem)] max-w-3xl flex-col overflow-hidden"
      >
        <DialogTitle>
          {data ? programName(data.program, locale) : t.detailTitle}
        </DialogTitle>
        <DialogDescription className={data ? "sr-only" : undefined}>
          {data ? t.detailDescription : t.loadingDescription}
        </DialogDescription>
        <div className="-mx-6 mt-5 min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          {data ? (
            <Body
              data={data}
              busyRef={busyRef}
              onClose={onClose}
              locale={locale}
            />
          ) : error && !gone ? (
            <div role="alert" className="space-y-3">
              <p className="text-sm text-destructive">{t.loadFailed}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                {t.retry}
              </Button>
            </div>
          ) : (
            <DetailSkeleton />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DetailSkeleton() {
  const t = useLocale().dictionary.programTypes;
  return (
    <div aria-busy="true" className="space-y-5">
      <LoadingStatus />
      {[t.code, t.nameEn, t.sortOrder].map((text) => (
        <div key={text} className="space-y-1.5">
          <p className="text-sm font-semibold">{text}</p>
          <SkeletonBlock className="h-10 rounded-xl" />
        </div>
      ))}
      <p className="border-t pt-5 text-base font-semibold">{t.routesTitle}</p>
      <SkeletonBlock className="h-24 rounded-xl" />
    </div>
  );
}

function Body({
  data,
  busyRef,
  onClose,
  locale,
}: {
  data: ProgramTypeDetail;
  busyRef: { current: boolean };
  onClose: () => void;
  locale: "en" | "my";
}) {
  const queryClient = useQueryClient();
  const id = data.program.id;
  const [resetKey, setResetKey] = useState(0);
  // The version an edited form started from. While the form is untouched it follows the data, so a newer
  // version (another tab, or this form's own save) remounts the form with the fresh values.
  const [editedFrom, setEditedFrom] = useState<number | null>(null);

  return (
    <div className="space-y-6">
      <Details
        key={`${resetKey}:${editedFrom ?? data.program.version}`}
        program={data.program}
        onDirty={(dirty) =>
          setEditedFrom(dirty ? (editedFrom ?? data.program.version) : null)
        }
        hasRoutes={data.routes.length > 0}
        busyRef={busyRef}
        onClose={onClose}
        locale={locale}
        routes={
          <div className="border-t pt-5">
            <ProgramTypeRoutes
              program={data.program}
              routes={data.routes}
              candidates={data.candidates}
              busyRef={busyRef}
              onGone={onClose}
            />
          </div>
        }
        onReload={async () => {
          await invalidateProgramTypes(queryClient);
          if (
            queryClient.getQueryState(universityKeys.programType(id))
              ?.status === "error"
          )
            return false;
          setEditedFrom(null);
          setResetKey((key) => key + 1);
          return true;
        }}
      />
    </div>
  );
}

function Details({
  program,
  onDirty,
  hasRoutes,
  busyRef,
  onClose,
  onReload,
  locale,
  routes,
}: {
  routes: React.ReactNode;
  program: ProgramTypeRow;
  /** The form now differs from, or is back at, the values it started from. */
  onDirty: (dirty: boolean) => void;
  hasRoutes: boolean;
  busyRef: { current: boolean };
  onClose: () => void;
  /** Resolves true when the refetch worked and the form was reset. */
  onReload: () => Promise<boolean>;
  locale: "en" | "my";
}) {
  const t = useLocale().dictionary.programTypes;
  const queryClient = useQueryClient();
  const prefix = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<ProgramDraft>(draftOf(program));
  // What the form started from: the version it saves against and the values that mean "untouched".
  const [{ version, initial }] = useState({
    version: program.version,
    initial: JSON.stringify(draftOf(program)),
  });
  // Another tab saved a newer version while the form is edited: ask to reload (an untouched form remounts).
  const outdated = program.version > version;
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [formError, setFormError] = useState("");
  const [duplicateName, setDuplicateName] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteNote, setDeleteNote] = useState("");
  const showStale = stale || outdated;
  const check = checkProgram(draft, false);
  const nameKey = draft.nameEn.trim().toLowerCase();

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busyRef.current) return;
    setShowErrors(true);
    if (!check.ok) {
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus(),
      );
      return;
    }
    busyRef.current = true;
    setIsPending(true);
    setFormError("");
    setStale(false);
    try {
      const result = await saveProgramType({
        id: program.id,
        version,
        nameEn: draft.nameEn,
        nameMm: draft.nameMm,
        sortOrder: check.sortOrder,
        active: draft.active,
      });
      if (result.ok) {
        toast.success(t.saved);
        // The form stays disabled until the new version is loaded, then remounts on it.
        onDirty(false);
        await invalidateProgramTypes(queryClient);
      } else if (result.code === "STALE_VERSION") {
        setStale(true);
      } else if (result.code === "DUPLICATE_NAME") {
        setDuplicateName(nameKey);
      } else if (result.code === "NOT_FOUND") {
        toast.error(t.gone);
        void invalidateProgramTypes(queryClient);
        busyRef.current = false;
        onClose();
        return;
      } else setFormError(t.invalid);
    } catch {
      setFormError(t.failed);
    }
    busyRef.current = false;
    setIsPending(false);
  }

  async function remove() {
    if (busyRef.current) return;
    busyRef.current = true;
    setDeleting(true);
    setDeleteNote("");
    try {
      const result = await deleteProgramType({ id: program.id, version });
      if (result.ok) {
        toast.success(t.deleted);
        busyRef.current = false;
        void invalidateProgramTypes(queryClient);
        onClose();
        return;
      }
      if (result.code === "NOT_FOUND") {
        toast.error(t.gone);
        void invalidateProgramTypes(queryClient);
        busyRef.current = false;
        onClose();
        return;
      }
      setConfirming(false);
      if (result.code === "HAS_ROUTES") setDeleteNote(t.hasRoutesNow);
      else if (result.code === "STALE_VERSION") setStale(true);
      else setDeleteNote(t.deleteFailed);
      // The modal's routes and version are out of date.
      void invalidateProgramTypes(queryClient);
    } catch {
      setConfirming(false);
      setDeleteNote(t.deleteFailed);
    }
    busyRef.current = false;
    setDeleting(false);
  }

  return (
    <>
      <form ref={formRef} noValidate className="space-y-5" onSubmit={submit}>
        <p className="text-sm text-muted-foreground">
          {program.updatedAt
            ? t.lastChanged
                .replace("{name}", program.updatedByName ?? "—")
                .replace("{date}", formatTimestamp(program.updatedAt))
            : t.neverChanged}
        </p>
        <fieldset disabled={isPending} className="min-w-0 space-y-5">
          <ProgramTypeFields
            draft={draft}
            edit={(patch) => {
              const next = { ...draft, ...patch };
              setDraft(next);
              onDirty(JSON.stringify(next) !== initial);
            }}
            errors={check.errors}
            showErrors={showErrors}
            idPrefix={prefix}
            showActive
            nameError={
              duplicateName !== null && duplicateName === nameKey
                ? t.errors.nameTaken
                : undefined
            }
          />
        </fieldset>
        {showStale && (
          <Alert role="alert">
            <AlertDescription className="flex flex-wrap items-center gap-3">
              {reloadFailed ? t.reloadFailed : t.stale}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={reloading}
                onClick={async () => {
                  setReloading(true);
                  setReloadFailed(false);
                  const ok = await onReload();
                  // On success the form remounts without the alert; only a failure stays here.
                  if (!ok) {
                    setReloadFailed(true);
                    setReloading(false);
                  }
                }}
              >
                {t.reload}
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={
              isPending ||
              showStale ||
              (duplicateName !== null && duplicateName === nameKey)
            }
          >
            {isPending && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {isPending ? t.saving : t.save}
          </Button>
        </div>
      </form>
      {routes}
      <div className="space-y-2 border-t pt-5">
        <h3 className="text-base font-semibold">{t.deleteTitle}</h3>
        {hasRoutes ? (
          <p className="text-sm text-muted-foreground">{t.deleteBlocked}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t.deleteHelp}</p>
            <Button
              type="button"
              variant="outline"
              className="text-destructive"
              disabled={isPending || deleting}
              onClick={() => setConfirming(true)}
            >
              {t.delete}
            </Button>
          </>
        )}
        {deleteNote && (
          <p role="alert" className="text-sm text-destructive">
            {deleteNote}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t.deleteConfirmTitle.replace(
          "{name}",
          programName(program, locale),
        )}
        description={t.deleteConfirmDescription}
        cancelLabel={t.cancel}
        confirmLabel={t.delete}
        pendingLabel={t.deleting}
        isPending={deleting}
        onConfirm={remove}
      />
    </>
  );
}
