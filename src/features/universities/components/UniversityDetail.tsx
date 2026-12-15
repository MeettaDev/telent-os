"use client";

import { useRef, useState, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Lock, MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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
import type {
  CatalogProgram,
  CatalogUniversityHistoryPage,
} from "../catalog-schemas";
import { restoreProgram, retireProgram } from "../actions";
import { formatDate, formatKrw, formatTimestamp, label } from "../format";
import { programName } from "../program-types";
import { useRouteNames } from "../route-names";
import { fill, historyLines } from "../history";
import {
  CatalogNotFoundError,
  invalidateUniversity,
  reloadUniversity,
  useCurrencyRate,
  useUniversity,
  universityKeys,
  useUniversityHistory,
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

// Label / value rows split by thin dividers, as in the design. `trailing` is a chip at the row's end.
// `className` styles each row (e.g. its columns) and `labelClassName` its label.
type RowItem = {
  label: string;
  value: ReactNode;
  trailing?: ReactNode;
};
const CAPS = "text-xs font-semibold uppercase tracking-wide";
function Rows({
  rows,
  muted = false,
  className,
  labelClassName = "text-sm",
}: {
  rows: RowItem[];
  muted?: boolean;
  className?: string;
  labelClassName?: string;
}) {
  const withChip = rows.some((r) => r.trailing);
  return (
    <dl className="divide-y">
      {rows.map(({ label, value, trailing }) => (
        <div
          key={label}
          className={cn(
            "grid gap-1 py-3 first:pt-1 last:pb-1 sm:gap-4",
            withChip
              ? "sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center"
              : "sm:grid-cols-[10rem_minmax(0,1fr)]",
            className,
          )}
        >
          <dt className={cn("leading-5 text-muted-foreground", labelClassName)}>
            {label}
          </dt>
          <dd
            className={cn(
              "whitespace-pre-line text-sm leading-5 wrap-anywhere",
              muted ? "text-muted-foreground" : "font-medium",
            )}
          >
            {value || "—"}
          </dd>
          {withChip && <dd className="sm:justify-self-end">{trailing}</dd>}
        </div>
      ))}
    </dl>
  );
}

const distinct = (values: (string | null)[]) => [
  ...new Set(values.filter((v): v is string => !!v)),
];

function HistoryPage({
  id,
  page,
  more,
  onMore,
  firstIsLatest,
}: {
  id: string;
  page: number;
  more: boolean;
  onMore: () => void;
  firstIsLatest: boolean;
}) {
  const { dictionary } = useLocale();
  const { routes } = useRouteNames();
  const t = dictionary.universityWorkspace;
  const d = t.detail;
  const { data, error, refetch } = useUniversityHistory(id, page);

  // Rows already shown on an earlier page (a save in between shifts the pages).
  const queryClient = useQueryClient();
  const earlier = new Set<string>();
  for (let p = 1; p < page; p++)
    for (const r of queryClient.getQueryData<CatalogUniversityHistoryPage>(
      universityKeys.history(id, p),
    )?.rows ?? [])
      earlier.add(r.id);

  if (error)
    return (
      <div className="flex flex-wrap items-center gap-3 py-2">
        <p className="text-sm text-muted-foreground">{d.historyError}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
        >
          {d.historyRetry}
        </Button>
      </div>
    );
  if (!data)
    return (
      <div aria-busy="true" className="space-y-4 pt-1">
        <LoadingStatus />
        {[0, 1, 2].map((i) => (
          <SkeletonBlock key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  if (data.rows.length === 0 && page === 1)
    return <EmptyText>{d.historyEmpty}</EmptyText>;
  return (
    <>
      <ul className="space-y-4 pt-1">
        {data.rows
          .filter((row) => !earlier.has(row.id))
          .map((row, i) => {
            const lines = historyLines(row, dictionary, routes);
            const version = row.after.version;
            return (
              <li key={row.id} className="flex items-start gap-3">
                {row.programId === null && version !== undefined && (
                  <Badge
                    variant={firstIsLatest && i === 0 ? "tint" : "secondary"}
                    className="min-w-9 shrink-0"
                  >
                    {fill(d.historyVersion, { n: String(version) })}
                  </Badge>
                )}
                <div className="min-w-0 text-sm">
                  {row.programName && (
                    <p className="font-semibold wrap-anywhere">
                      {row.programName}
                    </p>
                  )}
                  {lines.length === 0 ? (
                    <p className="text-muted-foreground">{d.historyNoDetail}</p>
                  ) : (
                    lines.map((line) => (
                      <p
                        key={line.kind === "text" ? line.text : line.label}
                        className="mt-1 first:mt-0 wrap-anywhere"
                      >
                        {line.kind === "text"
                          ? line.text
                          : `${line.label}: ${line.before}\u00A0→\u00A0${line.after}`}
                      </p>
                    ))
                  )}
                  <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                    {fill(row.changedByName ? d.historyBy : d.historyOn, {
                      name: row.changedByName ?? "",
                      date: formatTimestamp(row.changedAt),
                    })}
                  </p>
                </div>
              </li>
            );
          })}
      </ul>
      {more && data.page * data.pageSize < data.total && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4"
          onClick={onMore}
        >
          {d.showMore}
        </Button>
      )}
    </>
  );
}

function HistoryPanel({ id }: { id: string }) {
  const { dictionary } = useLocale();
  const [pages, setPages] = useState(1);
  return (
    <Panel title={dictionary.universityWorkspace.detail.historyTitle}>
      {Array.from({ length: pages }, (_, i) => (
        <HistoryPage
          key={i}
          id={id}
          page={i + 1}
          more={i + 1 === pages}
          onMore={() => setPages(i + 2)}
          firstIsLatest={i === 0}
        />
      ))}
    </Panel>
  );
}

type SkeletonKind = "programs" | "rows" | "people";

/** A card whose title and rows are placeholders shaped like the loaded content. */
function SkeletonPanel({ kind, rows }: { kind: SkeletonKind; rows: number }) {
  return (
    <Card className="min-w-0">
      <CardHeader className="min-h-12 flex-row items-center justify-between gap-3 pb-2">
        <SkeletonBlock className="h-5 w-32" />
        {kind === "programs" && (
          <SkeletonBlock className="h-8 w-32 rounded-md" />
        )}
      </CardHeader>
      <CardContent className="pt-0">
        <div className={kind === "people" ? "space-y-3 pt-1" : "divide-y"}>
          {Array.from({ length: rows }, (_, i) =>
            kind === "programs" ? (
              <div
                key={i}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 py-4 first:pt-2 last:pb-1 md:grid-cols-[minmax(0,1fr)_7rem_6rem_7rem_auto]"
              >
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-5 w-3/4" />
                  <SkeletonBlock className="h-4 w-1/2" />
                </div>
                <SkeletonBlock className="hidden h-5 w-full md:block" />
                <SkeletonBlock className="hidden h-5 w-full md:block" />
                <SkeletonBlock className="hidden h-5 w-full md:block" />
                <SkeletonBlock className="size-9 rounded-md md:order-last" />
              </div>
            ) : kind === "rows" ? (
              <div
                key={i}
                className="grid gap-1 py-3 first:pt-1 last:pb-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"
              >
                <SkeletonBlock className="h-5 w-24" />
                <SkeletonBlock className="h-5 w-2/3" />
              </div>
            ) : (
              <div key={i} className="flex items-center gap-3">
                <SkeletonBlock className="size-9 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <SkeletonBlock className="h-4 w-32" />
                  <SkeletonBlock className="h-3 w-24" />
                </div>
              </div>
            ),
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function UniversityDetail({ id }: { id: string }) {
  const { dictionary, locale } = useLocale();
  const { routeName } = useRouteNames();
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
          title={<SkeletonBlock className="h-8 w-56 max-w-full" />}
          description={<SkeletonBlock className="h-4 w-72 max-w-full" />}
          actions={
            <>
              <SkeletonBlock className="h-6 w-20 rounded-full" />
              <SkeletonBlock className="h-9 w-36 rounded-md" />
              <SkeletonBlock className="h-9 w-20 rounded-md" />
            </>
          }
          breadcrumbLabel={dictionary.sidebar.universities}
          back={{
            href: "/universities",
            label: dictionary.sidebar.universities,
          }}
          breadcrumbs={[
            { label: dictionary.sidebar.universities, href: "/universities" },
          ]}
        />
        <div aria-busy="true">
          <LoadingStatus />
          {layout(
            <>
              <SkeletonPanel kind="programs" rows={3} />
              <SkeletonPanel kind="rows" rows={4} />
              <SkeletonPanel kind="rows" rows={4} />
            </>,
            <>
              <SkeletonPanel kind="people" rows={3} />
              <SkeletonPanel kind="rows" rows={2} />
              <SkeletonPanel kind="rows" rows={3} />
            </>,
          )}
        </div>
      </main>
    );
  const { programs } = university;
  const live = programs.filter((p) => !p.retiredAt);
  // "Route · Degree" (degree left out when unset): offerings of one route stay apart.
  const offeringTitle = (program: CatalogProgram) => {
    const route = routeName(program.routeId);
    const degree = program.degree ? label(t.degrees, program.degree) : null;
    // A route named "… associate degree" already says its degree.
    const named = degree && route.toLowerCase().includes(degree.toLowerCase());
    return [route, degree && !named ? degree : null]
      .filter(Boolean)
      .join(" · ");
  };
  const programTypeName = (type: CatalogProgram["programType"]) =>
    type ? programName(type, locale) : null;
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
  const guidelineUrl = university.guidelineUrl?.startsWith("https://")
    ? university.guidelineUrl
    : null;
  const range = (from: string | null, to: string | null) =>
    from || to
      ? `${from ? formatDate(from) : "—"} – ${to ? formatDate(to) : "—"}`
      : "";
  const intakeRows: RowItem[] = [
    {
      label: d.intakeRows.window,
      value: range(university.applicationOpens, university.applicationCloses),
      trailing: university.applicationCloses && (
        <Badge variant="tint" className="text-xs">
          {d.byDate.replace("{date}", formatDate(university.applicationCloses))}
        </Badge>
      ),
    },
    { label: d.intakeRows.interview, value: university.interviewNote },
    { label: d.intakeRows.result, value: university.resultNote },
    {
      label: d.intakeRows.tuitionDeadline,
      value: university.tuitionDeadlineNote,
    },
    { label: d.intakeRows.coa, value: university.admissionCertificateNote },
    { label: d.intakeRows.orientation, value: university.orientationNote },
  ];
  const hasIntake = intakeRows.some((r) => r.value);
  const contactRows: RowItem[] = [
    { label: d.contactRows.office, value: university.contactOffice },
    { label: d.contactRows.channel, value: university.contactChannel },
    { label: d.contactRows.last, value: university.contactLast },
  ];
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
        void queryClient.invalidateQueries({
          queryKey: universityKeys.programsAll(),
        });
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
    [d.lengthLabel, program.length ?? ""],
    [d.seatsLabel, program.seats === null ? "" : String(program.seats)],
    [
      d.studentsLabel,
      program.studentCount === 0 ? "" : String(program.studentCount),
    ],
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
        back={{ href: "/universities", label: dictionary.sidebar.universities }}
        breadcrumbs={[
          { label: dictionary.sidebar.universities, href: "/universities" },
          { label: university.name },
        ]}
        actions={
          <>
            <Badge variant={badge.variant}>{badge.text}</Badge>
            {guidelineUrl && (
              <a
                href={guidelineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "outline" })}
              >
                {d.openGuideline}
                <ExternalLink aria-hidden="true" />
              </a>
            )}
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
                        "space-y-2 py-4 first:pt-2 last:pb-1",
                        retired && "text-muted-foreground",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold leading-5 text-foreground wrap-anywhere">
                            {offeringTitle(program)}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                            {[programTypeName(program.programType), visa].some(
                              Boolean,
                            ) && (
                              <span className="text-sm text-muted-foreground wrap-anywhere">
                                {[programTypeName(program.programType), visa]
                                  .filter(Boolean)
                                  .join(" · ")}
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
                              aria-label={`${t.programColumns.actions}: ${offeringTitle(program)}`}
                              className="shrink-0"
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
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {program.departments.length === 0 ? (
                          <span className="text-sm text-muted-foreground">
                            {d.noDepartments}
                          </span>
                        ) : (
                          program.departments.map((name) => {
                            const inUse = program.departmentsInUse.some(
                              (n) =>
                                n.trim().toLowerCase() ===
                                name.trim().toLowerCase(),
                            );
                            return (
                              <Badge
                                key={name}
                                variant="secondary"
                                className="max-w-full gap-1 text-xs font-medium wrap-anywhere whitespace-normal"
                                title={
                                  inUse ? t.departmentPicker.locked : undefined
                                }
                              >
                                {inUse && (
                                  <Lock
                                    aria-hidden="true"
                                    className="size-3 shrink-0"
                                  />
                                )}
                                {name}
                                {inUse && (
                                  <span className="sr-only">
                                    {t.departmentPicker.locked}
                                  </span>
                                )}
                              </Badge>
                            );
                          })
                        )}
                      </div>
                      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                        {programDetails(program).map(([name, value]) => (
                          <div key={name} className="min-w-0">
                            <dt className="text-xs font-semibold text-muted-foreground">
                              {name}
                            </dt>
                            <dd
                              className={cn(
                                "wrap-anywhere",
                                value
                                  ? "text-foreground"
                                  : "text-muted-foreground",
                              )}
                            >
                              {value || "—"}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <Panel
            title={
              university.intakeLabel
                ? d.intakeNamed.replace("{label}", university.intakeLabel)
                : d.intakeTitle
            }
          >
            {hasIntake ? (
              <Rows rows={intakeRows} />
            ) : (
              <>
                <EmptyText>{d.intakeEmpty}</EmptyText>
                <Rows
                  muted
                  rows={intakeRows.map((r) => ({ label: r.label, value: "—" }))}
                />
              </>
            )}
          </Panel>
          <Panel title={d.requirementsTitle}>
            <Rows
              labelClassName={CAPS}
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
                { label: d.req.documents, value: university.documents },
                { label: d.req.legalization, value: university.legalization },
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
                                routeName(student.routeId),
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
            {contactRows.some((r) => r.value) ? (
              <Rows
                className="sm:grid-cols-[5.5rem_minmax(0,1fr)]"
                labelClassName={CAPS}
                rows={contactRows}
              />
            ) : (
              <EmptyText>{d.noContacts}</EmptyText>
            )}
          </Panel>
          <HistoryPanel id={id} />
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
        universityId={university.id}
        universityName={university.name}
        visas={university.visas}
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
