"use client";

import { Controller, useWatch } from "react-hook-form";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/providers/locale-provider";
import { hasAutoThumbnail } from "../../publish-rules";
import { CONTENT_LANGUAGES } from "../../schemas";
import { ContentCoverField } from "../ContentCoverField";
import { ContentField, ContentFormSection } from "../ContentFormSection";
import { VideoLinkPreview } from "./VideoLinkPreview";
import { compactInput, type SectionProps } from "./types";

export function BasicsSection({
  control,
  register,
  prefix,
  message,
  aria,
  disabled,
  post,
  coverKey,
  coverUrl,
  onCoverBusyChange,
  onCoverUploaded,
}: SectionProps & {
  post: boolean;
  coverKey: string | null;
  coverUrl: string | null;
  onCoverBusyChange: (busy: boolean) => void;
  onCoverUploaded: (image: { key: string; url: string }) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const f = t.fields;
  // Same rule as publishProblems: posts, and videos or shorts whose link gives no thumbnail (not YouTube).
  const link = useWatch({ control, name: "videoUrl" })?.trim() || null;
  const coverRequired = post || (link !== null && !hasAutoThumbnail(link));
  return (
    <ContentFormSection title={t.sections.basics}>
      <ContentField
        {...aria("title")}
        label={f.title}
        error={message("title")}
      >
        <Input
          {...aria("title")}
          className={compactInput}
          autoComplete="off"
          maxLength={140}
          {...register("title")}
        />
      </ContentField>
      <ContentField
        {...aria("language")}
        label={f.language}
        error={message("language")}
      >
        <Controller
          control={control}
          name="language"
          render={({ field }) => (
            <SelectDropdown
              id={prefix + "language"}
              value={field.value ?? ""}
              onValueChange={field.onChange}
              options={CONTENT_LANGUAGES.map((l) => ({
                value: l,
                label: t.languages[l],
              }))}
              invalid={!!message("language")}
              className="h-8 rounded-lg text-sm"
            />
          )}
        />
      </ContentField>
      <ContentField
        {...aria("summary")}
        label={f.summary}
        hint={f.summaryHint}
        error={message("summary")}
        wide
      >
        <Textarea
          {...aria("summary")}
          rows={2}
          maxLength={300}
          className="min-h-16 rounded-lg px-3 py-1.5 text-sm"
          {...register("summary")}
        />
      </ContentField>
      <ContentField
        {...aria("coverKey")}
        label={f.cover}
        required={coverRequired}
        requiredLabel={f.requiredToPublish}
        error={message("coverKey")}
      >
        <ContentCoverField
          id={prefix + "coverKey"}
          coverKey={coverKey}
          coverUrl={coverUrl}
          invalid={!!message("coverKey")}
          describedBy={
            message("coverKey") ? `${prefix}coverKey-error` : undefined
          }
          disabled={disabled}
          onBusyChange={onCoverBusyChange}
          onUploaded={onCoverUploaded}
        />
      </ContentField>
      {!post && (
        <>
          <ContentField
            {...aria("videoUrl")}
            label={f.videoUrl}
            hint={f.videoUrlHint}
            required
            requiredLabel={f.requiredToPublish}
            error={message("videoUrl")}
          >
            <Input
              {...aria("videoUrl")}
              type="url"
              className={compactInput}
              autoComplete="off"
              maxLength={500}
              placeholder="https://"
              {...register("videoUrl")}
            />
            <VideoLinkPreview control={control} />
          </ContentField>
          <ContentField
            {...aria("videoMinutes")}
            label={f.videoMinutes}
            error={message("videoMinutes")}
          >
            <Input
              {...aria("videoMinutes")}
              inputMode="numeric"
              className={compactInput}
              autoComplete="off"
              maxLength={3}
              {...register("videoMinutes", {
                setValueAs: (v) =>
                  v === "" || v === null || v === undefined
                    ? null
                    : Number(v),
              })}
            />
          </ContentField>
        </>
      )}
    </ContentFormSection>
  );
}
