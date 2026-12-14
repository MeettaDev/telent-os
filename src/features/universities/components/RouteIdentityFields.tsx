"use client";

import Link from "next/link";
import { FormField } from "@/common/components/FormField";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { degreeCodes } from "../catalog-schemas";
import { programName } from "../program-types";
import { label } from "../format";
import { CheckboxGroup } from "./CheckboxGroup";
import {
  MAX_NAME,
  type IdentityDraft,
  type IdentityErrors,
} from "./route-form";

/**
 * Code, names, program and degrees (25.1, 26.1). The code is typed once on Add (`onCodeChange`)
 * and shows read-only on the edit form (no `onCodeChange`).
 */
export function RouteIdentityFields({
  draft,
  edit,
  errors,
  showErrors,
  idPrefix,
  code,
  onCodeChange,
  codeError,
  codeTakenHref,
  program,
  stacked = false,
}: {
  draft: IdentityDraft;
  edit: (patch: Partial<IdentityDraft>) => void;
  errors: IdentityErrors;
  showErrors: boolean;
  idPrefix: string;
  code: string;
  onCodeChange?: (code: string) => void;
  /** A server refusal (duplicate code) shown on the code field. */
  codeError?: string;
  /** The existing route that holds the typed code, shown as a link under the error. */
  codeTakenHref?: string;
  /** The route's program, shown read-only (null = none). Leave out on Add: a new route has none. */
  program?: { nameEn: string; nameMm: string | null } | null;
  /** One column (the narrow edit card); two columns in the wide Add dialog. */
  stacked?: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.universityWorkspace;
  const e = t.routeEditor;
  const field = (name: string) => idPrefix + name;
  const shown = (key: keyof IdentityErrors) => {
    const error = showErrors ? errors[key] : undefined;
    return error ? e.errors[error] : undefined;
  };
  const describe = (name: string, error?: string) =>
    error
      ? { "aria-invalid": true, "aria-describedby": `${field(name)}-error` }
      : {};
  const codeMessage = codeError ?? shown("code");
  const nameEnError = shown("nameEn");
  const nameMmError = shown("nameMm");
  const degreesError = shown("degrees");

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <FormField id={field("code")} label={e.code} error={codeMessage}>
          <Input
            id={field("code")}
            value={code}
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
            {onCodeChange ? e.codeHelp : e.codeReadOnlyHelp}
          </p>
        </FormField>
        {codeTakenHref && (
          <Link
            href={codeTakenHref}
            className="text-sm font-semibold text-primary-hover hover:underline"
          >
            {e.codeTakenOpen.replace("{code}", code)}
          </Link>
        )}
      </div>
      <div className={stacked ? "grid gap-4" : "grid gap-4 sm:grid-cols-2"}>
        <FormField id={field("nameEn")} label={e.nameEn} error={nameEnError}>
          <Input
            id={field("nameEn")}
            value={draft.nameEn}
            autoComplete="off"
            onChange={(event) => edit({ nameEn: event.target.value })}
            {...describe("nameEn", nameEnError)}
          />
        </FormField>
        <FormField id={field("nameMm")} label={e.nameMm} error={nameMmError}>
          <Input
            id={field("nameMm")}
            value={draft.nameMm}
            autoComplete="off"
            onChange={(event) => edit({ nameMm: event.target.value })}
            {...describe("nameMm", nameMmError)}
          />
        </FormField>
      </div>
      <p className="-mt-3 text-sm text-muted-foreground">
        {e.nameHelp.replace("{max}", String(MAX_NAME))}
      </p>
      {program !== undefined && (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">{e.program}</p>
          <p className="rounded-xl bg-muted px-3 py-2 text-sm">
            {program ? (
              programName(program, locale)
            ) : (
              <span className="text-muted-foreground">{e.noProgram}</span>
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            {e.programHelp}{" "}
            <Link
              href="/programs"
              className="font-semibold text-primary-hover hover:underline"
            >
              {dictionary.sidebar.programs}
            </Link>
          </p>
        </div>
      )}
      <div className="space-y-1.5">
        <CheckboxGroup
          legend={e.degrees}
          help={e.degreesHelp}
          options={degreeCodes.map((code) => ({
            code,
            label: label(t.degrees, code),
          }))}
          value={draft.degrees}
          onChange={(degrees) => edit({ degrees })}
        />
        {degreesError && (
          <p role="alert" className="text-sm text-destructive">
            {degreesError}
          </p>
        )}
      </div>
    </div>
  );
}
