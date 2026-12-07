"use client";
import { Badge } from "@/components/ui/badge";
import { localized } from "@/features/task-templates/labels";
import type { ReviewSide as Side } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { reviewDate } from "./format";
import { ReviewSideBox } from "./ReviewSideBox";

const number = (value: number, locale: string) =>
  new Intl.NumberFormat(locale === "my" ? "my-MM" : "en-US").format(value);

/** The read-only box beside the decision, from the review read model's `side`. Renders nothing for null. */
export function ReviewSide({ side }: { side: Side | null }) {
  const { dictionary, locale } = useLocale();
  const r = dictionary.studentWorkspace.review;
  const c = r.side;
  const hospitals: Record<string, string> = r.hospitals;
  const hospitalName = (id: string) => hospitals[id] ?? id;
  const sourceText = (source: "plan" | "program" | "route" | "none") =>
    ({ plan: c.sourcePlan, program: c.sourceProgram, route: c.sourceRoute, none: c.sourceNone })[source];
  if (!side) return null;
  if (side.kind === "tb")
    return (
      <ReviewSideBox
        title={c.hospital}
        rows={[
          {
            label: c.hospital,
            value: side.hospital ? (side.hospital.name ? localized(side.hospital.name, locale) : hospitalName(side.hospital.id)) : "—",
          },
        ]}
      />
    );
  if (side.kind === "topik") {
    const target = side.target
      ? `${side.target.level} · ${sourceText(side.target.source)}`
      : "—";
    return (
      <ReviewSideBox
        title={c.score}
        rows={[
          {
            label: c.level,
            value: side.score
              ? `${side.score.level}${side.score.totalScore === null ? "" : ` · ${side.score.totalScore}`} · ${reviewDate(side.score.recordedAt, locale)}`
              : "—",
          },
          { label: c.target, value: target },
        ]}
        badges={
          <>
            {side.score && (
              <Badge
                variant={
                  side.score.outcome === "target_level_reached"
                    ? "success"
                    : "warning"
                }
              >
                {side.score.outcome === "target_level_reached"
                  ? c.passed
                  : c.belowTarget}
              </Badge>
            )}
            {side.certificateHeld && (
              <Badge variant="purple">
                {c.certificateHeld}
              </Badge>
            )}
          </>
        }
      />
    );
  }
  const target = side.target
    ? side.target.source === "none"
      ? c.sourceNone
      : `${number(side.target.krw, locale)} KRW${side.target.mmk === null ? "" : ` · ${number(side.target.mmk, locale)} MMK`} · ${sourceText(side.target.source)}`
    : c.noTarget;
  const parent = side.parentSupport
    ? side.parentSupport.needed
      ? c.parentNeeded.replace(
          "{owner}",
          side.parentSupport.owner
            ? r.owner[side.parentSupport.owner]
            : "",
        )
      : c.parentNotNeeded
    : "—";
  return (
    <ReviewSideBox
      title={c.balance}
      rows={[
        { label: c.target, value: target },
        {
          label: c.latest,
          value: side.latest
            ? `${number(side.latest.amountMmk, locale)} MMK · ${r.owner[side.latest.owner]} · ${reviewDate(side.latest.reportedAt, locale)}`
            : "—",
        },
        { label: c.parentSupport, value: parent },
      ]}
      badges={
        side.latest?.lowerThanLast && (
          <Badge variant="warning">
            {c.lowerThanLast}
          </Badge>
        )
      }
    />
  );
}
