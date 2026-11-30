"use client";

import { useRef, useState, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import type { CatalogProgram } from "../catalog-schemas";
import { restoreProgram, retireProgram } from "../actions";
import { formatDate, formatKrw, formatTimestamp, label } from "../format";
import {
  CatalogNotFoundError,
  invalidateUniversity,
  reloadUniversity,
  useCurrencyRate,
  useUniversity,
} from "../queries";
import { ProgramDialog } from "./ProgramDialog";
import { UniversityDialog } from "./UniversityDialog";

function Panel({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader className="min-h-12 flex-row flex-wrap items-center justify-between gap-3 pb-2">
        <CardTitle>{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className="pt-0">{children}</CardContent>
    </Card>
  );
}

const EmptyText = ({ children }: { children: ReactNode }) => (
  <p className="py-2 text-sm text-muted-foreground">{children}</p>
);

// Label / value rows split by thin dividers, as in the design.
function Rows({
  rows,
  muted = false,
}: {
  rows: { label: string; value: ReactNode; hint?: string }[];
  muted?: boolean;
}) {
  return (
    <dl className="divide-y">
      {rows.map(({ label, value, hint }) => (
        <div
          key={label}
          className="grid gap-1 py-3 first:pt-1 last:pb-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"
        >
          <dt className="text-xs font-semibold leading-5 text-muted-foreground">
            {label}
          </dt>
          <dd
            className={cn(
              "text-sm leading-5 wrap-anywhere",
              muted ? "text-muted-foreground" : "font-medium",
            )}
          >
            {value || "—"}
            {hint && (
              <span className="ms-2 text-xs font-normal text-muted-foreground">
                {hint}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const distinct = (values: (string | null)[]) => [
  ...new Set(values.filter((v): v is string => !!v)),
];

function SkeletonPanel({ title, rows }: { title: string; rows: number }) {
  return (
    <Panel title={title}>
      <div className="space-y-4 pt-2">
        {Array.from({ length: rows }, (_, i) => (
          <SkeletonBlock key={i} className="h-5 w-full" />
        ))}
      </div>
    </Panel>
  );
}

export function UniversityDetail({ id }: { id: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.universityWorkspace;
  const d = t.detail;
  const queryClient = useQueryClient();
  const { data: university, error } = useUniversity(id);
  const { data: rate } = useCurrencyRate();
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
  const layout = (main: ReactNode, side: ReactNode) => (
    <div className="grid gap-5 px-4 pb-10 md:px-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:px-8">
      <div className="min-w-0 space-y-5">{main}</div>
      <div className="min-w-0 space-y-5">{side}</div>
    </div>
  );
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
        <div aria-busy="true">
          <LoadingStatus />
          {layout(
            <>
              <SkeletonPanel title={t.programsLabel} rows={4} />
              <SkeletonPanel title={d.intakeTitle} rows={4} />
              <SkeletonPanel title={d.requirementsTitle} rows={4} />
            </>,
            <>
              <SkeletonPanel title={d.studentsTitle} rows={3} />
              <SkeletonPanel title={d.contactsTitle} rows={2} />
              <SkeletonPanel title={d.historyTitle} rows={2} />
            </>,
          )}
        </div>
      </main>
    );
  const { programs } = university;
  const live = programs.filter((p) => !p.retiredAt);
  const visaCode = (program: CatalogProgram) =>
    university.visas.find((v) => v.id === program.visaId)?.code ?? null;
  const mmk = (krw: number) =>
    rate
      ? " " +
        d.inMmk.replace(
          "{amount}",
          Math.round(krw * rate.perKrw).toLocaleString("en-US"),
        )
      : "";
  const topik = distinct(
    live.map(
      (p) =>
        p.topikRequirement ??
        (p.minTopik === null
          ? null
          : d.topikLevel.replace("{n}", String(p.minTopik))),
    ),
  );
  const bankAmounts = [
    ...new Set(
      live
        .map((p) => p.bankProofKrw ?? p.routeBankProofKrw)
        .filter((v): v is number => v !== null),
    ),
  ];
  const fees = [
    ...new Set(
      live
        .map((p) => p.applicationFeeKrw)
        .filter((v): v is number => v !== null),
    ),
  ];
  const { verified } = university;
  const badge =
    verified.status === "verified"
      ? {
          variant: "success" as const,
          text: d.verified.replace("{date}", formatDate(verified.checkedAt)),
        }
      : verified.status === "needsCheck"
        ? {
            variant: "warning" as const,
            text: d.needsCheckOn.replace(
              "{date}",
              formatDate(verified.checkedAt),
            ),
          }
        : { variant: "secondary" as const, text: d.noProgramsBadge };
  const facts = [
    university.nameKo,
    university.city,
    university.region ? t.region[university.region] : null,
    university.ownership ? t.ownership[university.ownership] : null,
    university.regionalVisa ? t.facts.regionalVisa : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const lastChanged = university.updatedAt
    ? (university.updatedByName ? t.lastChanged : t.lastChangedNoName)
        .replace("{name}", university.updatedByName ?? "")
        .replace("{date}", formatTimestamp(university.updatedAt))
    : t.neverChanged;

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

  const programDetails = (program: CatalogProgram) => [
    [t.program.departments, program.departments.join(", ")],
    [
      t.program.fields,
      program.fields
        .map((f) => (t.fields as Record<string, string>)[f] ?? f)
        .join(", "),
    ],
    [
      t.programColumns.topik,
      String(program.topikRequirement ?? program.minTopik ?? ""),
    ],
    [
      t.programColumns.bankProof,
      program.bankProofKrw !== null
        ? formatKrw(program.bankProofKrw)
        : program.routeBankProofKrw !== null
          ? `${formatKrw(program.routeBankProofKrw)} (${t.routeMarker})`
          : "",
    ],
    [
      t.program.tuition,
      program.tuitionKrw !== null ? formatKrw(program.tuitionKrw) : "",
    ],
    [
      t.program.applicationFee,
      program.applicationFeeKrw !== null
        ? formatKrw(program.applicationFeeKrw)
        : "",
    ],
    [
      t.programColumns.deadline,
      program.deadline ? formatDate(program.deadline) : "",
    ],
    [t.program.rounds, program.rounds ?? ""],
    [t.program.selection, program.selection ?? ""],
    [
      t.programColumns.checked,
      program.checkedAt ? formatDate(program.checkedAt) : "",
    ],
    [t.source, program.source ?? ""],
    [t.note, program.note ?? ""],
  ];

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={university.name}
        description={facts || undefined}
        breadcrumbLabel={dictionary.sidebar.universities}
        breadcrumbs={[
          { label: dictionary.sidebar.universities, href: "/universities" },
          { label: university.name },
        ]}
        actions={
          <>
            <Badge variant={badge.variant}>{badge.text}</Badge>
            <Button type="button" onClick={() => setEditingUniversity(true)}>
              {t.edit}
            </Button>
          </>
        }
      />
      {layout(
        <>
          <Panel
            title={t.programsLabel}
            action={
              <Button
                type="button"
                variant="outline"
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
          >
            {programs.length === 0 ? (
              <EmptyText>{t.noProgramsList}</EmptyText>
            ) : (
              <ul className="divide-y" aria-label={t.programsLabel}>
                {programs.map((program) => {
                  const retired = program.retiredAt !== null;
                  const visa = visaCode(program);
                  return (
                    <li
                      key={program.id}
                      className={cn(
                        "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 py-4 first:pt-2 last:pb-1 md:grid-cols-[minmax(0,1fr)_7rem_6rem_7rem_auto]",
                        retired && "text-muted-foreground",
                      )}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold leading-5 text-foreground wrap-anywhere">
                          {program.name || label(t.routes, program.routeId)}
                        </p>
                        <p className="mt-0.5 text-sm text-muted-foreground wrap-anywhere">
                          {[label(t.routes, program.routeId), visa]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden">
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
                            aria-label={`${t.programColumns.actions}: ${program.name}`}
                            className="md:order-last"
                          >
                            <MoreHorizontal aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => {
                              setEditing(program);
                              setProgramOpen(true);
                            }}
                          >
                            {t.edit}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={busyId !== null}
                            onSelect={() =>
                              retired
                                ? void setRetired(program, false)
                                : (setRetiring(program), setRetireOpen(true))
                            }
                          >
                            {retired ? t.retire.restore : t.retire.action}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <div className="col-span-2 flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium md:contents">
                        <span className="md:self-center">
                          {[visa, program.length].filter(Boolean).join(" · ") ||
                            "—"}
                        </span>
                        <span className="md:self-center">
                          {program.seats === null
                            ? "—"
                            : d.seats.replace("{n}", String(program.seats))}
                        </span>
                        <span className="md:self-center md:text-end">
                          {program.studentCount === 0
                            ? "—"
                            : (program.studentCount === 1
                                ? d.oneStudent
                                : d.students
                              ).replace("{n}", String(program.studentCount))}
                        </span>
                      </div>
                      <details className="group col-span-full text-sm">
                        <summary className="inline-flex cursor-pointer select-none rounded-sm text-xs font-semibold text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {d.details}
                        </summary>
                        <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                          {programDetails(program).map(([name, value]) => (
                            <div key={name} className="min-w-0">
                              <dt className="text-xs font-semibold text-muted-foreground">
                                {name}
                              </dt>
                              <dd className="wrap-anywhere text-foreground">
                                {value || "—"}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <Panel title={d.intakeTitle}>
            <EmptyText>{d.intakeEmpty}</EmptyText>
            <Rows
              muted
              rows={(
                [
                  "window",
                  "interview",
                  "result",
                  "tuitionDeadline",
                  "coa",
                  "orientation",
                ] as const
              ).map((key) => ({ label: d.intakeRows[key], value: "—" }))}
            />
          </Panel>
          <Panel title={d.requirementsTitle}>
            <Rows
              rows={[
                { label: d.req.topik, value: topik.join(" · ") },
                {
                  label: d.req.bankProof,
                  value: bankAmounts
                    .map((krw) => formatKrw(krw) + mmk(krw))
                    .join(" · "),
                },
                {
                  label: d.req.applicationFee,
                  value: fees.map(formatKrw).join(" · "),
                },
                { label: d.req.documents, value: "—", hint: d.addedLater },
                { label: d.req.legalization, value: "—", hint: d.addedLater },
              ]}
            />
          </Panel>
        </>,
        <>
          <Panel title={d.studentsTitle}>
            {university.students.length === 0 ? (
              <EmptyText>{d.noStudents}</EmptyText>
            ) : (
              <ul className="space-y-3 pt-1">
                {university.students.map((student) => (
                  <li key={`${student.userId}-${student.routeId}`}>
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-tint text-sm font-semibold text-primary-hover"
                      >
                        {[...student.name][0]?.toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold wrap-anywhere">
                          {student.name}
                        </span>
                        <span className="block text-xs text-muted-foreground wrap-anywhere">
                          {student.routeId
                            ? d.savedRoute.replace(
                                "{route}",
                                label(t.routes, student.routeId),
                              )
                            : d.saved}
                        </span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel
            title={d.contactsTitle}
            action={<Badge variant="secondary">{d.internal}</Badge>}
          >
            <EmptyText>{d.noContacts}</EmptyText>
          </Panel>
          <Panel title={d.historyTitle}>
            <div className="flex items-start gap-3 pt-1">
              <Badge variant="tint" className="shrink-0">
                v{university.version}
              </Badge>
              <p className="text-sm wrap-anywhere">{lastChanged}</p>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {d.fullHistoryLater}
            </p>
          </Panel>
        </>,
      )}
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
