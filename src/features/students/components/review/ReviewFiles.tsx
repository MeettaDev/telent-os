"use client";
import { useState } from "react";
import { ExternalLink, FileText, RotateCcw, ZoomIn } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { ReviewAttempt, ReviewFile } from "@/features/students/types/review";
import { useLocale } from "@/providers/locale-provider";
import { fileSize } from "./format";

function Unavailable({ name }: { name: string }) {
  const { dictionary } = useLocale();
  return (
    <div
      role="status"
      className="flex min-h-40 flex-col items-center justify-center gap-1 rounded-xl bg-muted p-6 text-center text-sm text-muted-foreground"
    >
      <p className="font-semibold">
        {dictionary.studentWorkspace.review.passport.fileUnavailable}
      </p>
      <p className="wrap-anywhere text-xs">{name}</p>
    </div>
  );
}

/** What a preview needs of a file; the size is shown when known. */
export type PreviewFile = Pick<ReviewFile, "id" | "name" | "mimeType" | "url"> & {
  sizeBytes?: number;
};

export function FilePreview({
  file,
  zoom,
  rotation,
  freshUrl,
}: {
  file: PreviewFile;
  zoom: number;
  rotation: number;
  freshUrl: (fileId: string, current: string) => Promise<string>;
}) {
  const { dictionary } = useLocale();
  const p = dictionary.studentWorkspace.review.passport;
  const [failed, setFailed] = useState(false);
  if (!file.url || failed) return <Unavailable name={file.name} />;
  if (!file.mimeType.startsWith("image/"))
    return (
      <div className="flex items-center gap-3 rounded-xl bg-muted p-4">
        <FileText aria-hidden="true" className="size-8 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold wrap-anywhere">{file.name}</p>
          <p className="text-xs text-muted-foreground">
            {file.sizeBytes === undefined
              ? p.pdfFile
              : p.pdfFile + " · " + fileSize(file.sizeBytes)}
          </p>
        </div>
        <a
          href={file.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({
            variant: "outline",
            className: "shrink-0 text-sm",
          })}
          onClick={async (event) => {
            // Open the tab now (a popup blocker allows it on the click), then point it at a fresh link.
            event.preventDefault();
            const tab = window.open("about:blank", "_blank");
            const url = await freshUrl(file.id, file.url ?? "");
            if (!tab) return;
            tab.opener = null;
            tab.location.href = url;
          }}
        >
          <ExternalLink aria-hidden="true" />
          {p.openPdf}
        </a>
      </div>
    );
  return (
    <div className="max-h-[70vh] min-h-40 overflow-auto rounded-xl">
      {/* Signed R2 links expire in minutes and are not on an allowed image host, so a plain img is used. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={file.url}
        alt={file.name}
        onError={() => setFailed(true)}
        style={{
          width: zoom * 100 + "%",
          transform: "rotate(" + rotation + "deg)",
        }}
        className="mx-auto h-auto max-w-none rounded-lg transition-transform motion-reduce:transition-none"
      />
    </div>
  );
}

function fileLine(attempt: ReviewAttempt, paperName: string, one: string, many: string) {
  const name =
    attempt.files.length === 1
      ? attempt.files[0].name
      : paperName + "_v" + attempt.attempt;
  return (
    name +
    " · " +
    (attempt.files.length === 1
      ? one
      : many.replace("{count}", String(attempt.files.length)))
  );
}

/** The latest attempt's files in a dark panel: images inline with zoom and rotate, a PDF opens in a new tab. */
export function ReviewFiles({
  attempt,
  previous,
  docName,
  freshUrl,
}: {
  attempt: ReviewAttempt;
  docName: string;
  /** The attempt before it, for Compare. */
  previous?: ReviewAttempt;
  freshUrl: (fileId: string, current: string) => Promise<string>;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.passport;
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [compare, setCompare] = useState(false);
  const showCompare = compare && previous;
  const hasImage = attempt.files.some((file) => file.mimeType.startsWith("image/"));
  const column = (item: ReviewAttempt, label?: string) => (
    <div className="min-w-0">
      {label && (
        <h3 className="mb-2 text-xs font-semibold text-slate-300">{label}</h3>
      )}
      {item.files.length === 0 ? (
        <p className="rounded-xl bg-muted p-6 text-center text-sm text-muted-foreground">
          {p.noFiles}
        </p>
      ) : (
        <ul className="space-y-3">
          {item.files.map((file, index) => (
            <li key={file.id}>
              {item.files.length > 1 && (
                <p className="mb-2 text-xs font-semibold text-slate-300">
                  {p.fileLabel
                    .replace("{n}", String(index + 1))
                    .replace("{total}", String(item.files.length))}
                </p>
              )}
              <FilePreview
                key={file.id + (file.url ?? "")}
                file={file}
                zoom={zoom}
                rotation={rotation}
                freshUrl={freshUrl}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <Card className="min-w-0">
      <CardContent className="p-4 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 flex-1 basis-40 text-sm font-semibold leading-5 wrap-anywhere">
            {fileLine(attempt, docName, p.fileCountOne, p.fileCount)}
          </h2>
          <div className="flex flex-wrap items-center gap-1">
            {hasImage && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t.zoom}
                  onClick={() => setZoom((v) => (v >= 2 ? 1 : v + 0.25))}
                >
                  <ZoomIn aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t.rotate}
                  onClick={() => setRotation((v) => (v + 90) % 360)}
                >
                  <RotateCcw aria-hidden="true" />
                </Button>
              </>
            )}
            {previous && (
              <Button
                type="button"
                variant="outline"
                aria-pressed={compare}
                className="h-9 rounded-full border-primary-hover px-4 text-sm text-primary-hover"
                onClick={() => setCompare((value) => !value)}
              >
                {compare
                  ? p.hideCompare
                  : p.compare.replace("{n}", String(previous.attempt))}
              </Button>
            )}
          </div>
        </div>
        <div className="rounded-2xl bg-slate-800 p-3 sm:p-4">
          <div className={cn("grid gap-4", showCompare && "md:grid-cols-2")}>
            {showCompare &&
              column(previous, p.previous.replace("{n}", String(previous.attempt)))}
            {column(
              attempt,
              showCompare ? p.current.replace("{n}", String(attempt.attempt)) : undefined,
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
