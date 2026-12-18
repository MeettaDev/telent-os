"use client";

import {
  useEffect,
  useId,
  useRef,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  ImageIcon,
  LoaderCircle,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { dictionaries } from "@/common/i18n/dictionaries";
import { useLocale } from "@/providers/locale-provider";
import { signTemplateSamples, uploadTemplateSample } from "../actions";
import type { PageGuide } from "../schemas";
import { GUIDE_LIMITS, TEXT_LIMITS, type Guide } from "../tree-schema";

/** 39.1: the guidance editors both dialogs share (Preparation, sides and sample gallery, What we check, While you wait). */

export type Pair = { en: string; mm: string };
export type SampleDraft = {
  id: string;
  label: Pair;
  key?: string;
  /** Preview link only (never saved). */
  url?: string;
  /** An upload is in flight. */
  busy?: boolean;
  /** The last upload's refusal, in words. */
  error?: string;
};
export type CheckDraft = Pair & { id: string };
export type GuideDraft = {
  preparation: Pair;
  /** A slot paper's sides, in slot order (ids = slot ids). Empty on a no-slot paper and on single uploads. */
  sides: SampleDraft[];
  gallery: SampleDraft[];
  waitTips: Pair[];
  /** Section titles (user's ask 2026-12-18); blank = the app's default. */
  checkTitle: Pair;
  waitTitle: Pair;
};

const blank = (p: Pair) => p.en.trim() === "" && p.mm.trim() === "";
/** Myanmar filled with no English: the server refuses it. */
const noEnglish = (p: Pair) => p.en.trim() === "" && p.mm.trim() !== "";

/** The label a new or unnamed side starts with: Front / Back for those ids, else "Side N", in both languages. */
export function defaultSideLabel(id: string, index: number): Pair {
  const en = dictionaries.en.taskTemplates;
  const my = dictionaries.my.taskTemplates;
  if (id === "front" || id === "back")
    return { en: en.labels.slot[id], mm: my.labels.slot[id] };
  return {
    en: en.guide.sideN.replace("{n}", String(index + 1)),
    mm: my.guide.sideN.replace("{n}", String(index + 1)),
  };
}

/** The next unused `${prefix}<n>`, counting every id in `used` (also ones removed in this dialog). */
export function nextId(prefix: string, used: string[]) {
  const nums = used.map((id) => Number(id.slice(prefix.length)));
  return `${prefix}${Math.max(0, ...nums.filter((n) => Number.isInteger(n))) + 1}`;
}

const sample = (
  s: Guide["samples"] extends (infer T)[] | undefined ? T : never,
): SampleDraft => ({
  id: s.id,
  label: { en: s.label.en, mm: s.label.mm ?? "" },
  key: s.image?.key,
});

export function fromGuide(
  guide: PageGuide | null,
  slots: string[] = [],
): GuideDraft {
  const samples = guide?.samples ?? [];
  return {
    preparation: {
      en: guide?.preparation?.en ?? "",
      mm: guide?.preparation?.mm ?? "",
    },
    sides: slots.map((id, index) => {
      const found = samples.find((s) => s.id === id);
      return found ? sample(found) : { id, label: defaultSideLabel(id, index) };
    }),
    gallery: slots.length > 0 ? [] : samples.map(sample),
    waitTips: (guide?.waitTips ?? []).map((tip) => ({
      en: tip.en,
      mm: tip.mm,
    })),
    checkTitle: { en: guide?.checkTitle?.en ?? "", mm: guide?.checkTitle?.mm ?? "" },
    waitTitle: { en: guide?.waitTitle?.en ?? "", mm: guide?.waitTitle?.mm ?? "" },
  };
}

/** The Guide to save (null = none). Blank lines and blank gallery entries are dropped. */
export function buildGuide(d: GuideDraft): Guide | null {
  const list =
    d.sides.length > 0
      ? d.sides
      : d.gallery.filter((s) => s.key || !blank(s.label));
  const guide: Guide = {};
  if (!blank(d.preparation)) guide.preparation = d.preparation;
  if (list.length > 0)
    guide.samples = list.map((s) => ({
      id: s.id,
      label: s.label,
      ...(s.key && { image: { key: s.key } }),
    }));
  const tips = d.waitTips.filter((tip) => !blank(tip));
  if (tips.length > 0) guide.waitTips = tips;
  if (!blank(d.checkTitle)) guide.checkTitle = d.checkTitle;
  if (!blank(d.waitTitle)) guide.waitTitle = d.waitTitle;
  return Object.keys(guide).length > 0 ? guide : null;
}

export const buildChecks = (checks: CheckDraft[]) =>
  checks
    .filter((c) => !blank(c))
    .map((c) => ({ id: c.id, label: { en: c.en, mm: c.mm } }));

/** True when the server would refuse the draft (English missing next to Myanmar, or a sample with no name). */
export function guideHasErrors(d: GuideDraft, checks: CheckDraft[]) {
  const named = (list: SampleDraft[]) =>
    list.some(
      (s) =>
        (s.key || !blank(s.label) || d.sides.length > 0) &&
        s.label.en.trim() === "",
    );
  return (
    noEnglish(d.preparation) ||
    noEnglish(d.checkTitle) ||
    noEnglish(d.waitTitle) ||
    d.waitTips.some(noEnglish) ||
    checks.some(noEnglish) ||
    named(d.sides) ||
    named(d.gallery)
  );
}

/** Same signature before and after = nothing to save (the preview url is not part of it). */
export const guideSignature = (d: GuideDraft, checks: CheckDraft[]) =>
  JSON.stringify([
    d.preparation,
    d.sides.map(({ id, label, key }) => [id, label, key]),
    d.gallery.map(({ id, label, key }) => [id, label, key]),
    d.waitTips,
    checks,
    d.checkTitle,
    d.waitTitle,
  ]);

function PairInputs({
  label,
  value,
  onChange,
  max,
  rows,
  showError,
  placeholder,
}: {
  label: string;
  value: Pair;
  onChange: (next: Pair) => void;
  max: number;
  rows?: number;
  showError: boolean;
  /** Shown in an empty field (the default the app uses). */
  placeholder?: Pair;
}) {
  const t = useLocale().dictionary.taskTemplates.guide;
  const prefix = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(["en", "mm"] as const).map((lang) => {
        const id = `${prefix}${lang}`;
        const error = showError && lang === "en" && value.en.trim() === "";
        const props = {
          id,
          lang: lang === "mm" ? "my" : "en",
          "aria-label": `${label} · ${lang === "en" ? t.english : t.myanmar}`,
          "aria-invalid": error,
          "aria-describedby": error ? `${id}-error` : undefined,
          maxLength: max,
          placeholder: placeholder?.[lang],
          value: value[lang],
          onChange: (event: { target: { value: string } }) =>
            onChange({ ...value, [lang]: event.target.value }),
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
                {t.required}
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

function RowButtons({
  index,
  count,
  name,
  onChange,
}: {
  index: number;
  /** "Side 2", "Check 1"…: the row's own name, so the buttons read apart. */
  name: string;
  count: number;
  onChange: (next: "up" | "down" | "remove") => void;
}) {
  const t = useLocale().dictionary.taskTemplates.guide;
  return (
    <div className="flex shrink-0 flex-col">
      <IconButton
        label={t.moveUp.replace("{name}", name)}
        disabled={index === 0}
        onClick={() => onChange("up")}
      >
        <ArrowUp aria-hidden="true" />
      </IconButton>
      <IconButton
        label={t.moveDown.replace("{name}", name)}
        disabled={index === count - 1}
        onClick={() => onChange("down")}
      >
        <ArrowDown aria-hidden="true" />
      </IconButton>
      <IconButton
        label={t.remove.replace("{name}", name)}
        onClick={() => onChange("remove")}
      >
        <Trash2 aria-hidden="true" />
      </IconButton>
    </div>
  );
}

function reorder<T>(
  list: T[],
  index: number,
  action: "up" | "down" | "remove",
) {
  const next = [...list];
  if (action === "remove") next.splice(index, 1);
  else {
    const to = action === "up" ? index - 1 : index + 1;
    [next[index], next[to]] = [next[to], next[index]];
  }
  return next;
}

export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <h3 className="border-b pb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
        {title}
      </h3>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {children}
    </section>
  );
}

export function PreparationField({
  value,
  onChange,
  showErrors,
}: {
  value: Pair;
  onChange: (next: Pair) => void;
  showErrors: boolean;
}) {
  const t = useLocale().dictionary.taskTemplates.guide;
  return (
    <Section title={t.preparation} hint={t.preparationHint}>
      <PairInputs
        label={t.preparation}
        value={value}
        onChange={onChange}
        max={TEXT_LIMITS.description}
        rows={3}
        showError={showErrors && noEnglish(value)}
      />
    </Section>
  );
}

/** The app's default section titles, in both languages: the placeholders of the title fields. */
export function defaultSectionTitle(which: "check" | "wait"): Pair {
  const key = which === "check" ? "checksTitle" : "waitTitle";
  return {
    en: dictionaries.en.taskTemplates.guide[key],
    mm: dictionaries.my.taskTemplates.guide[key],
  };
}

/** An optional section title (English and Myanmar); empty shows the default to students. */
export function SectionTitleField({
  which,
  value,
  onChange,
  showErrors,
}: {
  which: "check" | "wait";
  value: Pair;
  onChange: (next: Pair) => void;
  showErrors: boolean;
}) {
  const t = useLocale().dictionary.taskTemplates.guide;
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-foreground">
        {t.sectionTitle}
      </p>
      <PairInputs
        label={t.sectionTitle}
        value={value}
        onChange={onChange}
        max={TEXT_LIMITS.title}
        placeholder={defaultSectionTitle(which)}
        showError={showErrors && noEnglish(value)}
      />
    </div>
  );
}

/** A reorderable list of English/Myanmar lines (While you wait, What we check). */
export function LineList<T extends Pair>({
  title,
  hint,
  before,
  items,
  onChange,
  max,
  limit,
  itemLabel,
  addLabel,
  makeNew,
  showErrors,
}: {
  title: string;
  hint: string;
  /** Shown above the lines (the section title field). */
  before?: ReactNode;
  items: T[];
  onChange: (next: T[]) => void;
  max: number;
  limit: number;
  /** "Line {n}"-style name of one row. */
  itemLabel: string;
  addLabel: string;
  makeNew: () => T;
  showErrors: boolean;
}) {
  return (
    <Section title={title} hint={hint}>
      {before}
      <ul className="space-y-3">
        {items.map((item, index) => (
          <li
            key={index}
            className="flex items-start gap-2 rounded-xl border p-3"
          >
            <div className="min-w-0 flex-1">
              <PairInputs
                label={itemLabel.replace("{n}", String(index + 1))}
                value={item}
                max={max}
                rows={2}
                showError={showErrors && noEnglish(item)}
                onChange={(next) =>
                  onChange(
                    items.map((it, i) =>
                      i === index ? { ...it, ...next } : it,
                    ),
                  )
                }
              />
            </div>
            <RowButtons
              index={index}
              count={items.length}
              name={itemLabel.replace("{n}", String(index + 1))}
              onChange={(action) => onChange(reorder(items, index, action))}
            />
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={items.length >= limit}
        onClick={() => onChange([...items, makeNew()])}
      >
        <Plus aria-hidden="true" />
        {addLabel}
      </Button>
    </Section>
  );
}

const IMAGE_TYPES = "image/jpeg,image/png,image/webp";

/** One sample image: preview, Upload / Replace / Remove, and the server's refusal in words. */
function SampleTile({
  sample,
  patch,
  onBroken,
}: {
  sample: SampleDraft;
  patch: (change: Partial<SampleDraft>) => void;
  onBroken: () => void;
}) {
  const t = useLocale().dictionary.taskTemplates.guide;
  const input = useRef<HTMLInputElement>(null);

  async function upload(file: File) {
    patch({ busy: true, error: undefined });
    try {
      const form = new FormData();
      form.append("file", file);
      const result = await uploadTemplateSample(form);
      if (result.ok) patch({ busy: false, key: result.key, url: result.url });
      else
        patch({
          busy: false,
          error:
            result.error === "INVALID"
              ? t.errors[result.reason]
              : t.errors.failed,
        });
    } catch {
      patch({ busy: false, error: t.errors.failed });
    }
  }

  return (
    <div className="w-28 shrink-0 space-y-1.5">
      <div className="flex size-28 items-center justify-center overflow-hidden rounded-lg border border-dashed bg-muted/50 text-muted-foreground">
        {sample.busy ? (
          <LoaderCircle
            aria-label={t.uploading}
            className="size-5 animate-spin motion-reduce:animate-none"
          />
        ) : sample.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed link
          <img
            src={sample.url}
            alt={sample.label.en}
            className="size-full object-cover"
            onError={onBroken}
          />
        ) : (
          <ImageIcon aria-label={t.noImage} className="size-6" />
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
      <div className="flex flex-col items-start">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={sample.busy}
          onClick={() => input.current?.click()}
        >
          {sample.key ? t.replaceImage : t.uploadImage}
        </Button>
        {sample.key && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={sample.busy}
            onClick={() =>
              patch({ key: undefined, url: undefined, error: undefined })
            }
          >
            {t.removeImage}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Signs the preview links of saved sample keys once, and again for a link that stopped loading. */
function useSampleLinks(
  samples: SampleDraft[],
  setSamples: Dispatch<SetStateAction<SampleDraft[]>>,
) {
  const tried = useRef(new Set<string>());
  const sign = async (keys: string[]) => {
    if (keys.length === 0) return;
    try {
      const result = await signTemplateSamples({ keys: keys.slice(0, 20) });
      if (!result.ok) return;
      setSamples((list) =>
        list.map((s) =>
          s.key && result.links[s.key]
            ? { ...s, url: result.links[s.key].url }
            : s,
        ),
      );
    } catch {
      // The tile keeps its placeholder; the image is still saved.
    }
  };
  useEffect(() => {
    const missing = samples.flatMap((s) =>
      s.key && !s.url && !s.busy && !tried.current.has(s.key) ? [s.key] : [],
    );
    missing.forEach((key) => tried.current.add(key));
    void sign(missing);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sign only reads setSamples
  }, [samples]);
  return (key: string) => {
    tried.current.delete(key); // an expired link: sign it again
    void sign([key]);
  };
}

/**
 * Sides of a slot paper (`sides`: names are kept for every slot, each can be removed) or a free sample
 * gallery. Sides add `side-<n>` ids, never reused within the dialog.
 */
export function SampleList({
  sides,
  samples,
  setSamples,
  usedIds,
  showErrors,
}: {
  sides: boolean;
  samples: SampleDraft[];
  setSamples: Dispatch<SetStateAction<SampleDraft[]>>;
  /** Every id the paper had when the dialog opened: new ids skip them (and every id handed out since). */
  usedIds: string[];
  showErrors: boolean;
}) {
  const t = useLocale().dictionary.taskTemplates.guide;
  const rebind = useSampleLinks(samples, setSamples);
  const handed = useRef(new Set<string>());
  const limit = sides ? GUIDE_LIMITS.samples : GUIDE_LIMITS.gallery;
  const prefix = sides ? "side-" : "sample-";
  const itemLabel = sides ? t.sideN : t.sampleN;
  const add = () => {
    // Ids handed out in this dialog are never reused, so a late upload can't land on a re-added row.
    const id = nextId(prefix, [
      ...usedIds,
      ...handed.current,
      ...samples.map((s) => s.id),
    ]);
    handed.current.add(id);
    setSamples((list) => [
      ...list,
      {
        id,
        label: sides ? defaultSideLabel(id, list.length) : { en: "", mm: "" },
      },
    ]);
  };
  return (
    <>
      <ul className="space-y-3">
        {samples.map((s, index) => (
          <li key={s.id} className="rounded-xl border p-3">
            <div className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row">
                <SampleTile
                  sample={s}
                  patch={(change) =>
                    setSamples((list) =>
                      list.map((it) =>
                        it.id === s.id ? { ...it, ...change } : it,
                      ),
                    )
                  }
                  onBroken={() => s.key && rebind(s.key)}
                />
                <div className="min-w-0 flex-1">
                  <PairInputs
                    label={itemLabel.replace("{n}", String(index + 1))}
                    value={s.label}
                    max={TEXT_LIMITS.title}
                    showError={
                      showErrors && (sides || !!s.key || !blank(s.label))
                    }
                    onChange={(label) =>
                      setSamples((list) =>
                        list.map((it) =>
                          it.id === s.id ? { ...it, label } : it,
                        ),
                      )
                    }
                  />
                </div>
              </div>
              <RowButtons
                index={index}
                count={samples.length}
                name={itemLabel.replace("{n}", String(index + 1))}
                onChange={(action) =>
                  setSamples((list) => reorder(list, index, action))
                }
              />
            </div>
            {s.error && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {s.error}
              </p>
            )}
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={samples.length >= limit}
        onClick={add}
      >
        <Plus aria-hidden="true" />
        {sides ? t.addSide : t.addSample}
      </Button>
    </>
  );
}

/** The sample-image warning, shown above any list that takes images. */
export function SampleWarning() {
  const t = useLocale().dictionary.taskTemplates.guide;
  return <p className="text-xs font-semibold text-foreground">{t.warning}</p>;
}
