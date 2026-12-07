import { cn } from "@/lib/utils";

type Props = {
  /** Guide title (the card adds the 📘). */
  title: string;
  summary: string;
  /** Staff note typed above the guide, if any. */
  note?: string;
  /** Delivered / Seen line, localized; omit while sending. */
  statusLine?: string;
  /** Staff messages sit on the right, as every staff bubble. */
  align?: "start" | "end";
  className?: string;
};

/** Staff-side guide card in the thread (13.5). Read-only; same look as ActionCard. */
export function GuideCard({ title, summary, note, statusLine, align = "end", className }: Props) {
  return (
    <div
      className={cn(
        "flex w-full max-w-sm flex-col gap-1 rounded-2xl border border-primary bg-card px-4 py-3",
        align === "end" ? "self-end" : "self-start",
        className,
      )}
    >
      <p className="text-base font-semibold wrap-anywhere">
        <span aria-hidden="true">📘 </span>
        {title}
      </p>
      <p className="text-sm text-muted-foreground wrap-anywhere">{summary}</p>
      {note ? <p className="text-sm wrap-anywhere">{note}</p> : null}
      {statusLine ? (
        <p className="text-sm font-medium text-emerald-700 wrap-anywhere dark:text-emerald-300">{statusLine}</p>
      ) : null}
    </div>
  );
}
