"use client";

import { useRef } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { FormField } from "@/common/components/FormField";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import {
  educationOptions,
  fieldCodes,
  goalCodes,
  highSchoolGradeCodes,
  universityGradeCodes,
} from "@/shared/matching/answer-codes";
import type { RouteTagInput } from "../catalog-schemas";
import { label } from "../format";
import { CheckboxGroup } from "./CheckboxGroup";
import {
  MAX_TAGS,
  type SettingsDraft,
  type SettingsErrors,
  type TagRow,
} from "./route-form";

const tones = ["green", "grey", "amber"] as const;

/**
 * The 17.2 settings fields (levels, TOPIK, boosts, grades, sort order, tags), shared by the
 * route edit form and the Add route dialog. The Active switch shows only on the edit form.
 */
export function RouteSettingsFields({
  draft,
  edit,
  errors,
  showErrors,
  idPrefix,
  showActive,
}: {
  draft: SettingsDraft;
  edit: (patch: Partial<SettingsDraft>) => void;
  errors: SettingsErrors;
  showErrors: boolean;
  idPrefix: string;
  showActive: boolean;
}) {
  const t = useLocale().dictionary.universityWorkspace;
  const s = t.routeSettings;
  // Row keys stay unique when a row is removed and another added.
  const nextKey = useRef(Math.max(-1, ...draft.tags.map((tag) => tag.key)) + 1);
  const field = (name: string) => idPrefix + name;
  const topikError = showErrors && errors.minTopik ? s.errors.topik : undefined;
  const orderError =
    showErrors && errors.sortOrder ? s.errors.sortOrder : undefined;
  const describe = (name: string, error?: string) =>
    error
      ? { "aria-invalid": true, "aria-describedby": `${field(name)}-error` }
      : {};
  const editTag = (index: number, patch: Partial<TagRow>) =>
    edit({
      tags: draft.tags.map((tag, i) =>
        i === index ? { ...tag, ...patch } : tag,
      ),
    });
  const moveTag = (index: number, by: -1 | 1) => {
    const tags = [...draft.tags];
    [tags[index], tags[index + by]] = [tags[index + by], tags[index]];
    edit({ tags });
  };

  return (
    <div className="space-y-6">
      {showActive && (
      <label className="flex items-start gap-2.5 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={draft.active}
          onChange={(event) => edit({ active: event.target.checked })}
        />
        <span>
          <span className="font-semibold">{s.active}</span>
          <span className="block text-muted-foreground">
            {s.activeHelp}
          </span>
        </span>
      </label>
      )}
      <CheckboxGroup
        legend={s.educationLevelsLabel}
        options={educationOptions.map((code) => ({
          code,
          label: label(t.educationLevels, code),
        }))}
        value={draft.educationLevels}
        onChange={(educationLevels) => edit({ educationLevels })}
      />
      <FormField
        id={field("topik")}
        label={s.minTopik}
        error={topikError}
      >
        <Input
          id={field("topik")}
          inputMode="decimal"
          autoComplete="off"
          value={draft.minTopik}
          onChange={(event) => edit({ minTopik: event.target.value })}
          {...describe("topik", topikError)}
        />
        <p className="text-sm text-muted-foreground">
          {s.minTopikHelp}
        </p>
      </FormField>
      <CheckboxGroup
        legend={s.boostGoals}
        help={s.boostHelp}
        options={goalCodes.map((code) => ({
          code,
          label: label(t.goals, code),
        }))}
        value={draft.boostGoals}
        onChange={(boostGoals) => edit({ boostGoals })}
      />
      <CheckboxGroup
        legend={s.boostFields}
        options={fieldCodes.map((code) => ({
          code,
          label: label(t.fields, code),
        }))}
        value={draft.boostFields}
        onChange={(boostFields) => edit({ boostFields })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            ["minGradeHs", s.minGradeHs, highSchoolGradeCodes],
            ["minGradeUni", s.minGradeUni, universityGradeCodes],
          ] as const
        ).map(([name, text, codes]) => (
          <FormField key={name} id={field(name)} label={text}>
            <SelectDropdown
              id={field(name)}
              value={draft[name]}
              onValueChange={(value) => edit({ [name]: value })}
              emptyLabel={s.none}
              options={codes
                .filter((code) => code !== "unk")
                .map((code) => ({
                  value: code,
                  label: label(t.grades, code),
                }))}
            />
          </FormField>
        ))}
      </div>
      <FormField
        id={field("order")}
        label={s.sortOrder}
        error={orderError}
      >
        <Input
          id={field("order")}
          inputMode="numeric"
          autoComplete="off"
          value={draft.sortOrder}
          onChange={(event) => edit({ sortOrder: event.target.value })}
          {...describe("order", orderError)}
        />
        <p className="text-sm text-muted-foreground">
          {s.sortOrderHelp}
        </p>
      </FormField>
      <fieldset className="min-w-0 space-y-3">
        <legend className="text-sm font-semibold">{s.tagsTitle}</legend>
        <p className="text-sm text-muted-foreground">{s.tagsHelp}</p>
        {draft.tags.length === 0 && (
          <p className="text-sm text-muted-foreground">{s.tagsEmpty}</p>
        )}
        {draft.tags.map((tag, index) => (
          <div
            key={tag.key}
            className="space-y-3 rounded-xl border bg-card p-3"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["labelEn", "en", s.tagLabelEn],
                  ["labelMm", "mm", s.tagLabelMm],
                ] as const
              ).map(([name, lang, text]) => {
                const id = field(`tag${tag.key}${lang}`);
                const error =
                  showErrors && errors.tags[index]?.[lang]
                    ? s.errors.tagLabel
                    : undefined;
                return (
                  <FormField
                    key={name}
                    id={id}
                    label={text}
                    error={error}
                  >
                    <Input
                      id={id}
                      maxLength={60}
                      autoComplete="off"
                      value={tag[name]}
                      onChange={(event) =>
                        editTag(index, { [name]: event.target.value })
                      }
                      {...describe(`tag${tag.key}${lang}`, error)}
                    />
                  </FormField>
                );
              })}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <FormField id={field(`tone${tag.key}`)} label={s.tagTone}>
                <SelectDropdown
                  id={field(`tone${tag.key}`)}
                  value={tag.tone}
                  onValueChange={(value) =>
                    editTag(index, {
                      tone: value as RouteTagInput["tone"],
                    })
                  }
                  options={tones.map((tone) => ({
                    value: tone,
                    label: s.tones[tone],
                  }))}
                />
              </FormField>
              <div className="flex gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={s.moveUp.replace(
                    "{n}",
                    String(index + 1),
                  )}
                  disabled={index === 0}
                  onClick={() => moveTag(index, -1)}
                >
                  <ChevronUp aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={s.moveDown.replace(
                    "{n}",
                    String(index + 1),
                  )}
                  disabled={index === draft.tags.length - 1}
                  onClick={() => moveTag(index, 1)}
                >
                  <ChevronDown aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={s.removeTag.replace(
                    "{n}",
                    String(index + 1),
                  )}
                  onClick={() =>
                    edit({
                      tags: draft.tags.filter((_, i) => i !== index),
                    })
                  }
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={draft.tags.length >= MAX_TAGS}
          onClick={() =>
            edit({
              tags: [
                ...draft.tags,
                {
                  key: nextKey.current++,
                  labelEn: "",
                  labelMm: "",
                  tone: "grey",
                },
              ],
            })
          }
        >
          <Plus aria-hidden="true" />
          {s.addTag}
        </Button>
      </fieldset>
    </div>
  );
}
