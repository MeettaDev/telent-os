"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, LoaderCircle, Plus, Trash2 } from "lucide-react";
import {
  get,
  useFieldArray,
  useForm,
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
} from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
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
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import { saveText } from "../actions";
import { draftErrorMessage } from "../labels";
import { taskTemplateKeys } from "../queries";
import type { PageNode } from "../schemas";
import {
  GUIDE_LIMITS,
  TEXT_LIMITS, textInputSchema,
  type TextInput,
} from "../tree-schema";
import {
  LineList,
  SectionTitleField,
  PreparationField,
  SampleList,
  SampleWarning,
  Section as GuideSection,
  buildChecks,
  buildGuide,
  fromGuide,
  guideHasErrors,
  guideSignature,
  nextId,
  type CheckDraft,
} from "./GuideFields";
import { TemplateText } from "./TemplateText";

type Pair = { en: string; mm: string };
type FormIn = {
  title: Pair;
  /** null = no description yet (staff adds one). */
  description: Pair | null;
  guidance: Pair[];
};
type PairName = "title" | "description" | `guidance.${number}`;

const toForm = (node: PageNode): FormIn => ({
  title: { ...node.text.title },
  description: node.text.description ? { ...node.text.description } : null,
  guidance: node.text.guidance.map((g) => ({ ...g })),
});

const blank = (p: Pair) => p.en.trim() === "" && p.mm.trim() === "";

/** Blank description and blank points are dropped, then textInputSchema (the server's rules) validates. */
const schema = z
  .custom<FormIn>()
  .transform((v): TextInput => ({
    title: v.title,
    description: v.description && !blank(v.description) ? v.description : null,
    guidance: v.guidance.filter((g) => !blank(g)),
  }))
  .pipe(textInputSchema);

/** Edit the text of an item or sub-item in the draft: English and Myanmar side by side. */
export function TextEditDialog({
  node,
  version,
  open,
  onOpenChange,
  onSaved,
  onDraftGone,
}: {
  node: PageNode;
  version: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once after a successful save, before the dialog closes; the caller refetches. */
  onSaved: (version: number) => void;
  /** The draft was discarded by someone else; the dialog closes right after. */
  onDraftGone?: () => void;
}) {
  const t = useLocale().dictionary.taskTemplates.edit;
  const pendingRef = useRef(false); // sync guard; state is stale inside handlers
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
        <DialogTitle>{t.title}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          <TemplateText text={node.text.title} />
        </DialogDescription>
        {/* A new version (after Reload) remounts the form on the latest text. */}
        <TextForm
          key={version}
          node={node}
          version={version}
          pendingRef={pendingRef}
          onClose={() => onOpenChange(false)}
          onSaved={onSaved}
          onDraftGone={onDraftGone}
        />
      </DialogContent>
    </Dialog>
  );
}

function TextForm({
  node,
  version,
  pendingRef,
  onClose,
  onSaved,
  onDraftGone,
}: {
  node: PageNode;
  version: number;
  pendingRef: { current: boolean };
  onClose: () => void;
  onSaved: (version: number) => void;
  onDraftGone?: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.edit;
  const queryClient = useQueryClient();
  const [isPending, setIsPending] = useState(false);
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [formError, setFormError] = useState("");
  const {
    register,
    control,
    handleSubmit,
    setValue,
    formState: { errors, isDirty },
  } = useForm<FormIn, unknown, TextInput>({
    resolver: zodResolver(schema),
    defaultValues: toForm(node),
  });
  const guidance = useFieldArray({ control, name: "guidance" });
  const g = dictionary.taskTemplates.guide;
  // An upload item takes a guide; a paper step (it has a stage list) also the stage's What we check.
  const hasGuide = node.kind === "upload" && node.stepKey !== null;
  const isPaperStep = hasGuide && node.preparationChecks !== null;
  const [initialGuide] = useState(() => fromGuide(node.guide));
  const [initialChecks] = useState<CheckDraft[]>(() =>
    (node.preparationChecks ?? []).map((c) => ({ id: c.id, en: c.label.en, mm: c.label.mm })),
  );
  const [guide, setGuide] = useState(initialGuide);
  const [checks, setChecks] = useState(initialChecks);
  const [showErrors, setShowErrors] = useState(false);
  const guideDirty =
    hasGuide && guideSignature(guide, checks) !== guideSignature(initialGuide, initialChecks);
  const uploading = guide.gallery.some((x) => x.busy);
  const hasDescription = useWatch({ control, name: "description" }) != null;

  async function onSubmit(values: TextInput) {
    if (pendingRef.current) return;
    setShowErrors(true);
    if (hasGuide && guideHasErrors(guide, checks)) return;
    pendingRef.current = true;
    setIsPending(true);
    setFormError("");
    try {
      const result = await saveText({
        version,
        target: node.stepKey
          ? { taskKey: node.taskKey, stepKey: node.stepKey }
          : { taskKey: node.taskKey },
        text: values,
        ...(guideDirty && {
          guide: buildGuide(guide),
          ...(isPaperStep && { preparationChecks: buildChecks(checks) }),
        }),
      });
      if (result.ok) {
        pendingRef.current = false;
        toast.success(t.saved);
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
      else setFormError(draftErrorMessage(result.error, dictionary));
    } catch {
      setFormError(draftErrorMessage("FAILED", dictionary));
    }
    pendingRef.current = false;
    setIsPending(false);
  }

  // The page refetches; a new version remounts this form on the latest text, which clears the alert.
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

  const pair = (name: PairName, label: string, max: number, rows?: number) => (
    <PairFields
      name={name}
      label={label}
      max={max}
      rows={rows}
      control={control}
      register={register}
      errors={errors}
      onEdit={() => setFormError("")}
    />
  );

  return (
    <form
      noValidate
      className="mt-5 flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => handleSubmit(onSubmit)(event)}
    >
      <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pb-4">
        <fieldset disabled={isPending} className="min-w-0 space-y-4">
          <p className="text-sm text-muted-foreground">
            {t.placeholderHint} {t.myanmarHint}
          </p>
          <Section title={t.titleField}>
            {pair("title", t.titleField, TEXT_LIMITS.title)}
          </Section>
          <Section title={t.descriptionField}>
            {hasDescription ? (
              <>
                {pair(
                  "description",
                  t.descriptionField,
                  TEXT_LIMITS.description,
                  4,
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setValue("description", null, { shouldDirty: true })
                  }
                >
                  <Trash2 aria-hidden="true" />
                  {t.removeDescription}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  setValue(
                    "description",
                    { en: "", mm: "" },
                    { shouldDirty: true },
                  )
                }
              >
                <Plus aria-hidden="true" />
                {t.addDescription}
              </Button>
            )}
          </Section>
          <GuideSection
            title={t.guidanceField}
            hint={hasGuide && !isPaperStep ? `${g.singleChecksHint} ${g.emptyHidden}` : undefined}
          >
            {hasGuide && !isPaperStep && (
              <SectionTitleField
                which="check"
                value={guide.checkTitle}
                onChange={(checkTitle) => setGuide((d) => ({ ...d, checkTitle }))}
                showErrors={showErrors}
              />
            )}
            <ul className="space-y-3">
              {guidance.fields.map((item, index) => {
                const n = String(index + 1);
                return (
                  <li
                    key={item.id}
                    className="flex items-start gap-2 rounded-xl border p-3"
                  >
                    <div className="min-w-0 flex-1">
                      {pair(
                        `guidance.${index}`,
                        t.pointN.replace("{n}", n),
                        TEXT_LIMITS.guidanceLine,
                        2,
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col">
                      <IconButton
                        label={t.moveUp.replace("{n}", n)}
                        disabled={index === 0}
                        onClick={() => guidance.move(index, index - 1)}
                      >
                        <ArrowUp aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        label={t.moveDown.replace("{n}", n)}
                        disabled={index === guidance.fields.length - 1}
                        onClick={() => guidance.move(index, index + 1)}
                      >
                        <ArrowDown aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        label={t.removePoint.replace("{n}", n)}
                        onClick={() => guidance.remove(index)}
                      >
                        <Trash2 aria-hidden="true" />
                      </IconButton>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={guidance.fields.length >= TEXT_LIMITS.guidanceLines}
              onClick={() => guidance.append({ en: "", mm: "" })}
            >
              <Plus aria-hidden="true" />
              {t.addPoint}
            </Button>
          </GuideSection>
          {hasGuide && (
            <>
              {!isPaperStep && (
                <GuideSection title={g.galleryTitle} hint={g.galleryHint}>
                  <SampleWarning />
                  <SampleList
                    sides={false}
                    samples={guide.gallery}
                    setSamples={(update) =>
                      setGuide((d) => ({
                        ...d,
                        gallery: typeof update === "function" ? update(d.gallery) : update,
                      }))
                    }
                    usedIds={(node.guide?.samples ?? []).map((x) => x.id)}
                    showErrors={showErrors}
                  />
                </GuideSection>
              )}
              <PreparationField
                value={guide.preparation}
                onChange={(preparation) => setGuide((d) => ({ ...d, preparation }))}
                showErrors={showErrors}
              />
              {isPaperStep && (
                <LineList
                  title={g.checksTitle}
                  hint={`${g.stageChecksHint} ${g.emptyHidden}`}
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
                  limit={GUIDE_LIMITS.stageChecks}
                  itemLabel={g.checkN}
                  addLabel={g.addCheck}
                  makeNew={() => ({
                    id: nextId("check-", [...initialChecks, ...checks].map((c) => c.id)),
                    en: "",
                    mm: "",
                  })}
                  showErrors={showErrors}
                />
              )}
              <LineList
                title={g.waitTitle}
                hint={`${g.waitHint} ${g.emptyHidden}`}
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
            </>
          )}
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
        <Button type="submit" disabled={isPending || stale || uploading || !(isDirty || guideDirty)}>
          {isPending && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {isPending ? t.saving : t.save}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** English and Myanmar inputs for one text, with a placeholder preview under a field that has {{…}}. */
function PairFields({
  name,
  label,
  max,
  rows,
  control,
  register,
  errors,
  onEdit,
}: {
  name: PairName;
  label: string;
  max: number;
  rows?: number;
  control: Control<FormIn, unknown, TextInput>;
  register: UseFormRegister<FormIn>;
  errors: FieldErrors<FormIn>;
  onEdit: () => void;
}) {
  const t = useLocale().dictionary.taskTemplates.edit;
  const prefix = useId();
  const value = useWatch({ control, name }) as Pair | null | undefined;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(["en", "mm"] as const).map((lang) => {
        const id = `${prefix}${lang}`;
        const code = get(errors, `${name}.${lang}.message`) as
          string | undefined;
        const error = code
          ? code === "required"
            ? t.errors.required
            : t.errors.tooLong
          : undefined;
        const text = value?.[lang] ?? "";
        const props = {
          id,
          lang: lang === "mm" ? "my" : "en",
          "aria-label": `${label} · ${lang === "en" ? t.english : t.myanmar}`,
          "aria-invalid": !!error,
          "aria-describedby": error ? `${id}-error` : undefined,
          maxLength: max,
          ...register(`${name}.${lang}`, { onChange: onEdit }),
        };
        return (
          <div key={lang} className="min-w-0 space-y-1.5">
            <label
              htmlFor={id}
              className="block text-xs font-semibold text-muted-foreground"
            >
              {lang === "en" ? t.english : t.myanmar}
            </label>
            {rows ? (
              <Textarea
                rows={rows}
                className="min-h-16 py-2 text-sm"
                {...props}
              />
            ) : (
              <Input autoComplete="off" {...props} />
            )}
            {error && (
              <p id={`${id}-error`} className="text-sm text-destructive">
                {error}
              </p>
            )}
            {/\{\{\w+\}\}/.test(text) && (
              <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm leading-6 wrap-anywhere">
                <span className="me-2 text-xs font-semibold text-muted-foreground">
                  {t.preview}
                </span>
                <TemplateText text={{ en: text, mm: text }} />
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={label}
      title={label}
      disabled={disabled}
      className="size-8 rounded-lg p-0"
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="border-b pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}
