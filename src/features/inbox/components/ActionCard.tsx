import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = {
  /** "ACTION · ASK FOR A FILE". */
  label: string;
  /** Paper title ("Father's NRC · both sides"). */
  title: string;
  /** Already formatted ("Due Oct 5 · “Please add the back side too…”"). */
  detail: string;
  /** Delivered / Seen line, localized; omit while sending. */
  statusLine?: string;
  /** "Task in Documents › Legalized papers ›" link, built by the caller. */
  link?: ReactNode;
  /** Staff messages sit on the right, as every staff bubble. */
  align?: "start" | "end";
  className?: string;
};

/** Staff-side file-request card (SCREEN-010). Read-only. */
export function ActionCard({ label, title, detail, statusLine, link, align = "end", className }: Props) {
  return (
    <div
      className={cn(
        "flex w-full max-w-sm flex-col gap-1 rounded-3xl border border-primary bg-card px-5 py-4",
        align === "end" ? "self-end" : "self-start",
        className,
      )}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-primary-hover wrap-anywhere">{label}</p>
      <p className="text-base font-semibold wrap-anywhere">{title}</p>
      <p className="text-sm text-muted-foreground wrap-anywhere">{detail}</p>
      {statusLine ? (
        <p className="text-sm font-medium text-emerald-700 wrap-anywhere dark:text-emerald-300">{statusLine}</p>
      ) : null}
      {link ? <div className="text-sm font-semibold text-primary-hover wrap-anywhere">{link}</div> : null}
    </div>
  );
}
