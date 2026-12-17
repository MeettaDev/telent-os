"use client";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";
import { useRouteNames } from "@/features/universities/route-names";
import { SelectChoice } from "./OnboardingChoices";
import { MAX_SAVED, type SavedRow, type SavedUniversityOption } from "./onboarding-form";

/** Up to 3 saved universities: a university, then one of the routes it can be saved with. */
export function SavedUniversityRows({
  idPrefix,
  rows,
  options,
  invalid,
  dead,
  onChange,
}: {
  idPrefix: string;
  rows: SavedRow[];
  options: SavedUniversityOption[];
  invalid: boolean;
  /** Rows whose school and route pair is no longer offered. */
  dead: number[];
  onChange: (next: SavedRow[]) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.profileForStudent.onboarding;
  const { routeName } = useRouteNames();
  const nameOf = (universityId: string) => options.find((o) => o.universityId === universityId)?.universityName ?? universityId;
  const patch = (index: number, row: SavedRow) => onChange(rows.map((item, i) => (i === index ? row : item)));

  function pickUniversity(index: number, universityId: string) {
    const routeIds = options.find((o) => o.universityId === universityId)?.routeIds ?? [];
    patch(index, { universityId, routeId: routeIds.length === 1 ? routeIds[0] : "" });
  }

  return (
    <div className="space-y-3">
      {rows.map((row, index) => {
        const taken = new Set(rows.filter((_, i) => i !== index).map((item) => item.universityId));
        const free = options.filter((o) => !taken.has(o.universityId));
        const routeIds = options.find((o) => o.universityId === row.universityId)?.routeIds ?? [];
        const uid = idPrefix + "u" + index;
        const rid = idPrefix + "r" + index;
        return (
          <div key={index} className="rounded-xl border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={uid} className="text-sm font-semibold">
                {t.university.replace("{number}", String(index + 1))}
              </label>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={t.removeRow.replace("{number}", String(index + 1))}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <SelectChoice
                id={uid}
                value={row.universityId}
                options={free.map((o) => o.universityId)}
                blank={t.chooseUniversity}
                labelOf={nameOf}
                invalid={invalid && !row.universityId}
                onChange={(code) => pickUniversity(index, code)}
              />
              <SelectChoice
                id={rid}
                value={row.routeId}
                options={routeIds}
                blank={t.chooseRoute}
                labelOf={(id) => routeName(id)}
                invalid={invalid && !!row.universityId && !row.routeId}
                ariaLabel={t.route + " " + (index + 1)}
                onChange={(code) => patch(index, { ...row, routeId: code })}
              />
            </div>
            {dead.includes(index) && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {t.deadRow}
              </p>
            )}
          </div>
        );
      })}
      {rows.length < MAX_SAVED && (
        <Button type="button" variant="outline" className="h-11 gap-2 rounded-full border-primary/80 px-5" onClick={() => onChange([...rows, { universityId: "", routeId: "" }])}>
          <Plus aria-hidden="true" className="size-4" />
          {t.addSaved}
        </Button>
      )}
    </div>
  );
}
