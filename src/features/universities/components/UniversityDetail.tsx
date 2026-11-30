"use client";

import { useRef, useState, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import type { CatalogProgram } from "../catalog-schemas";
import { restoreProgram, retireProgram } from "../actions";
import { formatDate, formatKrw, formatTimestamp, label } from "../format";
import {
  CatalogNotFoundError,
  invalidateUniversity,
  reloadUniversity,
  useUniversity,
} from "../queries";
import { ProgramDialog } from "./ProgramDialog";
import { UniversityDialog } from "./UniversityDialog";

function Panel({
  title,
  action,
  flush = false,
  children,
}: {
  title: string;
  action?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-4">
        <CardTitle>{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className={flush ? "p-0" : undefined}>
        {children}
      </CardContent>
    </Card>
  );
}

function InfoRows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="divide-y">
      {rows.map(({ label, value }) => (
        <div
          key={label}
          className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-4 sm:gap-3"
        >
          <dt className="text-xs font-semibold leading-5 text-primary-hover">
            {label}
          </dt>
          <dd className="text-sm leading-5 wrap-anywhere sm:col-span-3">
            {value || "—"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const columns = [
  "route",
  "degree",
  "departments",
  "fields",
  "topik",
  "bankProof",
  "deadline",
  "status",
  "checked",
  "actions",
] as const;

export function UniversityDetail({ id }: { id: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const queryClient = useQueryClient();
  const { data: university, error } = useUniversity(id);
  const [editingUniversity, setEditingUniversity] = useState(false);
  // A program to edit, "new" for the add dialog, null for none.
  const [editing, setEditing] = useState<CatalogProgram | "new" | null>(null);
  // Open apart from `editing`, so the title keeps its text while the dialog fades out.
  const [programOpen, setProgramOpen] = useState(false);
  const [retiring, setRetiring] = useState<CatalogProgram | null>(null);
  const busy = useRef(false); // sync guard for retire / restore
  const [busyId, setBusyId] = useState<string | null>(null);
  const [retireOpen, setRetireOpen] = useState(false);
  if (error instanceof CatalogNotFoundError) notFound();
  if (error) throw error;
  if (!university)
    return (
      <main id="main-content">
        <WorkspacePageHeader
          title={<SkeletonBlock className="h-8 w-56" />}
          breadcrumbLabel={dictionary.sidebar.universities}
          breadcrumbs={[
            { label: dictionary.sidebar.universities, href: "/universities" },
          ]}
        />
        <div aria-busy="true" className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
          <LoadingStatus />
          <Panel
            title={t.facts.title}
            action={
              <Button type="button" variant="outline" size="sm" disabled>
                <Pencil aria-hidden="true" />
                {t.edit}
              </Button>
            }
          >
            <dl className="divide-y">
              {(
                [
                  "nameKo",
                  "city",
                  "region",
                  "ownership",
                  "regionalVisa",
                ] as const
              ).map((key) => (
                <div
                  key={key}
                  className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-4 sm:gap-3"
                >
                  <dt className="text-xs font-semibold leading-5 text-primary-hover">
                    {t.facts[key]}
                  </dt>
                  <dd className="sm:col-span-3">
                    <SkeletonBlock className="h-5 w-full max-w-md" />
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Panel
            title={t.programsLabel}
            flush
            action={
              <Button type="button" size="sm" disabled>
                <Plus aria-hidden="true" />
                {t.addProgram}
              </Button>
            }
          >
            <TableSkeleton
              label={t.programsLabel}
              className="min-w-5xl text-sm leading-5"
              columns={columns.map((key) => ({
                label: t.programColumns[key],
                placeholder:
                  key === "status"
                    ? "badge"
                    : key === "actions"
                      ? "button"
                      : "text",
                width: key === "actions" ? "w-32" : "w-24",
              }))}
            />
          </Panel>
        </div>
      </main>
    );
  const { programs } = university;

  // Retire (after the confirm dialog) or restore; a stale version reloads the page and says so.
  async function setRetired(program: CatalogProgram, retire: boolean) {
    if (busy.current) return;
    busy.current = true;
    setBusyId(program.id);
    try {
      const result = await (retire ? retireProgram : restoreProgram)({
        id: program.id,
        expectedVersion: program.version,
      });
      if (result.ok) {
        await invalidateUniversity(queryClient, id);
        toast.success(retire ? t.retire.done : t.retire.restored);
      } else if (result.error === "STALE_VERSION") {
        await reloadUniversity(queryClient, id);
        toast.error(t.editor.stale);
      } else toast.error(t.editor.failed);
    } catch {
      toast.error(t.editor.failed);
    }
    busy.current = false;
    setBusyId(null);
    setRetireOpen(false);
  }

  const bankProof = (program: CatalogProgram) =>
    program.bankProofKrw !== null ? (
      formatKrw(program.bankProofKrw)
    ) : program.routeBankProofKrw !== null ? (
      <>
        {formatKrw(program.routeBankProofKrw)}{" "}
        <Badge variant="secondary" className="text-xs">
          {t.routeMarker}
        </Badge>
      </>
    ) : (
      "—"
    );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={university.name}
        breadcrumbLabel={dictionary.sidebar.universities}
        breadcrumbs={[
          { label: dictionary.sidebar.universities, href: "/universities" },
          { label: university.name },
        ]}
      />
      <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
        <Panel
          title={t.facts.title}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditingUniversity(true)}
            >
              <Pencil aria-hidden="true" />
              {t.edit}
            </Button>
          }
        >
          <InfoRows
            rows={[
              { label: t.facts.nameKo, value: university.nameKo ?? "" },
              { label: t.facts.city, value: university.city ?? "" },
              {
                label: t.facts.region,
                value: university.region ? t.region[university.region] : "",
              },
              {
                label: t.facts.ownership,
                value: university.ownership
                  ? t.ownership[university.ownership]
                  : "",
              },
              {
                label: t.facts.regionalVisa,
                value: university.regionalVisa ? t.facts.yes : t.facts.no,
              },
            ]}
          />
          <p className="mt-4 text-xs text-muted-foreground">
            {university.updatedAt
              ? (university.updatedByName ? t.lastChanged : t.lastChangedNoName)
                  .replace("{name}", university.updatedByName ?? "")
                  .replace("{date}", formatTimestamp(university.updatedAt))
              : t.neverChanged}
          </p>
        </Panel>
        <Panel
          flush
          action={
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setEditing("new");
                setProgramOpen(true);
              }}
            >
              <Plus aria-hidden="true" />
              {t.addProgram}
            </Button>
          }
          title={t.programsTitle.replace(
            "{count}",
            String(programs.filter((p) => !p.retiredAt).length),
          )}
        >
          {programs.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t.noProgramsList}
            </p>
          ) : (
            <Table
              className="min-w-5xl text-sm leading-5"
              aria-label={t.programsLabel}
              compact
            >
              <TableHeader>
                <TableRow>
                  {columns.map((key) => (
                    <TableHead key={key}>{t.programColumns[key]}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {programs.map((program) => {
                  const noFields = program.fields.length === 0;
                  const retired = program.retiredAt !== null;
                  return (
                    <TableRow
                      key={program.id}
                      className={retired ? "text-muted-foreground" : undefined}
                    >
                      <TableCell className="align-top">
                        <p className="font-semibold wrap-anywhere">
                          {label(t.routes, program.routeId)}
                        </p>
                        {program.name && (
                          <p className="text-xs wrap-anywhere">
                            {program.name}
                          </p>
                        )}
                        {(program.source || program.note) && (
                          <div className="mt-1 space-y-0.5 text-xs font-normal text-muted-foreground wrap-anywhere">
                            {program.source && (
                              <p>
                                {t.source}: {program.source}
                              </p>
                            )}
                            {program.note && (
                              <p>
                                {t.note}: {program.note}
                              </p>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        {label(t.degrees, program.degree)}
                      </TableCell>
                      <TableCell className="align-top wrap-anywhere">
                        {program.departments.join(", ") || "—"}
                      </TableCell>
                      <TableCell className="align-top">
                        {noFields ? (
                          <Badge variant="warning" className="text-xs">
                            {t.allFields}
                          </Badge>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {program.fields.map((field) => (
                              <Badge
                                key={field}
                                variant="secondary"
                                className="text-xs"
                              >
                                {field}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="align-top wrap-anywhere">
                        {program.topikRequirement ?? program.minTopik ?? "—"}
                      </TableCell>
                      <TableCell className="align-top">
                        {bankProof(program)}
                      </TableCell>
                      <TableCell className="align-top">
                        <p>{formatDate(program.deadline)}</p>
                        {program.rounds && (
                          <p className="mt-1 text-xs text-muted-foreground wrap-anywhere">
                            {program.rounds}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge
                            variant={
                              program.confirmed ? "success" : "destructive"
                            }
                            className="text-xs"
                          >
                            {program.confirmed ? t.confirmed : t.needsCheck}
                          </Badge>
                          {retired && (
                            <Badge variant="secondary" className="text-xs">
                              {t.retired}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap">
                        {formatDate(program.checkedAt)}
                        {program.updatedAt && (
                          <p className="mt-1 text-xs wrap-anywhere">
                            {(program.updatedByName
                              ? t.lastChanged
                              : t.lastChangedNoName
                            )
                              .replace("{name}", program.updatedByName ?? "")
                              .replace(
                                "{date}",
                                formatTimestamp(program.updatedAt),
                              )}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap">
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditing(program);
                              setProgramOpen(true);
                            }}
                          >
                            {t.edit}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busyId !== null}
                            onClick={() =>
                              retired
                                ? void setRetired(program, false)
                                : (setRetiring(program), setRetireOpen(true))
                            }
                          >
                            {retired ? t.retire.restore : t.retire.action}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Panel>
      </div>
      <UniversityDialog
        open={editingUniversity}
        onOpenChange={setEditingUniversity}
        university={university}
      />
      <ProgramDialog
        open={programOpen}
        onOpenChange={setProgramOpen}
        university={university}
        program={editing === "new" ? null : editing}
      />
      <ConfirmDialog
        open={retireOpen}
        onOpenChange={setRetireOpen}
        title={t.retire.title}
        description={t.retire.description}
        cancelLabel={t.editor.cancel}
        confirmLabel={t.retire.action}
        pendingLabel={t.retire.pending}
        isPending={busyId !== null}
        onConfirm={() => retiring && void setRetired(retiring, true)}
      />
    </main>
  );
}
