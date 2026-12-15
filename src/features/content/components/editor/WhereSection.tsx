"use client";

import { Controller } from "react-hook-form";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { DatePicker } from "@/components/ui/date-picker";
import { useLocale } from "@/providers/locale-provider";
import { CheckboxGroup } from "@/features/universities/components/CheckboxGroup";
import { CONTENT_CTAS, CONTENT_GOALS } from "../../schemas";
import { ContentField, ContentFormSection } from "../ContentFormSection";
import type { SectionProps } from "./types";

export function WhereSection({
  control,
  prefix,
  message,
  aria,
}: SectionProps) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const f = t.fields;
  return (
    <ContentFormSection title={t.sections.where}>
      <div className="min-w-0 [&_fieldset>div>span]:text-xs">
        <Controller
          control={control}
          name="showForGoals"
          render={({ field }) => (
            <CheckboxGroup
              legend={f.goals}
              options={CONTENT_GOALS.map((g) => ({
                code: g,
                label: t.goals[g],
              }))}
              value={field.value ?? []}
              onChange={(next) => field.onChange(next)}
            />
          )}
        />
      </div>
      <div className="space-y-3">
        <ContentField
          {...aria("cta")}
          label={f.cta}
          required
          requiredLabel={f.requiredToPublish}
          error={message("cta")}
        >
          <Controller
            control={control}
            name="cta"
            render={({ field }) => (
              <SelectDropdown
                id={prefix + "cta"}
                value={field.value ?? ""}
                onValueChange={(v) => field.onChange(v || null)}
                emptyLabel={f.ctaEmpty}
                options={CONTENT_CTAS.map((c) => ({
                  value: c,
                  label: t.ctas[c],
                }))}
                invalid={!!message("cta")}
                className="h-8 rounded-lg text-sm"
              />
            )}
          />
        </ContentField>
        <ContentField
          {...aria("featuredUntil")}
          label={f.featuredUntil}
          hint={f.featuredHint}
          error={message("featuredUntil")}
        >
          <Controller
            control={control}
            name="featuredUntil"
            render={({ field }) => (
              <DatePicker
                {...aria("featuredUntil")}
                ref={field.ref}
                value={field.value ?? ""}
                onChange={field.onChange}
                onBlur={field.onBlur}
                label={f.featuredUntil}
                locale="en-GB"
                placeholder={f.pickDate}
                clearLabel={f.clearDate}
                className="h-8 rounded-lg text-sm"
              />
            )}
          />
        </ContentField>
      </div>
    </ContentFormSection>
  );
}
