"use client";

import { Controller } from "react-hook-form";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { ContentField, ContentFormSection } from "../ContentFormSection";
import { compactInput, type SectionProps } from "./types";

export function ConsentSection({
  control,
  register,
  message,
  aria,
  studentNamed,
  today,
}: SectionProps & { studentNamed: boolean; today: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const f = t.fields;
  return (
    <ContentFormSection title={t.sections.consent}>
      <ContentField
        {...aria("studentShown")}
        label={f.studentShown}
        hint={f.studentHint}
        error={message("studentShown")}
      >
        <Input
          {...aria("studentShown")}
          className={compactInput}
          autoComplete="off"
          maxLength={80}
          {...register("studentShown")}
        />
      </ContentField>
      <ContentField
        {...aria("consentSignedOn")}
        label={f.consentOn}
        required={studentNamed}
        requiredLabel={f.requiredToPublish}
        error={message("consentSignedOn")}
      >
        <Controller
          control={control}
          name="consentSignedOn"
          render={({ field }) => (
            <DatePicker
              {...aria("consentSignedOn")}
              ref={field.ref}
              value={field.value ?? ""}
              onChange={field.onChange}
              onBlur={field.onBlur}
              label={f.consentOn}
              locale="en-GB"
              placeholder={f.pickDate}
              clearLabel={f.clearDate}
              getMaxDate={() => today}
              className="h-8 rounded-lg text-sm"
            />
          )}
        />
      </ContentField>
    </ContentFormSection>
  );
}
