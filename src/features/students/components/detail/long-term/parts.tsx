"use client";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { reviewLabelKey, stepLabelKey } from "./labels";
import type { GoalStatus } from "./types";

/** One section of the card: heading, then its rows. */
export function GoalSection({
  title,
  href,
  children,
}: {
  title: string;
  /** 28.2: the heading opens the task's detail page. */
  href?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-5 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <h3 className="text-base font-semibold">
        {href ? (
          <Link
            href={href}
            className="inline-flex items-center gap-1 rounded-sm hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {title}
            <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Link>
        ) : (
          title
        )}
      </h3>
      {children}
    </section>
  );
}

/** Label over value, like the plan card. Wide cards put fields two to a row. */
export function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid gap-3 @xl:grid-cols-2">{children}</dl>;
}

export function Field({
  label,
  children,
  wide,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn("min-w-0", wide && "@xl:col-span-2")}>
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-5 wrap-anywhere">
        {children}
      </dd>
    </div>
  );
}

/** A list heading with an optional empty line. */
export function ListBlock({
  label,
  empty,
  hideLabel,
  children,
}: {
  label: string;
  empty: string | null;
  /** The page puts the title on its card; the heading stays for screen readers. */
  hideLabel?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <h4 className={cn("text-xs font-semibold text-muted-foreground", hideLabel && "sr-only")}>
        {label}
      </h4>
      {empty ? (
        <p className="mt-1 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-border">{children}</ul>
      )}
    </div>
  );
}

/** For badges with a long, date-bearing label: wrap inside the card instead of overflowing it. */
export const wrapBadge = "max-w-full shrink whitespace-normal text-start";

export const listItem = "min-w-0 space-y-1 py-3 first:pt-2 last:pb-0";

/** Open review while documents wait, View once decided or sent back; nothing before anything is sent. */
export function ReviewLink({
  href,
  status,
}: {
  href: string;
  status: GoalStatus | null;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.goals;
  const key = reviewLabelKey(status);
  if (!key) return null;
  return (
    <Link
      href={href}
      className={cn(
        buttonVariants({ variant: "outline", size: "sm" }),
        "text-sm",
      )}
    >
      {t[key]}
    </Link>
  );
}

const statusTone = {
  locked: "secondary",
  current: "warning",
  submitted: "tint",
  changes_requested: "destructive",
  completed: "success",
} as const satisfies Record<GoalStatus, string>;

/** A step's status as a badge; `opensOn` (formatted) replaces Not started while a date gates the step. */
export function StepBadge({
  status,
  opensOn,
}: {
  status: GoalStatus | null;
  opensOn?: string | null;
}) {
  const t = useLocale().dictionary.studentWorkspace.goals;
  if (status === null) return <Badge variant="secondary">{t.notSent}</Badge>;
  const key = stepLabelKey(status, opensOn ?? null);
  const label =
    key === "opensOn" ? t.opensOn.replace("{date}", opensOn ?? "") : t[key];
  return (
    <Badge variant={statusTone[status]} className={wrapBadge}>
      {label}
    </Badge>
  );
}
