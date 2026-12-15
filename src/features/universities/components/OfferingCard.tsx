"use client";

import { Lock, MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { CatalogProgram } from "../catalog-schemas";
import { programName } from "../program-types";

/** One offering of a university: title, program type and visa, status badges, departments and the detail grid. */
export function OfferingCard({
  program,
  title,
  visa,
  details,
  busy,
  onEdit,
  onRetire,
  onRestore,
}: {
  program: CatalogProgram;
  /** "Route · Degree". */
  title: string;
  visa: string | null;
  /** Label and value pairs; an empty value shows a dash. */
  details: string[][];
  /** A retire or restore is running: the menu action is disabled. */
  busy: boolean;
  onEdit: () => void;
  onRetire: () => void;
  onRestore: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.universityWorkspace;
  const d = t.detail;
  const retired = program.retiredAt !== null;
  const typeName = program.programType
    ? programName(program.programType, locale)
    : null;
  return (
    <li
      className={cn(
        "space-y-2 py-4 first:pt-2 last:pb-1",
        retired && "text-muted-foreground",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-5 text-foreground wrap-anywhere">
            {title}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {[typeName, visa].some(Boolean) && (
              <span className="text-sm text-muted-foreground wrap-anywhere">
                {[typeName, visa].filter(Boolean).join(" · ")}
              </span>
            )}
            {retired && (
              <Badge variant="secondary" className="text-xs">
                {t.retired}
              </Badge>
            )}
            {!program.confirmed && (
              <Badge variant="destructive" className="text-xs">
                {t.needsCheck}
              </Badge>
            )}
            {program.fields.length === 0 && (
              <Badge variant="warning" className="text-xs">
                {t.allFields}
              </Badge>
            )}
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`${t.programColumns.actions}: ${title}`}
              className="shrink-0"
            >
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>{t.edit}</DropdownMenuItem>
            <DropdownMenuItem
              disabled={busy}
              onSelect={retired ? onRestore : onRetire}
            >
              {retired ? t.retire.restore : t.retire.action}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {program.departments.length === 0 ? (
          <span className="text-sm text-muted-foreground">
            {d.noDepartments}
          </span>
        ) : (
          program.departments.map((name) => {
            const inUse = program.departmentsInUse.some(
              (n) => n.trim().toLowerCase() === name.trim().toLowerCase(),
            );
            return (
              <Badge
                key={name}
                variant="secondary"
                className="max-w-full gap-1 text-xs font-medium wrap-anywhere whitespace-normal"
                title={inUse ? t.departmentPicker.locked : undefined}
              >
                {inUse && (
                  <Lock aria-hidden="true" className="size-3 shrink-0" />
                )}
                {name}
                {inUse && (
                  <span className="sr-only">{t.departmentPicker.locked}</span>
                )}
              </Badge>
            );
          })
        )}
      </div>
      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {details.map(([name, value]) => (
          <div key={name} className="min-w-0">
            <dt className="text-xs font-semibold text-muted-foreground">
              {name}
            </dt>
            <dd
              className={cn(
                "wrap-anywhere",
                value ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {value || "—"}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
