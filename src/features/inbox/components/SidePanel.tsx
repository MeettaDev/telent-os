import Link from "next/link";

type Props = {
  name: string;
  /** Phone only: Open student link (the header button is hidden below sm). */
  openStudent?: { href: string; label: string };
  /** "Kunjang · Advanced Materials · Mar 2027"; omitted when there is no saved university or plan. */
  program?: string;
  /** Next action; omitted when there is none. */
  next?: {
    /** "NOW · Meetta's turn" */
    label: string;
    /** "Review father's NRC · due Oct 3" */
    title: string;
    /** "Open review ›": only when the action is a review. */
    action?: { href: string; label: string };
  };
};

export function SidePanel({ name, openStudent, program, next }: Props) {
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-3xl bg-card p-5">
        <h2 className="text-lg font-semibold wrap-anywhere">{name}</h2>
        {program && (
          <p className="mt-1.5 text-sm leading-5 text-muted-foreground wrap-anywhere">
            {program}
          </p>
        )}
        {openStudent && (
          <Link
            href={openStudent.href}
            className="mt-2 inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
          >
            {openStudent.label} ›
          </Link>
        )}
      </div>
      {next && (
        <div className="rounded-3xl bg-primary-tint p-5">
          <p className="text-xs font-bold uppercase text-primary-hover">
            {next.label}
          </p>
          <p className="mt-1.5 text-base font-semibold leading-6 wrap-anywhere">
            {next.title}
          </p>
          {next.action && (
            <Link
              href={next.action.href}
              className="mt-2 inline-flex min-h-8 items-center rounded-sm text-sm font-semibold text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {next.action.label}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
