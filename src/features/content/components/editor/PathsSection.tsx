"use client";

import { Controller, useWatch } from "react-hook-form";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { ContentField, ContentFormSection } from "../ContentFormSection";
import { PATH_LINE_MAX } from "../../schemas";
import { compactInput, type SectionProps } from "./types";


/** 31.1 "Home page": the Paths tick and its two lines. The lines always show and are kept when unticked. */
export function PathsSection({ control, register, message, aria }: SectionProps) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const p = t.editor.paths;
  const ticked = useWatch({ control, name: "showInPaths" }) === true;
  const values = useWatch({ control, name: ["pathBefore", "pathAfter"] });
  const tick = aria("showInPaths");
  const line = (name: "pathBefore" | "pathAfter", label: string, value: string | null | undefined) => (
    <ContentField
      {...aria(name)}
      label={label}
      required={ticked}
      requiredLabel={t.fields.requiredChip}
      error={message(name)}
    >
      {/* No maxLength: it counts UTF-16 units, the limit counts code points; the zod schema answers. */}
      <Input {...aria(name)} className={compactInput} autoComplete="off" {...register(name)} />
      <p aria-hidden="true" className="text-end text-xs tabular-nums text-muted-foreground">
        {p.counter.replace("{n}", String(Array.from(value ?? "").length)).replace("{max}", String(PATH_LINE_MAX))}
      </p>
    </ContentField>
  );
  return (
    <ContentFormSection title={p.section}>
      <div className="min-w-0 space-y-1 lg:col-span-2">
        <Controller
          control={control}
          name="showInPaths"
          render={({ field }) => (
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <Checkbox
                {...tick}
                aria-describedby={tick["aria-describedby"] ?? `${tick.id}-hint`}
                ref={field.ref}
                checked={field.value === true}
                onCheckedChange={(v) => field.onChange(v === true)}
                onBlur={field.onBlur}
              />
              {p.show}
            </label>
          )}
        />
        <p id={`${tick.id}-hint`} className="ps-7 text-xs text-muted-foreground">
          {p.hint}
        </p>
        {message("showInPaths") && (
          <p id={`${tick.id}-error`} className="ps-7 text-xs text-destructive">
            {message("showInPaths")}
          </p>
        )}
      </div>
      {line("pathBefore", p.before, values[0])}
      {line("pathAfter", p.after, values[1])}
    </ContentFormSection>
  );
}
