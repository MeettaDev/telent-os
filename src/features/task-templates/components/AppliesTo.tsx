"use client";

import { Fragment } from "react";
import { Badge } from "@/components/ui/badge";
import { label } from "@/features/universities/format";
import { useLocale } from "@/providers/locale-provider";
import type { Applies } from "../schemas";

/** The filters a step or paper applies to, one line per filter; "All students" when there are none. */
export function AppliesTo({ applies }: { applies: Applies }) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.labels;
  const routes = dictionary.universityWorkspace.routes;
  if (applies.length === 0)
    return (
      <span className="whitespace-nowrap text-muted-foreground">
        {t.allStudents}
      </span>
    );

  const notFound = (
    <Badge variant="destructive" className="ml-1.5 px-2 py-0.5 text-xs">
      {t.notFound}
    </Badge>
  );
  return (
    <ul className="space-y-1">
      {applies.map((f, i) => {
        const parts = [
          f.route && (
            <>
              {label(routes, f.route.id)}
              {!f.route.found && notFound}
            </>
          ),
          f.visa && (
            <>
              {f.visa.code ?? f.visa.id}
              {!f.visa.found && notFound}
            </>
          ),
          f.program && (
            <>
              {f.program.found && f.program.universityName
                ? [f.program.universityName, f.program.programName]
                    .filter(Boolean)
                    .join(" · ")
                : f.program.id}
              {(!f.program.found || f.program.retired) && notFound}
            </>
          ),
        ].filter(Boolean);
        return (
          <li key={i} className="text-sm font-medium wrap-anywhere">
            {parts.map((part, j) => (
              <Fragment key={j}>
                {j > 0 && <span className="text-muted-foreground"> · </span>}
                {part}
              </Fragment>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
