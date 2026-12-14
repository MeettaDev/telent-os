"use client";

import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLocale } from "@/providers/locale-provider";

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
export function RouteSkeleton() {
  const t = useLocale().dictionary.universityWorkspace;
  const s = t.routeSettings;
  const e = t.routeEditor;
  return (
    <div
      aria-busy="true"
      className="grid items-start gap-5 px-4 pb-10 md:px-6 xl:grid-cols-2 xl:px-8"
    >
      <LoadingStatus />
      <Card className="min-w-0">
        <CardHeader className="pb-4">
          <CardTitle>{e.cardTitle}</CardTitle>
          <SkeletonBlock className="h-5 w-56 max-w-full" />
        </CardHeader>
        <CardContent className="space-y-6">
          <FieldSkeleton text={e.code} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FieldSkeleton text={e.nameEn} />
            <FieldSkeleton text={e.nameMm} />
          </div>
          <FieldSkeleton text={e.programType} />
          <GroupSkeleton legend={e.degrees} count={5} />
          <p className="border-t pt-5 text-base font-semibold">{s.settingsTitle}</p>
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
