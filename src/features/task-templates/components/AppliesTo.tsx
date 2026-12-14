"use client";

import { Fragment } from "react";
import { Badge } from "@/components/ui/badge";
import { useRouteNames } from "@/features/universities/route-names";
import { useLocale } from "@/providers/locale-provider";
import { referenceName, type Reference } from "../labels";
import type { Applies, Warning } from "../schemas";

/**
 * What a step or paper applies to. Each row is one condition ("A and B": all parts must match);
 * any one row is enough, so rows read "or". "All students" when there are none.
 * `warnings` (the node's own) mark inactive or retired references.
 */
export function AppliesTo({
  applies,
  warnings = [],
}: {
  applies: Applies;
  warnings?: Warning[];
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.labels;
  const { routes } = useRouteNames();
  if (applies.length === 0)
    return (
      <span className="whitespace-nowrap text-muted-foreground">
        {t.allStudents}
      </span>
    );

  return (
    <ul className="space-y-1">
      {applies.map((f, i) => {
        /** The badge for a reference that is missing, retired or inactive. */
        const flag = (ref: Reference, retired = false) => {
          const reason = warnings.flatMap((w) =>
            w.code === "INACTIVE_REFERENCE" && w.filter === i && w.ref === ref
              ? [w.reason]
              : [],
          )[0];
          const found = f[ref]?.found !== false;
          const text =
            reason === "missing" || !found
              ? t.notFound
              : reason === "retired" || retired
                ? t.retired
                : reason === "inactive"
                  ? t.inactive
                  : null;
          return (
            text && (
              <Badge
                variant={text === t.notFound ? "destructive" : "warning"}
                className="ml-1.5 px-2 py-0.5 text-xs"
              >
                {text}
              </Badge>
            )
          );
        };
        const parts = [
          f.route && (
            <>
              {referenceName(f, "route", routes)}
              {flag("route")}
            </>
          ),
          f.visa && (
            <>
              {referenceName(f, "visa", routes)}
              {flag("visa")}
            </>
          ),
          // With a program, its label already names the university.
          f.university && !f.program && (
            <>
              {referenceName(f, "university", routes)}
              <span className="text-muted-foreground">
                {" · "}
                {t.allPrograms}
              </span>
              {flag("university")}
            </>
          ),
          f.program && (
            <>
              {referenceName(f, "program", routes)}
              {flag("program", f.program.retired)}
            </>
          ),
        ].filter(Boolean);
        return (
          <Fragment key={i}>
            {i > 0 && (
              <li
                aria-hidden="true"
                className="text-xs uppercase text-muted-foreground"
              >
                {t.or}
              </li>
            )}
            <li className="text-sm font-medium wrap-anywhere">
              {parts.map((part, j) => (
                <Fragment key={j}>
                  {j > 0 && (
                    <span className="text-muted-foreground"> {t.and} </span>
                  )}
                  {part}
                </Fragment>
              ))}
            </li>
          </Fragment>
        );
      })}
    </ul>
  );
}
