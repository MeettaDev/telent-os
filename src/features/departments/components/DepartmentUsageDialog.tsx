"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Link2, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/providers/locale-provider";
import { CatalogNotFoundError } from "@/features/universities/queries";
import { label } from "@/features/universities/format";
import { programName } from "@/features/universities/program-types";
import { useDepartmentLinks } from "../queries";
import type { DepartmentLink } from "../schemas";
import { DepartmentLinkForm } from "./DepartmentLinkForm";
import { DepartmentUnlinkDialog } from "./DepartmentUnlinkDialog";

const linkClass =
  "rounded-sm font-semibold wrap-anywhere hover:text-primary-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** "Where it's used": every offering that links the department, as university to route (program type). */
export function DepartmentUsageDialog({
  id,
  name,
  onClose,
}: {
  id: string;
  /** The row's name, shown while the links load. */
  name: string;
  onClose: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.departmentsPage;
  const { data, error, refetch, isFetching } = useDepartmentLinks(id);
  const gone = error instanceof CatalogNotFoundError;
  const [linking, setLinking] = useState(false);
  const [unlinking, setUnlinking] = useState<DepartmentLink | null>(null);
  const departmentName = data?.department.name ?? name;
  const where = (link: DepartmentLink) =>
    [
      `${link.universityName} → ${link.routeName ?? t.noRoute}`,
      link.degree
        ? label(dictionary.universityWorkspace.degrees, link.degree)
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        closeLabel={t.close}
        className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto"
      >
        <DialogTitle>{linking ? t.linkTitle : t.usageTitle}</DialogTitle>
        <DialogDescription>
          {(linking ? t.linkDescription : t.usageDescription).replace(
            "{name}",
            departmentName,
          )}
        </DialogDescription>
        <div className="mt-5" aria-busy={!data && !error}>
          {data && linking ? (
            <DepartmentLinkForm
              department={data.department}
              onDone={() => setLinking(false)}
            />
          ) : error ? (
            <div role="alert" className="space-y-3 text-sm">
              <p className="text-destructive">
                {gone ? t.errors.gone : t.loadFailed}
              </p>
              {!gone && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isFetching}
                  onClick={() => void refetch()}
                >
                  {t.retry}
                </Button>
              )}
            </div>
          ) : !data ? (
            <div className="space-y-3" role="status">
              <span className="sr-only">{t.loadingUsage}</span>
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-12 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setLinking(true)}
              >
                <Link2 aria-hidden="true" />
                {t.linkButton}
              </Button>
              {data.links.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {t.usageEmpty}
                </p>
              ) : (
                <ul className="divide-y rounded-xl border">
                  {data.links.map((link) => (
                    <li
                      key={`${link.offeringId}`}
                      className="flex items-start gap-3 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link
                            href={`/universities/${encodeURIComponent(link.universityId)}`}
                            className={linkClass}
                          >
                            {link.universityName}
                          </Link>
                          <ArrowRight
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                          />
                        </div>
                        <p className="mt-0.5 wrap-anywhere">
                          {link.routeId ? (
                            <Link
                              href={`/routes/${encodeURIComponent(link.routeId)}`}
                              className={linkClass}
                            >
                              {link.routeName ?? link.routeId}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">
                              {t.noRoute}
                            </span>
                          )}
                          {link.degree && (
                            // The separator trails the route name (no-break space), so it never starts a line.
                            <>
                              <span className="text-muted-foreground">
                                {"\u00a0·"}
                              </span>{" "}
                              <span className="whitespace-nowrap text-muted-foreground">
                                {label(
                                  dictionary.universityWorkspace.degrees,
                                  link.degree,
                                )}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <span className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
                        <Badge variant="secondary" className="text-xs">
                          {link.programType
                            ? programName(link.programType, locale)
                            : t.noProgramType}
                        </Badge>
                        {link.retired && (
                          <Badge variant="warning" className="text-xs">
                            {t.retired}
                          </Badge>
                        )}
                        {link.inUse && (
                          <Badge variant="tint" className="gap-1 text-xs">
                            <Lock aria-hidden="true" className="size-3" />
                            {t.inUseBadge}
                          </Badge>
                        )}
                        {!link.inUse && (
                          <Button
                            type="button"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            aria-label={t.unlinkLabel.replace(
                              "{where}",
                              where(link),
                            )}
                            onClick={() => setUnlinking(link)}
                          >
                            {t.unlink}
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        {unlinking && data && (
          <DepartmentUnlinkDialog
            target={{
              departmentId: data.department.id,
              departmentName: data.department.name,
              offeringId: unlinking.offeringId,
              version: unlinking.version,
              where: where(unlinking),
            }}
            onClose={() => setUnlinking(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
