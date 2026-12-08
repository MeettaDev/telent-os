"use client";
import { Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { localized } from "@/features/task-templates/labels";
import type { PaperStep } from "@/features/students/types/review";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { reviewDate } from "../review/format";
import { isOk, railKind, type RailKind } from "./paperState";

const dot: Record<RailKind, string> = {
  ok: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  approvedEarlier:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  reused:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  tooOld: "bg-muted text-muted-foreground",
  fix: "bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300",
  new: "bg-primary text-primary-foreground",
  notSent: "bg-muted text-muted-foreground",
};

/** The stage's papers: a list on wide screens, a select on a phone. The selected row is filled and outlined. */
export function PaperRail({
  step,
  selected,
  onSelect,
}: {
  step: PaperStep;
  selected: string;
  onSelect: (code: string) => void;
}) {
  const { dictionary, locale } = useLocale();
  const p = dictionary.studentWorkspace.review.legalized;
  const reuse = dictionary.studentWorkspace.review.reuse;
  const sources = dictionary.studentWorkspace.review.reuseSource;
  // Checking first, then Fix needed, To do, Approved; the sort is stable, so each group keeps the template order.
  const rank = { checking: 0, changes_requested: 1, to_do: 2, approved: 3 };
  const sorted = [...step.papers].sort(
    (a, b) => rank[a.status] - rank[b.status],
  );
  const rows = sorted.map((paper) => {
    const kind = railKind(step, paper);
    const label = paper.reusedFrom
      ? reuse.approvedFrom.replace("{source}", sources[paper.reusedFrom.source])
      : paper.tooOld
        ? reuse.tooOld
            .replace(
              "{date}",
              paper.tooOld.issuedOn
                ? reviewDate(paper.tooOld.issuedOn, locale)
                : "—",
            )
            .replace("{embassy}", reviewDate(paper.tooOld.anchorDate, locale))
        : // Legalized papers carry their own v{n}, so the stage's attempt number would only confuse.
          kind === "ok" || (kind === "approvedEarlier" && step.stageCount > 1)
          ? p.paperOk
          : kind === "fix"
            ? p.paperFix
            : kind === "new"
              ? p.paperNew
              : kind === "notSent"
                ? p.paperNotSent
                : p.paperApproved.replace(
                    "{n}",
                    String(paper.target?.attempt ?? ""),
                  );
    return { paper, kind, label, title: localized(paper.title, locale) };
  });
  const ok = rows.filter((row) => isOk(row.kind)).length;
  return (
    <Card>
      <CardContent className="p-4">
        <h2 className="px-1 pb-3 text-xs font-semibold uppercase text-primary-hover">
          {p.railTitle
            .replace("{n}", String(rows.length))
            .replace("{ok}", String(ok))}
        </h2>
        <NativeSelect
          aria-label={p.selectPaper}
          wrapperClassName="sm:hidden"
          value={selected}
          onChange={(event) => onSelect(event.target.value)}
        >
          {rows.map(({ paper, label, title }) => (
            <option key={paper.code} value={paper.code}>
              {title} · {paper.versions > 0 ? `v${paper.versions} · ` : ""}
              {label}
            </option>
          ))}
        </NativeSelect>
        <ul aria-label={p.railLabel} className="hidden space-y-2 sm:block">
          {rows.map(({ paper, kind, label, title }) => {
            const on = paper.code === selected;
            return (
              <li key={paper.code}>
                <button
                  type="button"
                  aria-current={on ? "true" : undefined}
                  onClick={() => onSelect(paper.code)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    on
                      ? "border-primary bg-primary-tint"
                      : "border-transparent hover:bg-muted",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                      dot[kind],
                    )}
                  >
                    {isOk(kind) ? (
                      <Check className="size-4" />
                    ) : kind === "fix" ? (
                      "!"
                    ) : (
                      "•"
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold leading-5 wrap-anywhere">
                      {title}
                    </span>
                    <span className="mt-1 block text-xs leading-4.5 text-muted-foreground">
                      {paper.versions > 0 && `v${paper.versions} · `}
                      {label}
                      {paper.requirement === "optional" && " · " + p.optional}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
