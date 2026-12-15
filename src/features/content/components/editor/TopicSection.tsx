"use client";

import { Controller } from "react-hook-form";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { useLocale } from "@/providers/locale-provider";
import { CONTENT_CATEGORIES } from "../../schemas";
import type { ContentOptions } from "../../types";
import { ContentField, ContentFormSection } from "../ContentFormSection";
import { ContentRoutePicker } from "../ContentRoutePicker";
import type { SectionProps } from "./types";

export function TopicSection({
  control,
  prefix,
  message,
  aria,
  disabled,
  options,
}: SectionProps & { options: ContentOptions | undefined }) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const f = t.fields;
  return (
    <ContentFormSection title={t.sections.topic}>
      <ContentField
        {...aria("category")}
        label={f.category}
        error={message("category")}
      >
        <Controller
          control={control}
          name="category"
          render={({ field }) => (
            <SelectDropdown
              id={prefix + "category"}
              value={field.value ?? ""}
              onValueChange={field.onChange}
              emptyLabel={f.categoryEmpty}
              options={CONTENT_CATEGORIES.map((c) => ({
                value: c,
                label: t.categories[c],
              }))}
              invalid={!!message("category")}
              className="h-8 rounded-lg text-sm"
            />
          )}
        />
      </ContentField>
      <ContentField
        {...aria("universityId")}
        label={f.university}
        error={message("universityId")}
      >
        <Controller
          control={control}
          name="universityId"
          render={({ field }) => (
            <SelectDropdown
              id={prefix + "universityId"}
              value={field.value ?? ""}
              onValueChange={field.onChange}
              emptyLabel={f.universityAny}
              options={(options?.universities ?? []).map((u) => ({
                value: u.id,
                label: u.name,
              }))}
              invalid={!!message("universityId")}
              className="h-8 rounded-lg text-sm"
            />
          )}
        />
      </ContentField>
      <ContentField
        {...aria("routeIds")}
        label={f.routes}
        error={message("routeIds")}
        wide
      >
        <Controller
          control={control}
          name="routeIds"
          render={({ field }) => (
            <ContentRoutePicker
              id={prefix + "routeIds"}
              value={field.value ?? []}
              onChange={field.onChange}
              options={options?.routes}
              disabled={disabled}
              invalid={!!message("routeIds")}
            />
          )}
        />
      </ContentField>
    </ContentFormSection>
  );
}
