"use client";

import { useState } from "react";
import { useLocale } from "@/providers/locale-provider";
import { addStage, deleteStage, moveStage, moveToStage, updateStage } from "../actions";
import type { PageItem, TemplatePage } from "../schemas";
import { taskPerItem } from "../tree-schema";
import { useDragged } from "./drag";
import type { StageInput } from "./StageDialog";

type PageStage = TemplatePage["stages"][number];
type Outcome = { ok: true; created?: boolean } | { ok: false; error: string };

/**
 * The master page's stage actions (35.3/35.5): the stage dialog and delete-confirm state, the save for each,
 * and the item-to-stage move with its drop rule. `act` runs one structure action with its success toast;
 * `ensureDraft` returns the draft's version (starting one first), or null.
 */
export function useStageActions({
  draft,
  act,
  ensureDraft,
  select,
  stageName,
  targetOf,
  readOnly,
  busy,
}: {
  draft: { version: number } | null;
  act: (action: () => Promise<Outcome>, success: string) => Promise<boolean>;
  ensureDraft: () => Promise<number | null>;
  select: (next: { stage: string; items: string[] }) => void;
  stageName: (key: string) => string;
  targetOf: (node: PageItem) => { taskKey: string; stepKey?: string };
  readOnly: boolean;
  busy: string | null;
}) {
  const { dictionary } = useLocale();
  const m = dictionary.taskTemplates.master;
  const [stageDialog, setStageDialog] = useState<
    { edit: PageStage } | "add" | null
  >(null);
  const [deletingStage, setDeletingStage] = useState<PageStage | null>(null);

  async function submitStage(input: StageInput) {
    if (!draft || !stageDialog) return false;
    const t = dictionary.taskTemplates.stages;
    if (stageDialog !== "add")
      return act(
        () =>
          updateStage({
            version: draft.version,
            stage: stageDialog.edit.stage,
            ...input,
          }),
        t.updated,
      );
    let id: string | undefined;
    const done = await act(async () => {
      const result = await addStage({ version: draft.version, ...input });
      if (result.ok) id = result.id;
      return result;
    }, t.added);
    // The new stage opens right away.
    if (done && id) select({ stage: id, items: [] });
    return done;
  }

  async function moveStageTo(s: PageStage, toIndex: number) {
    const version = await ensureDraft();
    if (version === null) return;
    await act(
      () => moveStage({ version, stage: s.stage, toIndex }),
      dictionary.taskTemplates.stages.moved,
    );
  }

  /** Menu or stage-list drop: the item goes to the end of `to`. A failed save leaves it where it was. */
  async function moveItemToStage(item: PageItem, to: string) {
    const version = await ensureDraft();
    if (version === null) return;
    const name = stageName(to);
    await act(
      () => moveToStage({ version, target: targetOf(item), stage: to }),
      m.toast.movedToStage.replace("{stage}", () => name),
    );
  }

  const dragged = useDragged();
  /** A stage-list drop zone: a staff-added item, not Consultation, not its own stage, and not refused. */
  const canDropOn = (target: string) =>
    !readOnly &&
    busy === null &&
    dragged !== null &&
    dragged.canCross &&
    target !== dragged.stage &&
    target !== "consultation" &&
    !(
      dragged.hasSubItems &&
      taskPerItem(dragged.stage) !== taskPerItem(target)
    );

  function confirmDeleteStage() {
    if (!deletingStage || !draft) return;
    const key = deletingStage.stage;
    void act(
      () => deleteStage({ version: draft.version, stage: key }),
      dictionary.taskTemplates.stages.deleted,
    ).then(() => setDeletingStage(null));
  }

  return {
    stageDialog,
    setStageDialog,
    deletingStage,
    setDeletingStage,
    submitStage,
    moveStageTo,
    moveItemToStage,
    canDropOn,
    confirmDeleteStage,
  };
}
