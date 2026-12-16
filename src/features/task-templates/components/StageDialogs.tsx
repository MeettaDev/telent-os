"use client";

import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { useLocale } from "@/providers/locale-provider";
import { useTemplateLabels } from "../labels";
import type { TemplatePage } from "../schemas";
import { StageDialog, type StageInput } from "./StageDialog";

type PageStage = TemplatePage["stages"][number];

/** The add/edit stage dialog and the delete-stage confirm of the master page (one modal at a time). */
export function StageDialogs({
  hasDraft,
  stageDialog,
  onStageDialogChange,
  onSubmit,
  deletingStage,
  onDeletingStageChange,
  onConfirmDelete,
  busy,
}: {
  hasDraft: boolean;
  stageDialog: { edit: PageStage } | "add" | null;
  onStageDialogChange: (next: null) => void;
  onSubmit: (input: StageInput) => Promise<boolean>;
  deletingStage: PageStage | null;
  onDeletingStageChange: (next: null) => void;
  onConfirmDelete: () => void;
  busy: boolean;
}) {
  const { dictionary } = useLocale();
  const l = useTemplateLabels();
  const t = dictionary.taskTemplates.stages;
  return (
    <>
      {stageDialog && hasDraft && (
        <StageDialog
          key={stageDialog === "add" ? "add" : stageDialog.edit.stage}
          initial={
            stageDialog !== "add" && stageDialog.edit.custom
              ? {
                  title: {
                    en: stageDialog.edit.custom.title.en,
                    mm: stageDialog.edit.custom.title.mm ?? "",
                  },
                  icon: stageDialog.edit.custom.icon,
                }
              : undefined
          }
          open
          onOpenChange={(next) => !next && onStageDialogChange(null)}
          onSubmit={onSubmit}
        />
      )}
      <ConfirmDialog
        open={deletingStage !== null}
        onOpenChange={(next) => !next && onDeletingStageChange(null)}
        title={t.deleteTitle.replace("{title}", () =>
          deletingStage ? l.stageTitle(deletingStage) : "",
        )}
        description={t.deleteDescription}
        cancelLabel={dictionary.taskTemplates.master.discard.cancel}
        confirmLabel={t.deleteConfirm}
        pendingLabel={t.deletePending}
        isPending={busy}
        onConfirm={onConfirmDelete}
      />
    </>
  );
}
