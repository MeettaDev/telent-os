"use client";

import { useEffect, useId, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { useLocale } from "@/providers/locale-provider";
import { addPaper, updatePaper } from "../actions";
import { draftErrorMessage, useTemplateLabels } from "../labels";
import { taskTemplateKeys } from "../queries";
import type { PageNode } from "../schemas";
import {
  GUIDE_LIMITS,
  TEXT_LIMITS,
  paperFieldsSchema,
  type PaperFields,
} from "../tree-schema";
import {
  AppliesPicker,
  hasEmptyCondition,
  keepDialogWhileListOpen,
  toAppliesInput,
} from "./AppliesPicker";
import { AppliesTo } from "./AppliesTo";
import {
  LineList,
  SectionTitleField,
  PreparationField,
  SampleList,
  SampleWarning,
  Section,
  buildChecks,
  buildGuide,
  fromGuide,
  guideHasErrors,
  guideSignature,
  nextId,
  defaultSideLabel,
  type CheckDraft,
} from "./GuideFields";
import { TemplateText } from "./TemplateText";

const REQUIREMENTS = [
  "required",
  "optional",
  "not_required",
  "pending_decision",
] as const;
const NEW_GROUP = "__new"; // select value only; never saved

const blank = (): PaperFields => ({
  title: { en: "", mm: "" },
  group: null,
  requirement: "required",
  slots: [],
  minimumFiles: 1,
  requiresFreshIssueDate: false,
  reuseEarlierEvidence: false,
});

const toForm = (paper: PageNode["papers"][number]): PaperFields => ({
  title: { ...paper.title },
  group: paper.group,
  requirement: paper.requirement,
  slots: [...paper.slots],
  minimumFiles: paper.minimumFiles,
  requiresFreshIssueDate: paper.requiresFreshIssueDate,
  reuseEarlierEvidence: paper.reuseEarlierEvidence,
});

/** Add a paper to an upload step, or edit one, in the draft. Rules come from `paperFieldsSchema`, the server's. */
export function PaperDialog({
  node,
  paper,
  version,
  groups,
  open,
  onOpenChange,
  onEnsureDraft,
  onSaved,
  onDraftGone,
}: {
  /** The upload step the paper belongs to. */
  node: PageNode;
  /** null = add a new paper. */
  paper: PageNode["papers"][number] | null;
  /** The draft's version, or null while there is no draft (saving then starts it first). */
  version: number | null;
  /** Group keys already used on the page, offered in the select. */
  groups: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEnsureDraft: () => Promise<number | null>;
  /** Called once after a successful save, before the dialog closes; the caller refetches. */
  onSaved: (version: number) => void;
  onDraftGone?: () => void;
}) {
  const t = useLocale().dictionary.taskTemplates.paper;
  const pendingRef = useRef(false);
  // Remount the form on a reloaded draft (version changed), but not when saving starts the draft (null -> number).
  const [formKey, setFormKey] = useState(0);
  const seenVersion = useRef(version);
  useEffect(() => {
    if (seenVersion.current !== null && seenVersion.current !== version)
      setFormKey((k) => k + 1);
    seenVersion.current = version;
  }, [version]);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pendingRef.current) onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={t.close}
        onEscapeKeyDown={keepDialogWhileListOpen}
        className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden"
      >
        <DialogTitle>{paper ? t.editTitle : t.addTitle}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          <TemplateText text={paper?.title ?? node.text.title} />
        </DialogDescription>
        {/* A new version (after Reload) remounts the form on the latest paper. */}
        <PaperForm
          key={formKey}
          node={node}
          paper={paper}
          version={version}
          groups={groups}
          pendingRef={pendingRef}
          onClose={() => onOpenChange(false)}
          onEnsureDraft={onEnsureDraft}
          onSaved={onSaved}
          onDraftGone={onDraftGone}
        />
      </DialogContent>
    </Dialog>
  );
}

function PaperForm({
  node,
  paper,
  version,
  groups,
  pendingRef,
  onClose,
  onEnsureDraft,
  onSaved,
  onDraftGone,
}: {
  node: PageNode;
  paper: PageNode["papers"][number] | null;
  version: number | null;
  groups: string[];
  pendingRef: { current: boolean };
  onClose: () => void;
  onEnsureDraft: () => Promise<number | null>;
  onSaved: (version: number) => void;
  onDraftGone?: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.paper;
  const label = useTemplateLabels();
  const queryClient = useQueryClient();
  const prefix = useId();
  const [isPending, setIsPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [formError, setFormError] = useState("");
  const [initialApplies] = useState(() => toAppliesInput(paper?.applies ?? []));
  const [applies, setApplies] = useState(initialApplies);
  const appliesDirty =
    JSON.stringify(applies) !== JSON.stringify(initialApplies);
  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors, isDirty },
  } = useForm<PaperFields>({
    // Sides are the slots: validate and save with the sides' ids, and a minimum files of at least the floor.
    resolver: (values, context, options) =>
      zodResolver(paperFieldsSchema)(
        {
          ...values,
          slots,
          minimumFiles: Number.isFinite(values.minimumFiles)
            ? Math.max(values.minimumFiles, minimum)
            : values.minimumFiles,
        },
        context,
        options,
      ),
    defaultValues: paper ? toForm(paper) : blank(),
  });
  const group = useWatch({ control, name: "group" });
  const g = dictionary.taskTemplates.guide;
  const [initialGuide] = useState(() => fromGuide(paper?.guide ?? null, paper?.slots ?? []));
  const [initialChecks] = useState<CheckDraft[]>(() =>
    (paper?.preparationChecks ?? []).map((c) => ({ id: c.id, en: c.label.en, mm: c.label.mm })),
  );
  const [guide, setGuide] = useState(initialGuide);
  const [checks, setChecks] = useState(initialChecks);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmSides, setConfirmSides] = useState(false);
  // Adding the first side drops the sample gallery (samples must match slots); the confirm is a step in this dialog.
  // Adding a side raises Minimum files to the new floor (removing one never lowers it).
  const raiseMinimum = (sideCount: number) => {
    if (!(getValues("minimumFiles") >= sideCount))
      setValue("minimumFiles", sideCount, { shouldDirty: true, shouldValidate: true });
  };
  const addFirstSide = () => {
    raiseMinimum(1);
    const id = nextId("side-", [...(paper?.slots ?? []), "side-0"]);
    setGuide((d) => ({ ...d, gallery: [], sides: [{ id, label: defaultSideLabel(id, 0) }] }));
    setConfirmSides(false);
  };
  const guideDirty =
    guideSignature(guide, checks) !== guideSignature(initialGuide, initialChecks);
  const uploading = [...guide.sides, ...guide.gallery].some((s) => s.busy);
  const slotted = guide.sides.length > 0;
  const knownGroups = [
    ...new Set([
      ...Object.keys(dictionary.taskTemplates.labels.group),
      ...groups,
    ]),
  ];
  const selected =
    group === null ? "" : knownGroups.includes(group) ? group : NEW_GROUP;
  const slots = guide.sides.map((side) => side.id);
  const minimum = Math.max(1, slots.length);

  async function onSubmit(values: PaperFields) {
    if (pendingRef.current) return;
    setShowErrors(true);
    if (guideHasErrors(guide, checks)) return;
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const v = version ?? (await onEnsureDraft());
      if (v === null) {
        setFormError(draftErrorMessage("FAILED", dictionary));
      } else {
        // Guide and slots go together whenever the slots change (samples must match them).
        const slotsChanged = values.slots.join("|") !== (paper?.slots ?? []).join("|");
        const fields: PaperFields = {
          ...values,
          ...((!paper || guideDirty || slotsChanged) && { guide: buildGuide(guide) }),
          ...((paper ? guideDirty : checks.length > 0) && { preparationChecks: buildChecks(checks) }),
        };
        // Fields and conditions go in one atomic, version-checked write.
        const result = paper
          ? await updatePaper({
              version: v,
              target: {
                taskKey: node.taskKey,
                stepKey: node.stepKey ?? "",
                code: paper.code,
              },
              paper: fields,
              ...(appliesDirty && { applies }),
            })
          : await addPaper({
              version: v,
              step: { taskKey: node.taskKey, stepKey: node.stepKey ?? "" },
              paper: fields,
              applies,
            });
        if (result.ok) {
          pendingRef.current = false;
          toast.success(paper ? t.saved : t.added);
          onSaved(result.version);
          onClose();
          return;
        }
        if (result.error === "NO_DRAFT") {
          pendingRef.current = false;
          toast.error(draftErrorMessage(result.error, dictionary));
          onDraftGone?.();
          onClose();
          return;
        }
        if (result.error === "STALE_VERSION") setStale(true);
        else if (result.error === "INVALID" && appliesDirty)
          setFormError(t.appliesInvalid);
        else setFormError(draftErrorMessage(result.error, dictionary));
      }
    } catch {
      setFormError(draftErrorMessage("FAILED", dictionary));
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  // The page refetches; a new version remounts this form on the latest paper, which clears the alert.
  async function reload() {
    setReloading(true);
    setReloadFailed(false);
    try {
      await queryClient.refetchQueries(
        { queryKey: taskTemplateKeys.all, type: "active" },
        { throwOnError: true },
      );
    } catch {
      setReloadFailed(true);
    }
    setReloading(false);
  }

  const titleError = (lang: "en" | "mm") => {
    const code = errors.title?.[lang]?.message;
    return code
      ? code === "required"
        ? t.errors.required
        : t.errors.tooLong
      : undefined;
  };
  const groupError = errors.group ? t.errors.key : undefined;
  const filesError = errors.minimumFiles
    ? errors.minimumFiles.message?.startsWith("minimumFiles")
      ? t.errors.minimumFiles.replace("{n}", String(minimum))
      : t.errors.required
    : undefined;

  return (
    <form
      noValidate
      className="mt-5 flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => handleSubmit(onSubmit)(event)}
    >
      <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pb-4">
        <fieldset disabled={isPending} className="min-w-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {(["en", "mm"] as const).map((lang) => {
              const id = `${prefix}${lang}`;
              const error = titleError(lang);
              return (
                <div key={lang} className="min-w-0 space-y-1.5">
                  <label htmlFor={id} className="block text-sm font-semibold">
                    {t.titleField} · {lang === "en" ? t.english : t.myanmar}
                  </label>
                  <Input
                    id={id}
                    lang={lang === "mm" ? "my" : "en"}
                    autoComplete="off"
                    maxLength={TEXT_LIMITS.title}
                    aria-invalid={!!error}
                    aria-describedby={error ? `${id}-error` : undefined}
                    {...register(`title.${lang}`, {
                      onChange: () => setFormError(""),
                    })}
                  />
                  {error && (
                    <p id={`${id}-error`} className="text-sm text-destructive">
                      {error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">{t.myanmarHint}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label
                htmlFor={`${prefix}group`}
                className="block text-sm font-semibold"
              >
                {t.group}
              </label>
              <SelectDropdown
                id={`${prefix}group`}
                value={selected}
                emptyLabel={t.groupNone}
                options={[
                  ...knownGroups.map((key) => ({
                    value: key,
                    label: label.group(key),
                  })),
                  { value: NEW_GROUP, label: t.groupNew },
                ]}
                onValueChange={(next) =>
                  setValue(
                    "group",
                    next === "" ? null : next === NEW_GROUP ? "" : next,
                    { shouldDirty: true, shouldValidate: !!errors.group },
                  )
                }
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <label
                htmlFor={`${prefix}requirement`}
                className="block text-sm font-semibold"
              >
                {t.requirement}
              </label>
              <Controller
                control={control}
                name="requirement"
                render={({ field }) => (
                  <SelectDropdown
                    id={`${prefix}requirement`}
                    value={field.value}
                    onValueChange={field.onChange}
                    options={REQUIREMENTS.map((value) => ({
                      value,
                      label: label.requirement(value),
                    }))}
                  />
                )}
              />
            </div>
          </div>
          {selected === NEW_GROUP && (
            <div className="space-y-1.5">
              <label
                htmlFor={`${prefix}key`}
                className="block text-sm font-semibold"
              >
                {t.groupKey}
              </label>
              <Input
                id={`${prefix}key`}
                autoComplete="off"
                maxLength={100}
                value={group ?? ""}
                aria-invalid={!!groupError}
                aria-describedby={`${prefix}key-hint`}
                onChange={(event) =>
                  setValue("group", event.target.value.trim(), {
                    shouldDirty: true,
                    shouldValidate: !!errors.group,
                  })
                }
              />
              <p
                id={`${prefix}key-hint`}
                className={
                  groupError
                    ? "text-sm text-destructive"
                    : "text-xs text-muted-foreground"
                }
              >
                {groupError ?? t.groupKeyHint}
              </p>
            </div>
          )}
          <div className="max-w-48 space-y-1.5">
            <label
              htmlFor={`${prefix}min`}
              className="block text-sm font-semibold"
            >
              {t.minimumFiles}
            </label>
            <Input
              id={`${prefix}min`}
              type="number"
              inputMode="numeric"
              min={minimum}
              max={50}
              aria-invalid={!!filesError}
              aria-describedby={`${prefix}min-hint`}
              {...register("minimumFiles", { valueAsNumber: true })}
            />
            <p
              id={`${prefix}min-hint`}
              className={
                filesError
                  ? "text-sm text-destructive"
                  : "text-xs text-muted-foreground"
              }
            >
              {filesError ?? t.minimumFilesHint.replace("{n}", String(minimum))}
            </p>
          </div>
          <div className="space-y-2.5">
            {(["requiresFreshIssueDate", "reuseEarlierEvidence"] as const).map(
              (name) => (
                <label
                  key={name}
                  className="flex items-center gap-2.5 text-sm font-semibold"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    {...register(name)}
                  />
                  {t[name]}
                </label>
              ),
            )}
          </div>
          <Section
            title={slotted ? g.sidesTitle : g.galleryTitle}
            hint={slotted ? g.sidesHint : `${g.galleryHint} ${g.sidesHint}`}
          >
            <SampleWarning />
            <SampleList
              sides={slotted}
              samples={slotted ? guide.sides : guide.gallery}
              setSamples={(update) => {
                const key = guide.sides.length > 0 ? "sides" : "gallery";
                const next = typeof update === "function" ? update(guide[key]) : update;
                if (key === "sides") raiseMinimum(next.length);
                setGuide((d) => ({ ...d, [key]: next }));
              }}
              usedIds={slotted ? (paper?.slots ?? []) : (paper?.guide?.samples ?? []).map((x) => x.id)}
              showErrors={showErrors}
            />
            {!slotted && (
              confirmSides ? (
                <Alert role="alert">
                  <AlertDescription className="flex flex-wrap items-center gap-3">
                    {g.addSideWarning}
                    <Button type="button" variant="outline" size="sm" onClick={addFirstSide}>
                      {g.addSideConfirm}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmSides(false)}>
                      {g.cancel}
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    guide.gallery.length > 0 ? setConfirmSides(true) : addFirstSide()
                  }
                >
                  {g.addSide}
                </Button>
              )
            )}
          </Section>
          <PreparationField
            value={guide.preparation}
            onChange={(preparation) => setGuide((d) => ({ ...d, preparation }))}
            showErrors={showErrors}
          />
          <LineList
            title={g.checksTitle}
            hint={`${g.checksHint} ${g.emptyStage}`}
            before={
              <SectionTitleField
                which="check"
                value={guide.checkTitle}
                onChange={(checkTitle) => setGuide((d) => ({ ...d, checkTitle }))}
                showErrors={showErrors}
              />
            }
            items={checks}
            onChange={setChecks}
            max={TEXT_LIMITS.title}
            limit={GUIDE_LIMITS.checks}
            itemLabel={g.checkN}
            addLabel={g.addCheck}
            makeNew={() => ({
              id: nextId("check-", [...initialChecks, ...checks].map((c) => c.id)),
              en: "",
              mm: "",
            })}
            showErrors={showErrors}
          />
          <LineList
            title={g.waitTitle}
            hint={`${g.waitHint} ${g.emptyStage}`}
            before={
              <SectionTitleField
                which="wait"
                value={guide.waitTitle}
                onChange={(waitTitle) => setGuide((d) => ({ ...d, waitTitle }))}
                showErrors={showErrors}
              />
            }
            items={guide.waitTips}
            onChange={(waitTips) => setGuide((d) => ({ ...d, waitTips }))}
            max={TEXT_LIMITS.guidanceLine}
            limit={GUIDE_LIMITS.waitTips}
            itemLabel={g.waitN}
            addLabel={g.addTip}
            makeNew={() => ({ en: "", mm: "" })}
            showErrors={showErrors}
          />
          <section className="space-y-2 border-t pt-4">
            <h3 className="text-base font-semibold">{t.whereTitle}</h3>
            <p className="text-xs text-muted-foreground">{t.whereHint}</p>
            <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
              <p className="text-xs font-semibold text-muted-foreground">
                {t.itemAppliesTo}
              </p>
              <AppliesTo applies={node.applies} />
            </div>
            <AppliesPicker
              value={applies}
              onChange={(next) => {
                setApplies(next);
                setFormError("");
              }}
              disabled={isPending}
              hideEmptySummary
            />
          </section>
        </fieldset>
      </div>
      {stale && (
        <Alert role="alert">
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {reloadFailed
              ? t.reloadFailed
              : draftErrorMessage("STALE_VERSION", dictionary)}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reloading}
              onClick={reload}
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
            stale ||
            uploading ||
            !(isDirty || appliesDirty || guideDirty) ||
            hasEmptyCondition(applies)
          }
        >
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {isPending ? t.saving : paper ? t.save : t.add}
        </Button>
      </DialogFooter>
    </form>
  );
}
