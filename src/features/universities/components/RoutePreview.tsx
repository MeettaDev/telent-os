"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { SkeletonBlock } from "@/common/components/RegionSkeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MenuSelect } from "@/components/ui/menu-select";
import { useLocale } from "@/providers/locale-provider";
import {
  educationOptions,
  fieldCodes,
  goalCodes,
  highSchoolGradeCodes,
  topikCodes,
  universityGradeCodes,
} from "@/shared/matching/answer-codes";
import type {
  RecommendationPill,
  RecommendedRoute,
} from "@/shared/matching/types";
import { previewRecommendations } from "../actions";
import {
  matchAnswersSchema,
  type CoverageWarning,
  type PreviewInput,
  type RouteDraft,
} from "../catalog-schemas";
import { label } from "../format";
import { useRouteNames } from "../route-names";
import { CheckboxGroup } from "./CheckboxGroup";

type MatchAnswersInput = PreviewInput["answers"];
type PreviewResult = {
  routes: RecommendedRoute[];
  warnings: CoverageWarning[];
};

const DEBOUNCE_MS = 400;
// As the app asks: university bands from diploma up, high school bands below.
const gradesFor = (edu: string) =>
  edu === "diploma" || edu === "bachelor" || edu === "master"
    ? universityGradeCodes
    : highSchoolGradeCodes;

const toneClass = {
  green:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  grey: "bg-muted text-muted-foreground",
  amber: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
} as const;

/** Sample student answers, the routes they would get with the unsaved draft, and coverage warnings. */
export function RoutePreview({
  draft,
  warningText,
}: {
  /** The unsaved form as route settings; null while the form has invalid values. */
  draft: RouteDraft | null;
  warningText: (warning: CoverageWarning) => string;
}) {
  const { dictionary, locale } = useLocale();
  const { routeName } = useRouteNames();
  const t = dictionary.universityWorkspace;
  const [answers, setAnswers] = useState<MatchAnswersInput>({
    edu: "hs_grad",
    goal: "degree",
    field: ["any"],
    grade: "unk",
    topik: "0",
  });
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [failed, setFailed] = useState(false);
  // The inputs of the last finished request; loading while they differ from the current ones.
  // A write in the route's Universities section changes the recommendations: rerun the preview.
  const queryClient = useQueryClient();
  const [offeringsTick, setOfferingsTick] = useState(0);
  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        if (
          event.type === "updated" &&
          event.action.type === "success" &&
          event.query.queryKey[1] === "programs"
        )
          setOfferingsTick((n) => n + 1);
      }),
    [queryClient],
  );
  const [settled, setSettled] = useState<string | null>(null);
  const inputs = JSON.stringify({ answers, draft, offeringsTick });
  const loading = draft !== null && settled !== inputs;

  // Debounced; a response that arrives after a newer request started is dropped.
  useEffect(() => {
    if (!draft) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const next = await previewRecommendations({ answers, draft });
        if (!current) return;
        setResult(next);
        setFailed(false);
      } catch {
        if (current) setFailed(true);
      }
      if (current) setSettled(inputs);
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [answers, draft, inputs]);

  const pillText = (pill: RecommendationPill) => {
    switch (pill.type) {
      case "tag":
        return locale === "my" ? pill.label.mm : pill.label.en;
      case "bankProof":
        return t.pills.bankProof.replace("{n}", String(pill.mmkMillions));
      case "topikNeeded":
        return t.pills.topikNeeded.replace("{n}", String(pill.level));
      default:
        return t.pills[pill.type];
    }
  };
  const pick = (name: keyof typeof answers, text: string) => (
    <label className="block space-y-1.5 text-sm font-semibold">
      <span>{text}</span>
      <MenuSelect
        value={answers[name] as string}
        onValueChange={(value) => {
          // Options come from the shared codes, so this always parses.
          const edit = { ...answers, [name]: value };
          // A grade from the other band list no longer applies.
          const grade = gradesFor(edit.edu).some((code) => code === edit.grade)
            ? edit.grade
            : "unk";
          const next = matchAnswersSchema.safeParse({ ...edit, grade });
          if (next.success) setAnswers(next.data);
        }}
        options={(name === "edu"
          ? educationOptions
          : name === "goal"
            ? goalCodes
            : name === "grade"
              ? gradesFor(answers.edu)
              : topikCodes
        ).map((code) => ({
          value: code,
          label: label(
            name === "edu"
              ? t.educationLevels
              : name === "goal"
                ? t.goals
                : name === "grade"
                  ? t.grades
                  : t.topikLevels,
            code,
          ),
        }))}
      />
    </label>
  );

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="pb-4">
        <CardTitle>{t.preview.title}</CardTitle>
        <p className="text-sm text-muted-foreground">{t.preview.description}</p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {pick("edu", t.preview.education)}
          {pick("goal", t.preview.goal)}
          {pick("grade", t.preview.grade)}
          {pick("topik", t.preview.topik)}
        </div>
        <CheckboxGroup
          legend={t.preview.fields}
          help={t.preview.fieldsHint}
          options={fieldCodes.map((code) => ({
            code,
            label: label(t.fields, code),
          }))}
          value={answers.field}
          onChange={(field) => {
            // At least one field stays selected.
            const next = matchAnswersSchema.safeParse({ ...answers, field });
            if (next.success) setAnswers(next.data);
          }}
        />
        <div aria-live="polite" className="space-y-3 border-t pt-4">
          {loading && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <LoaderCircle
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />
              {t.preview.loading}
            </p>
          )}
          {draft === null && (
            <p
              role="status"
              className="text-sm font-semibold text-amber-800 dark:text-amber-300"
            >
              {t.preview.invalid}
            </p>
          )}
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {t.preview.error}
            </p>
          )}
          {result && result.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <p className="font-semibold">{t.preview.warnings}</p>
              <ul className="mt-1 list-disc pl-5">
                {result.warnings.map((warning, index) => (
                  <li key={index}>{warningText(warning)}</li>
                ))}
              </ul>
            </div>
          )}
          {result && result.routes.length === 0 && !failed && (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t.preview.empty}
            </p>
          )}
          {loading && !result && (
            <ul aria-hidden="true" className="space-y-3">
              {[0, 1, 2].map((row) => (
                <li key={row} className="space-y-2 rounded-xl border p-3">
                  <SkeletonBlock className="h-5 w-2/3" />
                  <div className="flex gap-1.5">
                    <SkeletonBlock className="h-5 w-20 rounded-full" />
                    <SkeletonBlock className="h-5 w-28 rounded-full" />
                  </div>
                  <SkeletonBlock className="h-4 w-1/2" />
                </li>
              ))}
            </ul>
          )}
          <ol
            aria-busy={loading}
            className={`space-y-3 transition-opacity ${loading ? "opacity-50" : ""}`}
          >
            {result?.routes.map((route, index) => (
              <li key={route.id} className="rounded-xl border bg-card p-3">
                <p className="font-semibold wrap-anywhere">
                  {index + 1}. {routeName(route.id)}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {route.pills.map((pill, i) => (
                    <span
                      key={`${pill.type}-${i}`}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${toneClass[pill.tone]}`}
                    >
                      {pillText(pill)}
                    </span>
                  ))}
                </div>
                {route.universities.length === 0 ? (
                  <Badge variant="secondary" className="mt-2 text-xs">
                    {t.preview.noSchools}
                  </Badge>
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground wrap-anywhere">
                    {route.universities.map((school) => school.name).join(", ")}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
      </CardContent>
    </Card>
  );
}
