"use client";

import { TriangleAlert } from "lucide-react";
import { useRouteNames } from "@/features/universities/route-names";
import { useLocale } from "@/providers/locale-provider";
import { describeWarning } from "../labels";
import type { Applies, PageNode } from "../schemas";

/** A small warning icon whose title and screen-reader label list the problems; nothing when there are none. */
export function WarningMark({
  warnings,
  applies,
  extra = [],
}: {
  warnings: PageNode["warnings"];
  /** The applies list of the node that owns `warnings`. */
  applies: Applies;
  /** More lines, already worded (for example "A paper here has a problem"). */
  extra?: string[];
}) {
  const { dictionary } = useLocale();
  const { routes } = useRouteNames();
  const lines = [
    ...new Set([
      ...warnings.map((w) => describeWarning(w, applies, dictionary, routes)),
      ...extra,
    ]),
  ];
  if (lines.length === 0) return null;
  const message = lines.join(" ");
  return (
    <span
      role="img"
      tabIndex={0}
      aria-label={message}
      title={message}
      className="shrink-0 rounded text-amber-600 focus-visible:outline-2 focus-visible:outline-ring dark:text-amber-400"
      onClick={(event) => event.stopPropagation()}
    >
      <TriangleAlert aria-hidden="true" className="size-3.5" />
    </span>
  );
}
