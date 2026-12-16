"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import {
  AppliesPicker,
  hasEmptyCondition,
  keepDialogWhileListOpen,
  type AppliesInput,
} from "./AppliesPicker";
import { useTemplateLabels } from "../labels";
import {
  NEW_KINDS,
  TEXT_LIMITS,
  newActorSchema,
  titleSchema,
  type NewKind,
} from "../tree-schema";

export type NewNode = {
  kind: NewKind;
  actor: (typeof newActorSchema.options)[number];
  required: boolean;
  title: { en: string; mm: string };
  /** Items only: where it is used ([] = all students). Sub-items follow their item. */
  applies?: AppliesInput;
};

/** Adds an item (to a stage) or a sub-item (to an item). The caller runs the action and says whether it worked. */
export function AddNodeDialog({
  mode,
  parentTitle,
  open,
  onOpenChange,
  onSubmit,
}: {
  mode: "item" | "subItem";
  /** The stage's or item's name, shown under the title. */
  parentTitle: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** true = added (the dialog closes); false = the caller showed why, and the form stays. */
  onSubmit: (node: NewNode) => Promise<boolean>;
}) {
  const t = useLocale().dictionary.taskTemplates.add;
  const label = useTemplateLabels();
  const prefix = useId();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [kind, setKind] = useState<NewKind>("information");
  const [actor, setActor] = useState<NewNode["actor"]>("student");
  const [required, setRequired] = useState(true);
  const [title, setTitle] = useState({ en: "", mm: "" });
  const [error, setError] = useState<string | null>(null);
  const [applies, setApplies] = useState<AppliesInput>([]);
  const appliesLabel = useLocale().dictionary.taskTemplates.applies;
  // An information item has nothing to do, so it is never required (35.4).
  const information = kind === "information";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const parsed = titleSchema.safeParse(title);
    if (!parsed.success) {
      setError(title.en.trim() === "" ? t.errors.required : t.errors.tooLong);
      return;
    }
    setError(null);
    pending.current = true;
    setIsPending(true);
    try {
      const ok = await onSubmit({
        kind,
        actor: kind === "external_milestone" ? actor : "student",
        required: !information && required,
        title: parsed.data,
        ...(mode === "item" && { applies }),
      });
      if (ok) onOpenChange(false);
    } finally {
      pending.current = false;
      setIsPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending.current) onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={t.close}
        className="max-w-xl"
        onEscapeKeyDown={keepDialogWhileListOpen}
      >
        <DialogTitle>
          {mode === "item" ? t.itemTitle : t.subItemTitle}
        </DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {(mode === "item" ? t.itemDescription : t.subItemDescription).replace(
            "{parent}",
            () => parentTitle,
          )}
        </DialogDescription>
        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor={`${prefix}kind`}
                className="block text-xs font-semibold text-muted-foreground"
              >
                {t.kind}
              </label>
              <SelectDropdown
                id={`${prefix}kind`}
                value={kind}
                onValueChange={(v) => setKind(v as NewKind)}
                options={NEW_KINDS.map((k) => ({
                  value: k,
                  label:
                    k === "external_milestone" ? t.milestone : label.kind(k),
                }))}
              />
            </div>
            {kind === "external_milestone" && (
              <div className="space-y-1.5">
                <label
                  htmlFor={`${prefix}actor`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  {t.actor}
                </label>
                <SelectDropdown
                  id={`${prefix}actor`}
                  value={actor}
                  onValueChange={(v) => setActor(v as NewNode["actor"])}
                  options={newActorSchema.options.map((a) => ({
                    value: a,
                    label: label.actor(a),
                  }))}
                />
              </div>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {(["en", "mm"] as const).map((lang) => {
              const id = `${prefix}${lang}`;
              const invalid = lang === "en" && error !== null;
              return (
                <div key={lang} className="min-w-0 space-y-1.5">
                  <label
                    htmlFor={id}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    {t.titleField} · {lang === "en" ? t.english : t.myanmar}
                  </label>
                  <Input
                    id={id}
                    lang={lang === "mm" ? "my" : "en"}
                    autoComplete="off"
                    maxLength={TEXT_LIMITS.title}
                    value={title[lang]}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? `${id}-error` : undefined}
                    onChange={(e) =>
                      setTitle((prev) => ({ ...prev, [lang]: e.target.value }))
                    }
                  />
                  {invalid && (
                    <p id={`${id}-error`} className="text-sm text-destructive">
                      {error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">{t.myanmarHint}</p>
          <div className="space-y-1">
            <label
              className={cn(
                "flex items-center gap-2.5 text-sm font-medium",
                information && "text-muted-foreground",
              )}
            >
              <input
                type="checkbox"
                checked={!information && required}
                disabled={information}
                aria-describedby={information ? `${prefix}required-hint` : undefined}
                onChange={(e) => setRequired(e.target.checked)}
                className="size-4 accent-primary"
              />
              {t.required}
            </label>
            {information && (
              <p
                id={`${prefix}required-hint`}
                className="ps-6.5 text-xs text-muted-foreground"
              >
                {t.requiredInformationHint}
              </p>
            )}
          </div>
          {mode === "item" && (
            <fieldset className="space-y-2" disabled={isPending}>
              <legend className="text-sm font-semibold">
                {appliesLabel.title}
              </legend>
              <AppliesPicker
                value={applies}
                onChange={setApplies}
                disabled={isPending}
              />
            </fieldset>
          )}
          <DialogFooter className="mt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => onOpenChange(false)}
            >
              {t.cancel}
            </Button>
            <Button
              type="submit"
              disabled={isPending || hasEmptyCondition(applies)}
            >
              {isPending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {isPending ? t.adding : t.add}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
