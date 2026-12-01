"use client";

import { useId } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  PlanProgramPicker,
  type PickerOption,
} from "@/features/students/components/PlanProgramPicker";
import { maxBackups, type PlanValues } from "@/features/students/lib/plan-form";
import { useLocale } from "@/providers/locale-provider";

const label = "flex flex-col gap-1.5 text-sm font-semibold leading-5";

export type PlanChoices = {
  routes: PickerOption[];
  /** Programs on the chosen route. */
  programs: PickerOption[];
  /** Every offered program, for backups. */
  allPrograms: PickerOption[];
  stored: Record<string, string>;
  visas: PickerOption[];
};

/** The two form cards: route and program, then reasons, backups and notes. */
export function PlanFields({
  values,
  choices,
  gone,
  locked,
  onChange,
  onPickProgram,
}: {
  values: PlanValues;
  choices: PlanChoices;
  gone: { route: boolean; program: boolean };
  locked: boolean;
  onChange: (patch: Partial<PlanValues>) => void;
  onPickProgram: (programId: string) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.plan;
  const prefix = useId();
  const offered = (id: string) =>
    choices.allPrograms.find((option) => option.id === id);
  // Never a raw id: a backup that left the catalog shows its stored label, marked.
  const backupName = (id: string) => {
    const found = offered(id);
    if (found) return found.label;
    const label = choices.stored[id];
    return label ? `${label} (${t.goneMark})` : t.goneUnknown;
  };
  const backupChoices = choices.allPrograms.filter(
    (option) =>
      option.id !== values.programId && !values.backupIds.includes(option.id),
  );
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t.routeTitle}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            <span>{t.route}</span>
            <NativeSelect
              disabled={locked}
              value={values.routeId}
              title={choices.routes.find((o) => o.id === values.routeId)?.label}
              onChange={(event) => onChange({ routeId: event.target.value })}
            >
              <option value="">{t.routePlaceholder}</option>
              {choices.routes.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
            {gone.route && (
              <span className="font-normal text-destructive">{t.goneHint}</span>
            )}
          </label>
          <div className={label}>
            <label htmlFor={prefix + "-program"}>{t.program}</label>
            <PlanProgramPicker
              id={prefix + "-program"}
              disabled={locked || !values.routeId}
              options={choices.programs}
              value={values.programId}
              onChange={onPickProgram}
              placeholder={
                values.routeId ? t.programPlaceholder : t.programNeedsRoute
              }
              emptyLabel={t.programEmpty}
              cappedLabel={t.pickerCapped}
            />
            {gone.program && (
              <span className="text-sm font-normal text-destructive">
                {t.goneHint}
              </span>
            )}
          </div>
          <label className={label}>
            <span>{t.visa}</span>
            <NativeSelect
              disabled={locked}
              value={values.visaId}
              onChange={(event) => onChange({ visaId: event.target.value })}
            >
              <option value="">{t.visaPlaceholder}</option>
              {choices.visas.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className={label}>
            <span>{t.schedule}</span>
            <Input
              disabled={locked}
              maxLength={100}
              placeholder={t.scheduleHint}
              className="px-3 sm:text-sm"
              value={values.schedule}
              title={values.schedule}
              onChange={(event) => onChange({ schedule: event.target.value })}
            />
          </label>
          <label className={label}>
            <span>{t.topik}</span>
            <Input
              disabled={locked}
              maxLength={100}
              placeholder={t.topikHint}
              className="px-3 sm:text-sm"
              value={values.topik}
              title={values.topik}
              onChange={(event) => onChange({ topik: event.target.value })}
            />
          </label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>{t.whyTitle}</CardTitle>
          <span className="text-xs font-semibold text-muted-foreground">
            {t.studentReads}
          </span>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className={label}>
            <span>{t.why}</span>
            <Textarea
              disabled={locked}
              maxLength={2000}
              placeholder={t.whyHint}
              className="px-3 py-2 leading-5 sm:text-sm"
              value={values.why}
              onChange={(event) => onChange({ why: event.target.value })}
            />
          </label>
          <div className="space-y-2">
            <p className="text-sm font-semibold leading-5">{t.backup}</p>
            {values.backupIds.map((id) => (
              <div
                key={id}
                className="flex items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2 text-sm"
              >
                <span
                  className={
                    "min-w-0 wrap-anywhere" +
                    (offered(id) ? "" : " text-destructive")
                  }
                >
                  {backupName(id)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  disabled={locked}
                  aria-label={t.backupRemove.replace("{name}", backupName(id))}
                  onClick={() =>
                    onChange({
                      backupIds: values.backupIds.filter((item) => item !== id),
                    })
                  }
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ))}
            {values.backupIds.length < maxBackups && !locked && (
              <div className="flex items-center gap-2">
                <Plus
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <div className="min-w-0 flex-1">
                  {/* key resets the input after each pick */}
                  <PlanProgramPicker
                    key={values.backupIds.length}
                    id={prefix + "-backup"}
                    options={backupChoices}
                    value=""
                    onChange={(id) =>
                      onChange({ backupIds: [...values.backupIds, id] })
                    }
                    placeholder={t.backupAdd}
                    emptyLabel={t.programEmpty}
                    cappedLabel={t.pickerCapped}
                  />
                </div>
              </div>
            )}
          </div>
          <label className={label}>
            <span>{t.switchIf}</span>
            <Input
              disabled={locked}
              maxLength={1000}
              placeholder={t.switchHint}
              className="px-3 sm:text-sm"
              value={values.switchIf}
              title={values.switchIf}
              onChange={(event) => onChange({ switchIf: event.target.value })}
            />
          </label>
          <label className={label}>
            <span>{t.note}</span>
            <Textarea
              disabled={locked}
              maxLength={2000}
              placeholder={t.noteHint}
              className="min-h-20 px-3 py-2 leading-5 sm:text-sm"
              value={values.note}
              onChange={(event) => onChange({ note: event.target.value })}
            />
          </label>
        </CardContent>
      </Card>
    </>
  );
}
