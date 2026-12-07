"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { byState, dayText, fileKey, groupByStage, isRequestable, matchesQuery, pickText, yangonDayText } from "../lib/ask-file";
import type { RequestableFile } from "../queries";
import { RequestableFileRow } from "./RequestableFileRow";

type Props = {
  files: RequestableFile[];
  selectedKey: string | null;
  /** Every row is off (the student is deactivated). */
  disabled?: boolean;
  onSelect: (file: RequestableFile) => void;
};

/** The FILE list: current papers on top, "Other file…" opens a search over the rest of the journey grouped by stage. */
export function FilePicker({ files, selectedKey, disabled, onSelect }: Props) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.inboxWorkspace.action.file;
  const stages: Record<string, string> = dictionary.studentWorkspace.stages;
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  /** `withTask`: search results name the task too, since papers repeat across tasks. */
  const row = (file: RequestableFile, withTask = false) => {
    const r = file.reason;
    const subLine = r
      ? r.kind === "locked"
        ? t.opensAfter.replace("{step}", pickText(r.opensAfter ?? file.stepTitle, locale))
        : r.kind === "opens_on"
          ? t.opensOn.replace("{date}", dayText(r.date, locale))
          : r.kind === "checking"
            ? t.beingChecked
            : r.kind === "approved"
              ? t.state.approved
              : t.notNeeded
      : file.state === "to_send"
        ? file.stepDueAt ? t.notSentDue.replace("{date}", yangonDayText(file.stepDueAt, locale)) : t.notSent
        : file.paperIndex === 0
          ? pickText(file.taskTitle, locale)
          : t.paperOf
            .replace("{task}", pickText(file.taskTitle, locale))
            .replace("{index}", String(file.paperIndex))
            .replace("{count}", String(file.paperCount));
    return (
      <RequestableFileRow
        key={fileKey(file)}
        title={pickText(file.title, locale)}
        subLine={withTask ? `${pickText(file.taskTitle, locale)} · ${subLine}` : subLine}
        status={file.state}
        statusLabel={t.state[file.state]}
        selected={fileKey(file) === selectedKey}
        disabled={disabled || !isRequestable(file)}
        onSelect={() => onSelect(file)}
      />
    );
  };

  if (searching) {
    const groups = groupByStage(byState(files.filter((f) => !f.current && matchesQuery(f, query))));
    return (
      <div className="space-y-3">
        <Button type="button" variant="ghost" size="sm" className="min-h-11 gap-2 px-2" onClick={() => setSearching(false)}>
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t.backToList}
        </Button>
        <Input
          type="search"
          autoFocus
          aria-label={t.searchLabel}
          placeholder={t.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-11"
        />
        <div role="status" aria-live="polite">
          {groups.length === 0 && <p className="text-sm text-muted-foreground">{t.noMatch}</p>}
        </div>
        {groups.map(([stage, rows]) => (
          <section key={stage} aria-label={stages[stage] ?? stage} className="space-y-2">
            <h4 className="text-xs font-semibold text-muted-foreground">{stages[stage] ?? stage}</h4>
            {rows.map((file) => row(file, true))}
          </section>
        ))}
      </div>
    );
  }

  const picked = files.find((f) => !f.current && fileKey(f) === selectedKey);
  return (
    <div className="space-y-2">
      {byState(files.filter((f) => f.current)).map((file) => row(file))}
      {picked && row(picked)}
      <button
        type="button"
        onClick={() => setSearching(true)}
        className="flex min-h-14 w-full flex-col items-start rounded-2xl bg-muted px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="text-base font-medium">{t.otherTitle}</span>
        <span className="text-sm text-muted-foreground">{t.otherHint}</span>
      </button>
    </div>
  );
}
