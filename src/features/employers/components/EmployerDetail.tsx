"use client";

import { useState } from "react";
import { notFound } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { restoreEmployer, retireEmployer, updateEmployer } from "../actions";
import {
  EmployerNotFoundError,
  employerKeys,
  invalidateEmployer,
  useEmployer,
} from "../queries";
import type { EmployerActionResult } from "../schemas";
import { EmployerForm } from "./EmployerForm";
import { ErrorBanner } from "./ErrorBanner";
import { EmployerSummary } from "./EmployerSummary";
import { useEmployerSubmit } from "./useEmployerSubmit";

export function EmployerDetail({ id }: { id: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.employers;
  const queryClient = useQueryClient();
  const { data, error } = useEmployer(id);
  const employer = data?.employer;
  const { pending, banner, fieldErrors, submit, reset } = useEmployerSubmit();
  // The version the form was opened on: a refused save keeps it, so it stays refused until Reload.
  const [editVersion, setEditVersion] = useState<number | null>(null);
  const [retireOpen, setRetireOpen] = useState(false);
  if (error instanceof EmployerNotFoundError) notFound();
  if (error) throw error;

  const back = { href: "/employers", label: dictionary.sidebar.employers };
  if (!employer)
    return (
      <main id="main-content">
        <WorkspacePageHeader
          title={<SkeletonBlock className="h-8 w-56 max-w-full" />}
          back={back}
        />
        <div aria-busy="true" className="px-4 pb-10 md:px-6 xl:px-8">
          <LoadingStatus />
          <Card>
            <CardContent className="space-y-3 pt-6">
              <SkeletonBlock className="h-4 w-1/2" />
              <SkeletonBlock className="h-4 w-2/3" />
              <SkeletonBlock className="h-4 w-1/3" />
              <SkeletonBlock className="h-4 w-3/4" />
            </CardContent>
          </Card>
        </div>
      </main>
    );

  const editing = editVersion !== null;
  const stopEditing = () => {
    setEditVersion(null);
    reset();
  };
  const reload = async () => {
    await queryClient.refetchQueries({ queryKey: employerKeys.detail(id) });
    stopEditing();
  };
  const refresh = () => invalidateEmployer(queryClient, id);

  // One action: wait for the refetch on success, so the next action on this page carries the new version.
  const run = (
    call: () => Promise<EmployerActionResult>,
    done: string,
    after?: () => void,
  ) =>
    submit(
      call,
      async () => {
        await refresh();
        toast.success(done);
        after?.();
      },
      (result) => {
        // A gone or retired row: refresh, so Cancel and the header show the truth.
        if (result.code === "RETIRED" || result.code === "NOT_FOUND")
          void refresh();
        // A retired offering leaves the picker.
        if (result.code === "INVALID" && !result.fieldErrors)
          void queryClient.invalidateQueries({
            queryKey: employerKeys.departments(),
          });
      },
    ).finally(() => setRetireOpen(false));

  const partner = (
    <Badge
      variant={employer.partnerStatus === "agreement" ? "success" : "secondary"}
    >
      {t.partner[employer.partnerStatus]}
    </Badge>
  );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={employer.companyName}
        back={back}
        actions={
          <>
            {employer.retired ? (
              <>
                <Badge variant="warning">{t.detail.retiredBadge}</Badge>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    void run(
                      () => restoreEmployer({ id, version: employer.version }),
                      t.toast.restored,
                    )
                  }
                >
                  {t.detail.restore}
                </Button>
              </>
            ) : (
              <>
                {partner}
                {/* Kept (hidden) while editing, so the header does not change height. */}
                <div
                  className={cn("flex gap-2", editing && "invisible")}
                  aria-hidden={editing}
                  inert={editing}
                >
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditVersion(employer.version)}
                  >
                    {t.detail.edit}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setRetireOpen(true)}
                  >
                    {t.detail.retire}
                  </Button>
                </div>
              </>
            )}
          </>
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        {banner && (
          <ErrorBanner
            action={
              banner.stale && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void reload()}
                >
                  {t.detail.reload}
                </Button>
              )
            }
          >
            {banner.text}
          </ErrorBanner>
        )}
        {editVersion !== null ? (
          <EmployerForm
            initial={employer}
            onSubmit={(values) =>
              void run(
                () => updateEmployer({ ...values, id, version: editVersion }),
                t.toast.saved,
                stopEditing,
              )
            }
            submitting={pending}
            fieldErrors={fieldErrors}
            submitLabel={t.form.saveChanges}
            onCancel={stopEditing}
          />
        ) : (
          <Card>
            <CardHeader className="px-4 pt-4 pb-3 md:px-5">
              <CardTitle className="text-sm font-semibold">
                {t.form.card}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 md:px-5">
              <EmployerSummary employer={employer} />
            </CardContent>
          </Card>
        )}
      </div>
      <ConfirmDialog
        open={retireOpen}
        onOpenChange={setRetireOpen}
        title={t.detail.retireTitle.replace("{company}", employer.companyName)}
        description={t.detail.retireBody}
        cancelLabel={t.detail.cancel}
        confirmLabel={t.detail.retire}
        pendingLabel={t.detail.retiring}
        isPending={pending && retireOpen}
        onConfirm={() =>
          void run(
            () => retireEmployer({ id, version: employer.version }),
            t.toast.retired,
          )
        }
      />
    </main>
  );
}
