"use client";

import { useId, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useLocale } from "@/providers/locale-provider";
import { kindIcon, requirementVariant, useTemplateLabels } from "../labels";
import { isNotFound, useCatalogOptions, usePlanPreview } from "../queries";
import type { PageItem, PageNode, SamplePlan } from "../schemas";
import { CatalogCombobox, useAppliesOptions } from "./AppliesPicker";
import { TemplateText } from "./TemplateText";

/** One item or sub-item line with its papers, read-only. */
function PreviewNode({ node, nested }: { node: PageNode; nested?: boolean }) {
  const l = useTemplateLabels();
  const Icon = node.kind ? kindIcon[node.kind] : null;
  return (
    <li className={nested ? "ms-5" : undefined}>
      <p className="flex items-start gap-2 text-sm font-medium">
        {Icon && (
          <Icon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          />
        )}
        <span className="min-w-0 wrap-anywhere">
          <TemplateText text={node.text.title} />
        </span>
      </p>
      {node.papers.length > 0 && (
        <ul className="ms-6 mt-1 space-y-1">
          {node.papers.map((p) => (
            <li
              key={p.code}
              className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"
            >
              <span className="min-w-0 wrap-anywhere">
                <TemplateText text={p.title} />
              </span>
              <Badge
                variant={requirementVariant[p.requirement]}
                className="text-xs"
              >
                {l.requirement(p.requirement)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** An item; its sub-items start collapsed behind a "{count} steps" button. */
function PreviewItem({ item }: { item: PageItem }) {
  const t = useLocale().dictionary.taskTemplates.applies.preview;
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <ul className="space-y-1.5">
      <PreviewNode node={item} />
      {item.subItems.length > 0 && (
        <li className="ms-6">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panel}
            onClick={() => setOpen((v) => !v)}
            className="flex min-h-8 cursor-pointer items-center gap-1 rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ChevronRight
              aria-hidden="true"
              className={`size-4 transition-transform ${open ? "rotate-90" : ""}`}
            />
            {t.steps.replace("{count}", String(item.subItems.length))}
          </button>
        </li>
      )}
      {/* A list inside the list item would nest; the sub-items sit in their own list. */}
      <li id={panel} hidden={!open} className="list-none">
        <ul className="space-y-1.5">
          {item.subItems.map((sub) => (
            <PreviewNode key={sub.id} node={sub} nested />
          ))}
        </ul>
      </li>
    </ul>
  );
}

function PreviewSheet({
  plan,
  summary,
  onClose,
}: {
  plan: SamplePlan;
  summary: string;
  onClose: () => void;
}) {
  const t = useLocale().dictionary.taskTemplates.applies.preview;
  const l = useTemplateLabels();
  const { data, error, isError, isFetching, refetch } = usePlanPreview(plan);
  const o = useAppliesOptions(useCatalogOptions().data);
  const stages = data?.stages.filter((s) => s.items.length > 0) ?? [];
  return (
    <Sheet open onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="right" className="w-full sm:w-[28rem]">
        <div className="flex items-start justify-between gap-3 border-b p-5">
          <div className="min-w-0 space-y-1">
            <SheetTitle className="text-lg font-semibold">
              {t.sheetTitle}
            </SheetTitle>
            <SheetDescription className="text-sm wrap-anywhere">
              {summary}
            </SheetDescription>
            {data?.warnings.map((w) => (
              <p
                key={w.ref}
                role="alert"
                className="text-sm font-medium text-amber-700 dark:text-amber-400"
              >
                {(w.ref === "route" ? t.mismatchRoute : t.mismatchVisa).replace(
                  "{expected}",
                  () =>
                    w.ref === "route"
                      ? o.routeName(w.expected)
                      : (o.visas.find((v) => v.id === w.expected)?.code ??
                        w.expected),
                )}
              </p>
            ))}
            {data && (
              <Badge
                variant={data.source === "draft" ? "warning" : "secondary"}
                className="text-xs"
              >
                {data.source === "draft" ? t.fromDraft : t.fromLive}
              </Badge>
            )}
          </div>
          <SheetClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t.close}
            >
              <X aria-hidden="true" />
            </Button>
          </SheetClose>
        </div>
        <div
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5"
          aria-busy={isFetching}
        >
          {isError && isNotFound(error) ? (
            <p role="alert" className="text-sm text-destructive">
              {t.notInCatalog}
            </p>
          ) : isError ? (
            <p role="alert" className="text-sm text-destructive">
              {t.failed}{" "}
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => void refetch()}
              >
                {t.retry}
              </button>
            </p>
          ) : !data ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t.loading}
            </p>
          ) : stages.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.empty}</p>
          ) : (
            stages.map((s, i) => (
              <section key={s.stage} aria-label={l.stageTitle(s)}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {i + 1}. {l.stageTitle(s)}
                </h3>
                <div className="space-y-3">
                  {s.items.map((item) => (
                    <PreviewItem key={item.id} item={item} />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Side-column card: pick a sample plan, then see what that student would get, from the draft or the live revision. */
export function SamplePlanCard() {
  const t = useLocale().dictionary.taskTemplates.applies.preview;
  const prefix = useId();
  const catalog = useCatalogOptions();
  const o = useAppliesOptions(catalog.data);
  const [plan, setPlan] = useState<SamplePlan>({});
  const [open, setOpen] = useState(false);
  const program = plan.universityProgramId
    ? o.programById(plan.universityProgramId)
    : undefined;
  const summary =
    [
      plan.routeId && o.routeName(plan.routeId),
      plan.visaId && o.visas.find((v) => v.id === plan.visaId)?.code,
      program && `${program.university.name} · ${program.name}`,
    ]
      .filter(Boolean)
      .join(" · ") || t.noPlan;
  const set = (patch: SamplePlan) =>
    setPlan((prev) =>
      Object.fromEntries(
        Object.entries({ ...prev, ...patch }).filter(([, v]) => v),
      ),
    );
  const fieldLabel = "block text-xs font-semibold text-muted-foreground";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t.description}</p>
      {catalog.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t.catalogFailed}
        </p>
      )}
      <div className="space-y-1.5">
        <label htmlFor={`${prefix}route`} className={fieldLabel}>
          {t.route}
        </label>
        <CatalogCombobox
          id={`${prefix}route`}
          value={plan.routeId}
          options={o.routes
            .filter((r) => r.active)
            .map((r) => ({ id: r.id, label: o.routeName(r.id) }))}
          fallbackLabel={plan.routeId ?? ""}
          placeholder={t.pick}
          onChange={(routeId) => set({ routeId })}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${prefix}visa`} className={fieldLabel}>
          {t.visa}
        </label>
        <CatalogCombobox
          id={`${prefix}visa`}
          value={plan.visaId}
          options={o.visas
            .filter((v) => v.active)
            .map((v) => ({ id: v.id, label: v.code }))}
          fallbackLabel={plan.visaId ?? ""}
          placeholder={t.pick}
          onChange={(visaId) => set({ visaId })}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${prefix}program`} className={fieldLabel}>
          {t.program}
        </label>
        <CatalogCombobox
          id={`${prefix}program`}
          value={plan.universityProgramId}
          options={o.programs
            .filter((p) => !p.retired)
            .map((p) => ({
              id: p.id,
              label: `${p.university.name} · ${p.name}`,
            }))}
          fallbackLabel={plan.universityProgramId ?? ""}
          placeholder={t.optional}
          onChange={(universityProgramId) => set({ universityProgramId })}
        />
      </div>
      <Button
        type="button"
        disabled={!(plan.routeId && plan.visaId)}
        onClick={() => setOpen(true)}
      >
        {t.show}
      </Button>
      {open && (
        <PreviewSheet
          plan={plan}
          summary={summary}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
