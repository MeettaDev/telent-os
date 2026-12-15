"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { LoaderCircle, Lock, Plus, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCatalogOptions } from "@/features/task-templates/queries";
import { useLocale } from "@/providers/locale-provider";
import { CatalogNotFoundError } from "@/features/universities/queries";
import { label } from "@/features/universities/format";
import { programName } from "@/features/universities/program-types";
import { useDepartmentLinks } from "../queries";
import {
  pickProgram,
  pickRoute,
  programKey,
  routeKey,
  routeOptions,
} from "../usage-filters";
import type { DepartmentLink } from "../schemas";
import { DepartmentLinkForm } from "./DepartmentLinkForm";
import { DepartmentUnlinkDialog } from "./DepartmentUnlinkDialog";

const linkClass =
  "rounded-sm font-semibold wrap-anywhere hover:text-primary-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** "Where it's used": every offering that links the department, as a table of university, route, degree, visa, program and status. */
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
  const visas = useCatalogOptions().data?.visas ?? [];
  // Filters live in component state, not the URL: a department has few links, so they are filtered here on
  // the loaded list and the page URL stays the department list's.
  const searchId = useId();
  const [input, setInput] = useState("");
  const [q, setQ] = useState("");
  const [program, setProgram] = useState("");
  const [route, setRoute] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQ(input.trim().normalize("NFC")), 500);
    return () => clearTimeout(timer);
  }, [input]);
  const links = data?.links ?? [];
  const f = t.usageFilter;
  const programOptions = [
    ...new Map(
      links.flatMap((l) =>
        l.programType
          ? [[l.programType.id, programName(l.programType, locale)] as const]
          : [],
      ),
    ),
  ].map(([value, label]) => ({ value, label }));
  if (links.some((l) => !l.programType))
    programOptions.push({ value: "none", label: t.noProgramType });
  const routeChoices = routeOptions(links, program, t.noRoute);
  const statusOptions = [
    { value: "active", label: f.active },
    { value: "inUse", label: t.inUseBadge },
    { value: "retired", label: t.retired },
  ];
  const needle = q.toLowerCase();
  const rows = links.filter(
    (l) =>
      (!needle ||
        l.universityName.toLowerCase().includes(needle) ||
        (l.routeName ?? "").toLowerCase().includes(needle)) &&
      (!program || programKey(l) === program) &&
      (!route || routeKey(l) === route) &&
      (!status ||
        (status === "active"
          ? !l.retired
          : status === "inUse"
            ? l.inUse
            : l.retired)),
  );
  const filtered = Boolean(q || input || program || route || status);
  const clear = () => {
    setInput("");
    setQ("");
    setProgram("");
    setRoute("");
    setStatus("");
  };
  // Toolbar stays in place but is off while loading and when there is nothing to filter.
  const off = !data || links.length === 0;
  const searching = input.trim().normalize("NFC") !== q;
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
        // A fixed frame: loading, empty, filtered and the link form all render inside it, so it never resizes.
        className="flex h-[90dvh] w-[calc(100vw-2rem)] max-w-5xl flex-col overflow-hidden p-5 sm:h-[min(40rem,90dvh)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pe-8">
          <div className="min-w-0 flex-1 basis-60">
            <DialogTitle>{linking ? t.linkTitle : t.usageTitle}</DialogTitle>
            <DialogDescription>
              {(linking ? t.linkDescription : t.usageDescription).replace(
                "{name}",
                departmentName,
              )}
            </DialogDescription>
          </div>
          {!linking && !error && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              disabled={!data}
              onClick={() => setLinking(true)}
            >
              <Plus aria-hidden="true" />
              {t.linkButton}
            </Button>
          )}
        </div>
        {!linking && !error && (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-80">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-3 size-4 text-muted-foreground"
              />
              <label htmlFor={searchId} className="sr-only">
                {f.search}
              </label>
              <Input
                id={searchId}
                type="search"
                maxLength={100}
                className="pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden"
                placeholder={f.search}
                disabled={off}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                aria-busy={searching}
              />
              {!searching && input && (
                <button
                  type="button"
                  aria-label={t.clearSearch}
                  className="absolute right-2 top-1.5 flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => {
                    setInput("");
                    setQ("");
                  }}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
              {searching && (
                <span
                  role="status"
                  aria-label={t.searching}
                  className="absolute right-3 top-3 text-muted-foreground"
                >
                  <LoaderCircle
                    aria-hidden="true"
                    className="size-4 animate-spin motion-reduce:animate-none"
                  />
                </span>
              )}
            </div>
            <div className="min-w-0 sm:w-44">
              <SelectDropdown
                ariaLabel={f.program}
                value={program}
                disabled={off}
                emptyLabel={f.allPrograms}
                options={programOptions}
                onValueChange={(next) => {
                  const picked = pickProgram(links, next, route);
                  setProgram(picked.program);
                  setRoute(picked.route);
                }}
              />
            </div>
            <div className="min-w-0 sm:w-44">
              <SelectDropdown
                ariaLabel={f.route}
                value={route}
                disabled={off}
                emptyLabel={f.allRoutes}
                options={routeChoices}
                onValueChange={(next) => {
                  const picked = pickRoute(links, next, program);
                  setRoute(picked.route);
                  setProgram(picked.program);
                }}
              />
            </div>
            <div className="min-w-0 sm:w-40">
              <SelectDropdown
                ariaLabel={f.status}
                value={status}
                disabled={off}
                emptyLabel={f.allStatuses}
                options={statusOptions}
                onValueChange={setStatus}
              />
            </div>
            {filtered && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-self-start"
                onClick={clear}
              >
                {f.clear}
              </Button>
            )}
          </div>
        )}
        <div
          className="-mx-5 mt-3 min-h-0 flex-1 overflow-auto px-5 pb-1"
          aria-busy={!data && !error}
        >
          {data && linking ? (
            <DepartmentLinkForm
              department={data.department}
              onDone={() => setLinking(false)}
            />
          ) : error ? (
            <div
              role="alert"
              className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm"
            >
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
            <div className="overflow-hidden rounded-xl border">
              <TableSkeleton
                label={t.loadingUsage}
                rows={5}
                compact
                className="min-w-3xl text-sm [&>thead>tr>th]:px-3 [&>tbody>tr>td]:px-3"
                columns={[
                  {
                    label: t.usageColumns.university,
                    placeholder: "text",
                    width: "w-32",
                  },
                  {
                    label: t.usageColumns.route,
                    placeholder: "text",
                    width: "w-36",
                  },
                  {
                    label: t.usageColumns.degree,
                    placeholder: "text",
                    width: "w-16",
                  },
                  {
                    label: t.usageColumns.visa,
                    placeholder: "text",
                    width: "w-10",
                  },
                  {
                    label: t.usageColumns.program,
                    placeholder: "badge",
                    width: "w-20",
                  },
                  {
                    label: t.usageColumns.status,
                    placeholder: "badge",
                    width: "w-14",
                  },
                  {
                    label: t.usageColumns.actions,
                    srOnlyLabel: true,
                    placeholder: "text",
                    width: "w-10",
                  },
                ]}
              />
            </div>
          ) : links.length === 0 ? (
            <p className="flex h-full items-center justify-center text-center text-sm text-muted-foreground">
              {t.usageEmpty}
            </p>
          ) : rows.length === 0 ? (
            <p className="flex h-full items-center justify-center text-center text-sm text-muted-foreground">
              {f.noMatch}
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border">
              <Table
                className="min-w-3xl text-sm [&>thead>tr>th]:px-3 [&>tbody>tr>td]:px-3"
                aria-label={t.usageTitle}
                compact
              >
                <TableHeader>
                  <TableRow>
                    {(
                      [
                        "university",
                        "route",
                        "degree",
                        "visa",
                        "program",
                        "status",
                      ] as const
                    ).map((key) => (
                      <TableHead key={key}>{t.usageColumns[key]}</TableHead>
                    ))}
                    <TableHead className="w-20">
                      <span className="sr-only">{t.usageColumns.actions}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((link) => (
                    <TableRow key={link.offeringId}>
                      <TableCell className="min-w-32">
                        <Link
                          href={`/universities/${encodeURIComponent(link.universityId)}`}
                          className={linkClass}
                        >
                          {link.universityName}
                        </Link>
                      </TableCell>
                      <TableCell className="min-w-32">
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
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {link.degree
                          ? label(
                              dictionary.universityWorkspace.degrees,
                              link.degree,
                            )
                          : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {link.visaId
                          ? (visas.find((v) => v.id === link.visaId)?.code ??
                            link.visaId)
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-xs">
                          {link.programType
                            ? programName(link.programType, locale)
                            : t.noProgramType}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1.5">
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
                          {!link.retired && !link.inUse && "—"}
                        </div>
                      </TableCell>
                      <TableCell>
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
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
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
