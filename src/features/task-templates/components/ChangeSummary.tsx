"use client";

import { useLocale } from "@/providers/locale-provider";
import type { Change } from "../publish";
import { TemplateText } from "./TemplateText";

const groups = ["added", "changed", "removed"] as const;

/** What a publish would change: Added, Changed and Removed, each with a count and one line per change. */
export function ChangeSummary({ changes }: { changes: Change[] }) {
  const { dictionary } = useLocale();
  const t = dictionary.taskTemplates.changes;
  if (changes.length === 0)
    return <p className="text-sm text-muted-foreground">{t.none}</p>;
  return (
    <div className="space-y-4">
      {groups.map((kind) => {
        const rows = changes.filter((c) => c.kind === kind);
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
                    <TemplateText text={c.title} />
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
