"use client";

import { FormField } from "@/common/components/FormField";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import {
  MAX_NAME,
  type ProgramDraft,
  type ProgramErrors,
} from "./program-type-form";

/**
 * Code, names and sort order of a program (26.1). The code is typed once on Add (`onCodeChange`) and
 * shows read-only in the detail modal (no `onCodeChange`). `Active` is edited only in the modal.
 */
export function ProgramTypeFields({
  draft,
  edit,
  errors,
  showErrors,
  idPrefix,
  onCodeChange,
  codeError,
  nameError,
  showActive,
}: {
  draft: ProgramDraft;
  edit: (patch: Partial<ProgramDraft>) => void;
  errors: ProgramErrors;
  showErrors: boolean;
  idPrefix: string;
  onCodeChange?: (code: string) => void;
  /** A server refusal (duplicate code) shown on the code field. */
  codeError?: string;
  /** A server refusal (duplicate name) shown on the English name. */
  nameError?: string;
  showActive: boolean;
}) {
  const t = useLocale().dictionary.programTypes;
  const field = (name: string) => idPrefix + name;
  const shown = (key: keyof ProgramErrors) => {
    const error = showErrors ? errors[key] : undefined;
    return error ? t.errors[error] : undefined;
  };
  const describe = (name: string, error?: string) =>
    error
      ? { "aria-invalid": true, "aria-describedby": `${field(name)}-error` }
      : {};
  const codeMessage = codeError ?? shown("code");
  const nameEnMessage = nameError ?? shown("nameEn");
  const nameMmMessage = shown("nameMm");
  const orderMessage = shown("sortOrder");

  return (
    <div className="space-y-5">
      <FormField id={field("code")} label={t.code} error={codeMessage}>
        <Input
          id={field("code")}
          value={draft.code}
          readOnly={!onCodeChange}
          maxLength={30}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className={onCodeChange ? undefined : "bg-muted"}
          onChange={(event) => onCodeChange?.(event.target.value)}
          {...describe("code", codeMessage)}
        />
        <p className="text-sm text-muted-foreground">
          {onCodeChange ? t.codeHelp : t.codeReadOnlyHelp}
        </p>
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={field("nameEn")} label={t.nameEn} error={nameEnMessage}>
          <Input
            id={field("nameEn")}
            value={draft.nameEn}
            autoComplete="off"
            onChange={(event) => edit({ nameEn: event.target.value })}
            {...describe("nameEn", nameEnMessage)}
          />
        </FormField>
        <FormField id={field("nameMm")} label={t.nameMm} error={nameMmMessage}>
          <Input
            id={field("nameMm")}
            value={draft.nameMm}
            autoComplete="off"
            onChange={(event) => edit({ nameMm: event.target.value })}
            {...describe("nameMm", nameMmMessage)}
          />
        </FormField>
      </div>
      <p className="-mt-3 text-sm text-muted-foreground">
        {t.nameHelp.replace("{max}", String(MAX_NAME))}
      </p>
      <FormField
        id={field("sortOrder")}
        label={t.sortOrder}
        error={orderMessage}
      >
        <Input
          id={field("sortOrder")}
          value={draft.sortOrder}
          inputMode="numeric"
          autoComplete="off"
          className="sm:max-w-40"
          onChange={(event) => edit({ sortOrder: event.target.value })}
          {...describe("sortOrder", orderMessage)}
        />
        <p className="text-sm text-muted-foreground">{t.sortOrderHelp}</p>
      </FormField>
      {showActive && (
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            checked={draft.active}
            onChange={(event) => edit({ active: event.target.checked })}
          />
          <span>
            <span className="font-semibold">{t.active}</span>
            <span className="block text-muted-foreground">{t.activeHelp}</span>
          </span>
        </label>
      )}
    </div>
  );
}
