"use client";

import { Controller } from "react-hook-form";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import type { DeadlineStatus } from "../../deadline-status";
import { ContentField, ContentFormSection } from "../ContentFormSection";
import { compactInput, type SectionProps } from "./types";

export function TrustSection({
  control,
  register,
  prefix,
  message,
  aria,
  needsSource,
  publishedRow,
  opensOn,
  siteStatus,
}: SectionProps & {
  needsSource: boolean;
  publishedRow: string;
  opensOn: string | null | undefined;
  siteStatus: DeadlineStatus | null;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const f = t.fields;
  return (
    <ContentFormSection title={t.sections.trust}>
      <ContentField
        {...aria("sourceUrl")}
        label={f.source}
        required={needsSource}
        requiredLabel={f.requiredChip}
        error={message("sourceUrl")}
      >
        <Input
          {...aria("sourceUrl")}
          type="url"
          className={compactInput}
          autoComplete="off"
          maxLength={500}
          placeholder="https://"
          {...register("sourceUrl")}
        />
      </ContentField>
      <ContentField id={prefix + "published"} label={f.published}>
        <p
          id={prefix + "published"}
          className="flex min-h-8 items-center text-sm text-muted-foreground"
        >
          {publishedRow}
        </p>
      </ContentField>
      <ContentField
        {...aria("applicationsOpenOn")}
        label={f.applicationsOpen}
        error={message("applicationsOpenOn")}
      >
        <Controller
          control={control}
          name="applicationsOpenOn"
          render={({ field }) => (
            <DatePicker
              {...aria("applicationsOpenOn")}
              ref={field.ref}
              value={field.value ?? ""}
              onChange={field.onChange}
              onBlur={field.onBlur}
              label={f.applicationsOpen}
              locale="en-GB"
              placeholder={f.pickDate}
              clearLabel={f.clearDate}
              className="h-8 rounded-lg text-sm"
            />
          )}
        />
      </ContentField>
      <ContentField
        {...aria("deadlineOn")}
        label={f.deadline}
        hint={`${f.deadlineStatus}: ${siteStatus ? t.deadlineStatus[siteStatus] : "—"}`}
        error={message("deadlineOn")}
      >
        <Controller
          control={control}
          name="deadlineOn"
          render={({ field }) => (
            <DatePicker
              {...aria("deadlineOn")}
              ref={field.ref}
              value={field.value ?? ""}
              onChange={field.onChange}
              onBlur={field.onBlur}
              label={f.deadline}
              locale="en-GB"
              placeholder={f.pickDate}
              clearLabel={f.clearDate}
              getMinDate={opensOn ? () => opensOn : undefined}
              className="h-8 rounded-lg text-sm"
            />
          )}
        />
      </ContentField>
    </ContentFormSection>
  );
}
