"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/providers/locale-provider";
import { describeProblem } from "../labels";
import type { Problem } from "../publish";

/** The problems that block publishing, one plain sentence each with a button to open the item. Nothing when there are none. */
export function ProblemList({
  problems,
  titleFor,
  canOpen,
  onOpen,
}: {
  problems: Problem[];
  /** The title of an item or paper by its key. */
  titleFor?: (nodeKey?: string, paperCode?: string) => string | undefined;
  /** False for a problem whose item is not on the page (for example a removed protected item): no Open link. */
  canOpen?: (problem: Problem) => boolean;
  onOpen: (problem: Problem) => void;
}) {
  const { dictionary } = useLocale();
  if (problems.length === 0) return null;
  const t = dictionary.taskTemplates.problems;
  const heading = (
    problems.length === 1 ? t.headingOne : t.headingMany
  ).replace("{n}", String(problems.length));
  return (
    <section aria-labelledby="publish-problems" className="space-y-2">
      <h3 id="publish-problems" className="text-sm font-semibold">
        {heading}
      </h3>
      <ul className="divide-y rounded-xl border">
        {problems.map((problem, i) => (
          <li key={i} className="flex items-start gap-3 p-3">
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
            />
            <p className="min-w-0 flex-1 break-words text-sm">
              {describeProblem(problem, dictionary, titleFor)}
            </p>
            {(problem.nodeKey || problem.paperCode) &&
              (canOpen?.(problem) ?? true) && (
                <Button
                  type="button"
                  variant="app-text"
                  size="sm"
                  className="h-8 shrink-0 px-2"
                  onClick={() => onOpen(problem)}
                >
                  {t.open}
                </Button>
              )}
          </li>
        ))}
      </ul>
    </section>
  );
}
