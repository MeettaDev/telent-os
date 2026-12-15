"use client";

import { useLocale } from "@/providers/locale-provider";
import { ContentBodyEditor } from "../ContentBodyEditor";
import { ContentField, ContentFormSection } from "../ContentFormSection";
import type { SectionProps } from "./types";

/** Posts only. `bodyKey` remounts the editor after a kind switch clears the body. */
export function BodySection({
  prefix,
  message,
  aria,
  disabled,
  bodyKey,
  value,
  onChange,
  onBusyChange,
}: SectionProps & {
  bodyKey: number;
  value: unknown;
  onChange: (json: unknown) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  return (
    <ContentFormSection title={t.sections.body} className="lg:grid-cols-1">
      <ContentField
        {...aria("body")}
        label={t.fields.body}
        required
        requiredLabel={t.fields.requiredToPublish}
        error={message("body")}
      >
        <ContentBodyEditor
          key={bodyKey}
          id={prefix + "body"}
          value={value}
          onChange={onChange}
          onBusyChange={onBusyChange}
          disabled={disabled}
          invalid={!!message("body")}
          describedBy={message("body") ? `${prefix}body-error` : undefined}
        />
      </ContentField>
    </ContentFormSection>
  );
}
