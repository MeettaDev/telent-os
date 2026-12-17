import { Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { stepGrid } from "./step-columns";

export type StepState = "done" | "current" | "later";

/** Class for a detail line's text: primary on the current step, muted otherwise. */
export const stepLineTone = (state: StepState) =>
  cn("text-xs leading-5 wrap-anywhere", state === "current" ? "text-primary" : "text-muted-foreground");

// Wide: a dash in an empty column. Narrow: nothing, so the meta line stays short.
const dash = <span className="hidden text-muted-foreground @lg:inline">—</span>;

/**
 * One numbered row of a stage card, inside `StepList` (38.1): the number circle (green check done, blue number
 * open, grey later), title and lines, then the old task card's columns: App shows, Whose turn, Due, and the
 * buttons. `footer` spans the row (the long-term progress); `href` makes the whole row a link (long-term tasks).
 */
export function StepRow({
  n,
  state,
  title,
  lines,
  buttons,
  status,
  turn,
  due,
  footer,
  href,
}: {
  n: number;
  state: StepState;
  title: string;
  lines: ReactNode[];
  buttons: ReactNode[];
  status?: ReactNode;
  turn?: ReactNode;
  due?: string | null;
  footer?: ReactNode;
  href?: string;
}) {
  return (
    <li className={cn(stepGrid, "relative border-t py-3 first:border-t-0", href && "hover:bg-muted/40")}>
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white",
            state === "done" && "bg-emerald-700",
            state === "current" && "bg-primary text-primary-foreground",
            state === "later" && "bg-muted-foreground/70",
          )}
        >
          {state === "done" ? <Check className="size-3.5" /> : n}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className={cn("text-sm font-semibold leading-5 wrap-anywhere", state === "later" && "text-muted-foreground")}>
            {title}
          </p>
          {lines}
        </div>
      </div>
      {/* Narrow: status, whose turn and due on one line under the title. Wide: each its own column. */}
      <div className="col-span-full flex flex-wrap items-center gap-1.5 pl-9 text-sm empty:hidden @lg:contents">
        <div className="flex flex-wrap items-center gap-1.5 @lg:min-w-0">{status ?? dash}</div>
        <div className="@lg:min-w-0">{turn ?? dash}</div>
        <p className="text-xs tabular-nums text-muted-foreground @lg:text-sm @lg:text-foreground">{due ?? dash}</p>
      </div>
      <div className="relative z-10 order-last col-span-full flex flex-wrap gap-2 pl-9 empty:hidden @lg:order-none @lg:col-span-1 @lg:flex-col @lg:items-stretch @lg:pl-0 @lg:empty:block">
        {buttons}
      </div>
      {footer && <div className="order-5 col-span-full pl-9 @lg:order-none">{footer}</div>}
      {href && (
        <Link
          href={href}
          aria-label={title}
          className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      )}
    </li>
  );
}
