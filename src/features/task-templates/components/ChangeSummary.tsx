"use client";

import { useLocale } from "@/providers/locale-provider";
import type { Change } from "../publish";
import { useTemplateLabels } from "../labels";
import { TemplateText } from "./TemplateText";

const groups = ["added", "changed", "removed"] as const;

/** What a publish would change: Added, Changed and Removed, each with a count and one line per change. */
export function ChangeSummary({
  changes,
  stageName,
}: {
  changes: Change[];
  /** A stage key's name on the page (a staff stage's own title); unknown keys read as the app's name. */
  stageName?: (key: string) => string;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.changes;
  const l = useTemplateLabels();
  if (changes.length === 0)
    return <p className="text-sm text-muted-foreground">{t.none}</p>;
  return (
    <div className="space-y-4">
      {groups.map((kind) => {
        const rows = changes.filter((c) =>
          kind === "changed"
            ? c.kind === "changed" || c.kind === "moved"
            : c.kind === kind,
        );
        if (rows.length === 0) return null;
        return (
          <section key={kind} className="space-y-1.5">
            <h4 className="text-sm font-semibold">
              {t[kind]} ({rows.length})
            </h4>
            <ul className="divide-y rounded-xl border">
              {rows.map((c) => (
                <li
                  key={`${c.level}:${c.key}`}
                  className="flex items-baseline gap-3 px-3 py-2 text-sm"
                >
                  <span className="w-20 shrink-0 text-xs text-muted-foreground">
                    {t.level[c.level]}
                  </span>
                  <span className="min-w-0 break-words">
                    {c.level === "stage" && !c.key.startsWith("stage-") ? (
                      // A built-in stage: the app names it.
                      l.stage(c.key)
                    ) : (
                      <TemplateText text={c.title} />
                    )}
                    {c.level === "stage" && c.kind === "moved" && (
                      <span className="ms-2 text-xs text-muted-foreground">
                        {t.stageMoved}
                      </span>
                    )}
                    {c.kind === "moved" && c.stage && (
                      <span className="ms-2 text-xs text-muted-foreground">
                        {t.moved.replace("{stage}", () =>
                          stageName?.(c.stage as string) ?? l.stage(c.stage as string),
                        )}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
