import type { MouseEvent } from "react";
import {
  Loader2,
  FileSpreadsheet,
  FileText,
  Presentation,
  File as FileIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type FileKind = "pdf" | "word" | "excel" | "ppt" | "file";

/** File kind from a name's extension, for the picked-file strip. */
export function fileKindFromName(name: string): FileKind {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (ext === "doc" || ext === "docx") return "word";
  if (ext === "xls" || ext === "xlsx") return "excel";
  if (ext === "ppt" || ext === "pptx") return "ppt";
  return "file";
}

const kindStyle: Record<FileKind, { Icon: LucideIcon; tone: string }> = {
  pdf: { Icon: FileText, tone: "text-destructive" },
  word: { Icon: FileText, tone: "text-primary" },
  excel: {
    Icon: FileSpreadsheet,
    tone: "text-emerald-700 dark:text-emerald-300",
  },
  ppt: { Icon: Presentation, tone: "text-amber-700 dark:text-amber-300" },
  file: { Icon: FileIcon, tone: "text-muted-foreground" },
};

type Props = {
  type: Exclude<FileKind, "file">;
  name: string;
  sizeLabel: string;
  /** Signed link. PDF opens in a new tab; Office files download. */
  href: string;
  /** "Open Bank slip.pdf" / "Download Bank slip.docx"; the name when omitted. */
  label?: string;
  /** Link is being refreshed (expired signed link): shows a spinner. */
  opening?: boolean;
  /** Runs before the browser follows the link; call preventDefault to take over (e.g. refresh an expired link first). */
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  className?: string;
};

export function FileRow({
  type,
  name,
  sizeLabel,
  href,
  label,
  opening,
  onClick,
  className,
}: Props) {
  const { Icon, tone } = kindStyle[type];
  const mode = type === "pdf" ? "open" : "download";
  return (
    <a
      href={href}
      onClick={onClick}
      aria-label={label ?? name}
      {...(mode === "open"
        ? { target: "_blank", rel: "noopener noreferrer" }
        : { download: name })}
      className={cn(
        "flex min-h-11 w-64 max-w-full sm:w-72 items-center gap-3 rounded-xl border bg-card px-3 py-2 text-card-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
        {opening ? (
          <Loader2 aria-hidden="true" className="size-5 animate-spin" />
        ) : (
          <Icon aria-hidden="true" className={cn("size-5", tone)} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-sm font-semibold leading-6 wrap-anywhere">
          {name}
        </span>
        <span className="block text-xs text-muted-foreground">{sizeLabel}</span>
      </span>
    </a>
  );
}
