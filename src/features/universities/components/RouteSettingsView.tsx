"use client";

import { useId, useMemo, useRef, useState } from "react";
import { notFound } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLocale } from "@/providers/locale-provider";
import { saveRouteSettings } from "../actions";
import type { CoverageWarning, RouteSettings } from "../catalog-schemas";
import { formatTimestamp, label } from "../format";
import {
  CatalogNotFoundError,
  invalidateRoute,
  universityKeys,
  useRouteSettings,
} from "../queries";
import { useRouteNames } from "../route-names";
import { ProgramsView } from "./ProgramsView";
import { RouteIdentityFields } from "./RouteIdentityFields";
import { RoutePreview } from "./RoutePreview";
import { RouteSkeleton } from "./RouteSkeleton";
import { RouteSettingsFields } from "./RouteSettingsFields";
import {
  checkIdentity,
  focusFirstError,
  identityDraftOf,
  settingsDraftOf,
  toDraft,
  type IdentityDraft,
  type SettingsDraft,
} from "./route-form";

type Draft = SettingsDraft & IdentityDraft;

function RouteForm({
  route,
  onReload,
}: {
  route: RouteSettings;
  /** Resolves true when the refetch worked and the form was reset. */
  onReload: () => Promise<boolean>;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const s = t.routeSettings;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [version, setVersion] = useState(route.version);
  const [draft, setDraft] = useState<Draft>({
    ...settingsDraftOf(route),
    ...identityDraftOf(route),
  });
  const formRef = useRef<HTMLFormElement>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const pending = useRef(false); // sync guard; state is stale inside handlers
  const [stale, setStale] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [formError, setFormError] = useState("");
  const [warnings, setWarnings] = useState<CoverageWarning[]>([]);
  const { value, errors } = useMemo(
    () => toDraft(route.id, draft),
    [route.id, draft],
  );
  const identityCheck = checkIdentity(draft);
  // The preview stays on its last good result while the form is invalid.
  const edit = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const warningText = (warning: CoverageWarning) =>
    s.warningItem.replace("{education}", label(t.educationLevels, warning.edu));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    setShowErrors(true);
    if (!value || !identityCheck.ok) {
      focusFirstError(formRef.current);
      return;
    }
    pending.current = true;
    setIsPending(true);
    setFormError("");
    setStale(false);
    try {
      const result = await saveRouteSettings({
        routeId: route.id,
        expectedVersion: version,
        nameEn: draft.nameEn,
        nameMm: draft.nameMm,
        degrees: draft.degrees,
        settings: value.settings,
        tags: value.tags,
      });
      if (result.ok) {
        setVersion(result.version);
        setWarnings(result.warnings);
        invalidateRoute(queryClient, route.id);
        toast.success(s.saved);
      } else if (result.error === "STALE_VERSION") {
        setStale(true);
      } else if (result.error === "INVALID") {
        setFormError(s.invalid);
      } else {
        setFormError(s.failed);
      }
    } catch {
      setFormError(s.failed);
    }
    pending.current = false;
    setIsPending(false);
  }

  return (
    <div className="grid items-start gap-5 px-4 pb-8 md:px-6 xl:grid-cols-2 xl:px-8">
      <Card className="min-w-0">
        <CardHeader className="pb-4">
          <CardTitle>{t.routeEditor.cardTitle}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {route.updatedAt
              ? s.lastChanged
                  .replace("{name}", route.updatedByName ?? "—")
                  .replace("{date}", formatTimestamp(route.updatedAt))
              : s.neverChanged}
          </p>
        </CardHeader>
        <CardContent>
          <form
            ref={formRef}
            noValidate
            className="space-y-6"
            onSubmit={submit}
          >
            <fieldset disabled={isPending} className="min-w-0 space-y-6">
              <RouteIdentityFields
                draft={draft}
                edit={edit}
                errors={identityCheck.errors}
                showErrors={showErrors}
                idPrefix={prefix}
                code={route.id}
                program={route.program}
                stacked
              />
              <h3 className="border-t pt-5 text-base font-semibold">
                {s.settingsTitle}
              </h3>
              <RouteSettingsFields
                draft={draft}
                edit={edit}
                errors={errors}
                showErrors={showErrors}
                idPrefix={prefix}
                showActive
              />
            </fieldset>
            {stale && (
              <Alert role="alert">
                <AlertDescription className="flex flex-wrap items-center gap-3">
                  {reloadFailed ? s.reloadFailed : s.stale}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={reloading}
                    onClick={async () => {
                      setReloading(true);
                      setReloadFailed(false);
                      const ok = await onReload();
                      if (!ok) {
                        setReloadFailed(true);
                        setReloading(false);
                      }
                    }}
                  >
                    {s.reload}
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            {warnings.length > 0 && (
              <div
                role="status"
                className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <p className="font-semibold">{s.warningsSaved}</p>
                <ul className="mt-1 list-disc pl-5">
                  {warnings.map((warning, index) => (
                    <li key={index}>{warningText(warning)}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end">
              <Button type="submit" disabled={isPending || stale}>
                {isPending && (
                  <LoaderCircle className="animate-spin motion-reduce:animate-none" />
                )}
                {isPending ? s.saving : s.save}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <RoutePreview draft={value} warningText={warningText} />
    </div>
  );
}

export function RouteSettingsView({ id }: { id: string }) {
  const { dictionary } = useLocale();
  const queryClient = useQueryClient();
  const { routeName } = useRouteNames();
  const { data: route, error } = useRouteSettings(id);
  const [resetKey, setResetKey] = useState(0);
  if (error instanceof CatalogNotFoundError) notFound();
  // A failed reload keeps the form on screen; the form shows that error.
  if (error && !route) throw error;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={routeName(id)}
        breadcrumbLabel={dictionary.sidebar.routes}
        back={{ href: "/routes", label: dictionary.sidebar.routes }}
        breadcrumbs={[
          { label: dictionary.sidebar.routes, href: "/routes" },
          { label: routeName(id) },
        ]}
      />
      {!route ? (
        <RouteSkeleton />
      ) : (
        <>
          <RouteForm
            key={resetKey}
            route={route}
            onReload={async () => {
              invalidateRoute(queryClient, id);
              await queryClient.invalidateQueries({
                queryKey: universityKeys.route(id),
              });
              if (
                queryClient.getQueryState(universityKeys.route(id))?.status ===
                "error"
              )
                return false;
              setResetKey((key) => key + 1);
              return true;
            }}
          />
          <ProgramsView routeId={route.id} />
        </>
      )}
    </main>
  );
}
