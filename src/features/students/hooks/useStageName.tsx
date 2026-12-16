"use client";
import type { StageInfo } from "@/shared/checklist/status";
import { builtInStageIcons, stageIcons } from "@/features/task-templates/components/stage-icons";
import { useLocale } from "@/providers/locale-provider";

/**
 * A stage's display name (35.5): a staff stage shows its title (empty Myanmar shows English); a built-in shows the
 * dictionary's name from `names` (the stage map of the screen's own dictionary section, keyed by the DB key).
 */
export function useStageName(stages: readonly StageInfo[] | undefined, names?: object) {
  const { dictionary, locale } = useLocale();
  const map: Record<string, string> = { ...(names ?? dictionary.studentWorkspace.stages) };
  return (key: string) => {
    const title = stages?.find((stage) => stage.key === key)?.title;
    if (title) return (locale === "my" && title.mm.trim()) || title.en;
    return map[key === "study" && map.career !== undefined ? "career" : key] ?? map[key] ?? key;
  };
}

/** A stage's icon: a staff stage's own, else the built-in's (matching the app). */
export function StageGlyph({ stages, stage, className }: { stages: readonly StageInfo[] | undefined; stage: string; className?: string }) {
  const icon = stages?.find((item) => item.key === stage)?.icon;
  const Icon = icon ? stageIcons[icon] : builtInStageIcons[stage];
  if (!Icon) return null;
  return <Icon aria-hidden="true" className={className ?? "size-4 shrink-0"} />;
}
