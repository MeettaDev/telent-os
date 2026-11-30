"use client";

import { useId, useMemo, useRef, useState } from "react";
import { notFound } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { FormField } from "@/common/components/FormField";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { selectClassName } from "@/features/students/components/StudentActionDialog";
import { useLocale } from "@/providers/locale-provider";
import {
  educationOptions,
  fieldCodes,
  goalCodes,
  highSchoolGradeCodes,
  universityGradeCodes,
} from "@/shared/matching/answer-codes";
import { saveRouteSettings } from "../actions";
import {
  routeDraftSchema,
  type CoverageWarning,
  type RouteSettings,
  type RouteTagInput,
} from "../catalog-schemas";
import { formatTimestamp, label } from "../format";
import {
  CatalogNotFoundError,
  invalidateRoute,
  universityKeys,
  useRouteSettings,
} from "../queries";
import { CheckboxGroup } from "./CheckboxGroup";
import { RoutePreview } from "./RoutePreview";

const tones = ["green", "grey", "amber"] as const;
const MAX_TAGS = 10;

type TagRow = RouteTagInput & { key: number };
type Draft = {
  active: boolean;
  educationLevels: string[];
  minTopik: string;
  boostGoals: string[];
  boostFields: string[];
  minGradeHs: string;
  minGradeUni: string;
  sortOrder: string;
  tags: TagRow[];
};
type Errors = {
  minTopik?: "topik";
  sortOrder?: "sortOrder";
  tags: { en?: boolean; mm?: boolean }[];
};

// Turn the form into the action input; null (with errors) while a value is invalid.
function toDraft(routeId: string, draft: Draft) {
  const errors: Errors = { tags: draft.tags.map(() => ({})) };
  const topik = draft.minTopik.trim();
  const minTopik = topik === "" ? null : Number(topik);
  if (
    minTopik !== null &&
    !(minTopik >= 0 && minTopik <= 6 && Number.isInteger(minTopik * 2))
  )
    errors.minTopik = "topik";
  const order = draft.sortOrder.trim();
  const sortOrder = order === "" ? null : Number(order);
  if (
    sortOrder !== null &&
    (!Number.isInteger(sortOrder) ||
      sortOrder < -2147483648 ||
      sortOrder > 2147483647)
  )
    errors.sortOrder = "sortOrder";
  draft.tags.forEach((tag, index) => {
    errors.tags[index] = {
      en: !tag.labelEn.trim() || undefined,
      mm: !tag.labelMm.trim() || undefined,
    };
  });
  const bad =
    errors.minTopik ||
    errors.sortOrder ||
    errors.tags.some((tag) => tag.en || tag.mm);
  const parsed = routeDraftSchema.safeParse({
    routeId,
    settings: {
      active: draft.active,
      educationLevels: draft.educationLevels,
      minTopik,
      boostGoals: draft.boostGoals,
      boostFields: draft.boostFields,
      minGradeHs: draft.minGradeHs || null,
      minGradeUni: draft.minGradeUni || null,
      sortOrder,
    },
    tags: draft.tags.map(({ labelEn, labelMm, tone }) => ({
      labelEn,
      labelMm,
      tone,
    })),
  });
  const value = bad || !parsed.success ? null : parsed.data;
  return { value, errors };
}

function RouteForm({
  route,
  onReload,
}: {
  route: RouteSettings;
  /** Resolves true when the refetch worked and the form was reset. */
  onReload: () => Promise<boolean>;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const s = t.routeSettings;
  const queryClient = useQueryClient();
  const prefix = useId();
  const nextKey = useRef(route.tags.length);
  const [version, setVersion] = useState(route.version);
  const [draft, setDraft] = useState<Draft>({
    active: route.active,
    educationLevels: route.educationLevels,
    minTopik: route.minTopik === null ? "" : String(route.minTopik),
    boostGoals: route.boostGoals,
    boostFields: route.boostFields,
    minGradeHs: route.minGradeHs ?? "",
    minGradeUni: route.minGradeUni ?? "",
    sortOrder: route.sortOrder === null ? "" : String(route.sortOrder),
    tags: route.tags.map((tag, key) => ({
      key,
      labelEn: tag.labelEn,
      labelMm: tag.labelMm,
      tone: tag.tone,
    })),
  });
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [formError, setFormError] = useState("");
  const [warnings, setWarnings] = useState<CoverageWarning[]>([]);
  const { value, errors } = useMemo(
    () => toDraft(route.id, draft),
    [route.id, draft],
  );
  // The preview stays on its last good result while the form is invalid.
  const edit = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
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
  const warningText = (warning: CoverageWarning) =>
    s.warningItem.replace("{education}", label(t.educationLevels, warning.edu));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    setShowErrors(true);
    if (!value) return;
    pending.current = true;
    setIsPending(true);
    setFormError("");
    setStale(false);
    try {
      const result = await saveRouteSettings({
        routeId: route.id,
        expectedVersion: version,
        settings: value.settings,
        tags: value.tags,
      });
      if (result.ok) {
        setVersion(result.version);
        setWarnings(result.warnings);
        invalidateRoute(queryClient, route.id);
        toast.success(s.saved);
      } else if (result.error === "STALE_VERSION") {
        setStale(true);
      } else if (result.error === "INVALID") {
        setFormError(s.invalid);
      } else {
        setFormError(s.failed);
      }
    } catch {
      setFormError(s.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  const field = (name: string) => prefix + name;
  const topikError = showErrors && errors.minTopik ? s.errors.topik : undefined;
  const orderError =
    showErrors && errors.sortOrder ? s.errors.sortOrder : undefined;
  const describe = (name: string, error?: string) =>
    error
      ? { "aria-invalid": true, "aria-describedby": `${field(name)}-error` }
      : {};

  return (
    <div className="grid items-start gap-5 px-4 pb-10 md:px-6 xl:grid-cols-2 xl:px-8">
      <Card className="min-w-0">
        <CardHeader className="pb-4">
          <CardTitle>{s.settingsTitle}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {route.updatedAt
              ? s.lastChanged
                  .replace("{name}", route.updatedByName ?? "—")
                  .replace("{date}", formatTimestamp(route.updatedAt))
              : s.neverChanged}
          </p>
        </CardHeader>
        <CardContent>
          <form noValidate className="space-y-6" onSubmit={submit}>
            <fieldset disabled={isPending} className="min-w-0 space-y-6">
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
                    <select
                      id={field(name)}
                      className={selectClassName}
                      value={draft[name]}
                      onChange={(event) => edit({ [name]: event.target.value })}
                    >
                      <option value="">{s.none}</option>
                      {codes
                        .filter((code) => code !== "unk")
                        .map((code) => (
                          <option key={code} value={code}>
                            {label(t.grades, code)}
                          </option>
                        ))}
                    </select>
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
                        <select
                          id={field(`tone${tag.key}`)}
                          className={selectClassName}
                          value={tag.tone}
                          onChange={(event) =>
                            editTag(index, {
                              tone: event.target.value as RouteTagInput["tone"],
                            })
                          }
                        >
                          {tones.map((tone) => (
                            <option key={tone} value={tone}>
                              {s.tones[tone]}
                            </option>
                          ))}
                        </select>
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
            </fieldset>
            {stale && (
              <Alert role="alert">
                <AlertDescription className="flex flex-wrap items-center gap-3">
                  {reloadFailed ? s.reloadFailed : s.stale}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={reloading}
                    onClick={async () => {
                      setReloading(true);
                      setReloadFailed(false);
                      const ok = await onReload();
                      if (!ok) {
                        setReloadFailed(true);
                        setReloading(false);
                      }
                    }}
                  >
                    {s.reload}
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            {warnings.length > 0 && (
              <div
                role="status"
                className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <p className="font-semibold">{s.warningsSaved}</p>
                <ul className="mt-1 list-disc pl-5">
                  {warnings.map((warning, index) => (
                    <li key={index}>{warningText(warning)}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end">
              <Button type="submit" disabled={isPending || stale}>
                {isPending && (
                  <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                )}
                {isPending ? s.saving : s.save}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <RoutePreview draft={value} warningText={warningText} />
    </div>
  );
}

// Shape of one CheckboxGroup: its real legend, then placeholder checkboxes.
function GroupSkeleton({ legend, count }: { legend: string; count: number }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">{legend}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {Array.from({ length: count }, (_, n) => (
          <SkeletonBlock key={n} className="h-[38px] rounded-xl" />
        ))}
      </div>
    </div>
  );
}

function FieldSkeleton({ text }: { text: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold">{text}</p>
      <SkeletonBlock className="h-10 rounded-xl" />
    </div>
  );
}

/** The form and the preview card with their real titles and labels; only the values are placeholders. */
function RouteSkeleton() {
  const t = useLocale().dictionary.universityWorkspace;
  const s = t.routeSettings;
  return (
    <div
      aria-busy="true"
      className="grid items-start gap-5 px-4 pb-10 md:px-6 xl:grid-cols-2 xl:px-8"
    >
      <LoadingStatus />
      <Card className="min-w-0">
        <CardHeader className="pb-4">
          <CardTitle>{s.settingsTitle}</CardTitle>
          <SkeletonBlock className="h-5 w-56 max-w-full" />
        </CardHeader>
        <CardContent className="space-y-6">
          <SkeletonBlock className="h-10 w-72 max-w-full" />
          <GroupSkeleton legend={s.educationLevelsLabel} count={5} />
          <FieldSkeleton text={s.minTopik} />
          <GroupSkeleton legend={s.boostGoals} count={5} />
          <GroupSkeleton legend={s.boostFields} count={13} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldSkeleton text={s.minGradeHs} />
            <FieldSkeleton text={s.minGradeUni} />
          </div>
          <FieldSkeleton text={s.sortOrder} />
          <div className="space-y-2">
            <p className="text-sm font-semibold">{s.tagsTitle}</p>
            <SkeletonBlock className="h-24 rounded-xl" />
          </div>
        </CardContent>
      </Card>
      <Card className="min-w-0">
        <CardHeader className="pb-4">
          <CardTitle>{t.preview.title}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {t.preview.description}
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldSkeleton text={t.preview.education} />
            <FieldSkeleton text={t.preview.goal} />
            <FieldSkeleton text={t.preview.grade} />
            <FieldSkeleton text={t.preview.topik} />
          </div>
          <GroupSkeleton legend={t.preview.fields} count={13} />
          <div className="space-y-3 border-t pt-4">
            {[0, 1, 2].map((row) => (
              <SkeletonBlock key={row} className="h-20 rounded-xl" />
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function RouteSettingsView({ id }: { id: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const queryClient = useQueryClient();
  const { data: route, error } = useRouteSettings(id);
  const [resetKey, setResetKey] = useState(0);
  if (error instanceof CatalogNotFoundError) notFound();
  // A failed reload keeps the form on screen; the form shows that error.
  if (error && !route) throw error;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={label(t.routes, id)}
        breadcrumbLabel={dictionary.sidebar.universities}
        breadcrumbs={[
          { label: dictionary.sidebar.universities, href: "/universities" },
          { label: t.tabs.routes, href: "/universities/routes" },
          { label: label(t.routes, id) },
        ]}
      />
      {!route ? (
        <RouteSkeleton />
      ) : (
        <RouteForm
          key={resetKey}
          route={route}
          onReload={async () => {
            await queryClient.invalidateQueries({
              queryKey: universityKeys.route(id),
            });
            if (
              queryClient.getQueryState(universityKeys.route(id))?.status ===
              "error"
            )
              return false;
            setResetKey((key) => key + 1);
            return true;
          }}
        />
      )}
    </main>
  );
}
