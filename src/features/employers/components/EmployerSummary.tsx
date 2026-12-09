"use client";

import { formatDate } from "@/features/universities/format";
import { cn } from "@/lib/utils";
import type { EmployerDetail } from "../schemas";
import { useLocale } from "@/providers/locale-provider";

/** Compact read-only definition list of every employer field, with the "Added by" footer. */
export function EmployerSummary({
  employer,
}: {
  employer: EmployerDetail["employer"];
}) {
  const t = useLocale().dictionary.employers;
  // createdAt is a timestamp: show its Yangon calendar day.
  const created = formatDate(
    new Date(new Date(employer.createdAt).getTime() + 390 * 60_000)
      .toISOString()
      .slice(0, 10),
  );
  const none = t.summary.none;
  const rows: { label: string; value: string; wide?: boolean }[] = [
    { label: t.summary.company, value: employer.companyName },
    { label: t.summary.field, value: employer.field },
    {
      label: t.summary.region,
      value: t.regions[employer.region],
    },
    { label: t.summary.partner, value: t.partner[employer.partnerStatus] },
    {
      label: t.summary.checkedBy,
      value: employer.checkedBy.deactivated
        ? t.summary.deactivated.replace("{name}", employer.checkedBy.name)
        : employer.checkedBy.name,
    },
    { label: t.summary.checkedOn, value: formatDate(employer.checkedOn) },
    {
      label: t.summary.routes,
      value: employer.routes.map((r) => t.routes[r]).join(" · ") || none,
      wide: true,
    },
    {
      label: t.summary.jobs,
      value: employer.jobs.join(" · ") || none,
      wide: true,
    },
    {
      label: t.summary.departments,
      value:
        employer.departments
          .map((d) =>
            d.retired ? `${d.label} ${t.summary.retiredTag}` : d.label,
          )
          .join(" · ") || none,
      wide: true,
    },
  ];
  return (
    <div>
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        {rows.map(({ label, value, wide }) => (
          <div key={label} className={cn("min-w-0", wide && "sm:col-span-2")}>
            <dt className="text-xs font-semibold text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-0.5 text-sm font-medium leading-5 wrap-anywhere">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
        {t.summary.addedBy
          .replace("{name}", employer.createdBy.name)
          .replace("{date}", created)}
      </p>
    </div>
  );
}
