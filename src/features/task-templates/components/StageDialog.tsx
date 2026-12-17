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
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { pickableStageIcons, stageIcons } from "./stage-icons";
import {
  TEXT_LIMITS,
  titleSchema,
  type StageIcon,
} from "../tree-schema";

export type StageInput = {
  title: { en: string; mm: string };
  icon: StageIcon;
};

/** Adds a staff stage, or edits one's title and icon. The caller runs the action and says whether it worked. */
export function StageDialog({
  initial,
  open,
  onOpenChange,
  onSubmit,
}: {
  /** Set = edit that stage; unset = add a new one. */
  initial?: StageInput;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** true = saved (the dialog closes); false = the caller showed why, and the form stays. */
  onSubmit: (stage: StageInput) => Promise<boolean>;
}) {
  const t = useLocale().dictionary.taskTemplates.stages;
  const editing = initial !== undefined;
  const prefix = useId();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [title, setTitle] = useState(initial?.title ?? { en: "", mm: "" });
  const [icon, setIcon] = useState<StageIcon>(initial?.icon ?? pickableStageIcons[0]);
  const [error, setError] = useState<string | null>(null);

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
      if (await onSubmit({ title: parsed.data, icon })) onOpenChange(false);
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
      <DialogContent closeLabel={t.close} className="max-w-xl">
        <DialogTitle>{editing ? t.editTitle : t.addTitle}</DialogTitle>
        <DialogDescription>
          {editing ? t.editDescription : t.addDescription}
        </DialogDescription>
        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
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
          <fieldset className="space-y-2" disabled={isPending}>
            <legend className="text-sm font-semibold">{t.icon}</legend>
            <div role="radiogroup" className="flex flex-wrap gap-2">
              {pickableStageIcons.map((name) => {
                const Icon = stageIcons[name];
                return (
                  <label
                    key={name}
                    title={t.icons[name]}
                    className={cn(
                      "flex size-11 cursor-pointer items-center justify-center rounded-xl border bg-card text-muted-foreground hover:bg-muted has-[:checked]:border-primary has-[:checked]:bg-primary-tint has-[:checked]:text-primary-hover has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                      isPending && "cursor-default opacity-60",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${prefix}icon`}
                      value={name}
                      checked={icon === name}
                      onChange={() => setIcon(name)}
                      aria-label={t.icons[name]}
                      className="sr-only"
                    />
                    <Icon aria-hidden="true" className="size-5" />
                  </label>
                );
              })}
            </div>
          </fieldset>
          <DialogFooter className="mt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => onOpenChange(false)}
            >
              {t.cancel}
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending && (
                <LoaderCircle className="animate-spin motion-reduce:animate-none" />
              )}
              {editing
                ? isPending
                  ? t.saving
                  : t.save
                : isPending
                  ? t.adding
                  : t.add}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
