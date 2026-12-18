"use client";
import { useState } from "react";
import { RotateCcw, ZoomIn } from "lucide-react";
import type { Locale } from "@/common/i18n/dictionaries";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { localized } from "@/features/task-templates/labels";
import type { ReviewFile, ReviewPaper } from "@/features/students/types/review";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { FilePreview } from "../review/ReviewFiles";

type UploadFiles = { attempt: number; files: ReviewFile[] };

/** L3: the staff's name for a side, else Front/Back for front/back, else "Side N" (N = its place). */
export function sideTitle(
  paper: Pick<ReviewPaper, "sides" | "slots">,
  slot: string,
  l: { slotFront: string; slotBack: string; slotN: string; otherFiles: string },
  locale: Locale,
) {
  const named = paper.sides.find((side) => side.id === slot)?.label;
  if (named) return localized(named, locale);
  if (slot === "front") return l.slotFront;
  if (slot === "back") return l.slotBack;
  const place = paper.slots.indexOf(slot);
  // A carried file on a side the copy no longer has: no name, never "Side 0".
  return place < 0 ? null : l.slotN.replace("{n}", String(place + 1));
}

/** One upload's files: a slot each for Front and Back when the paper has slots, else a plain list. */
function Upload({
  paper,
  upload,
  label,
  zoom,
  rotation,
  freshUrl,
}: {
  paper: ReviewPaper;
  upload: UploadFiles;
  label?: string;
  zoom: number;
  rotation: number;
  freshUrl: (fileId: string, current: string) => Promise<string>;
}) {
  const { dictionary, locale } = useLocale();
  const p = dictionary.studentWorkspace.review.passport;
  const l = dictionary.studentWorkspace.review.legalized;
  const preview = (file: ReviewFile) => (
    <FilePreview
      key={file.id + (file.url ?? "")}
      file={file}
      zoom={zoom}
      rotation={rotation}
      freshUrl={freshUrl}
    />
  );
  const slotted = paper.slots.map((slot) => ({
    key: slot,
    title: sideTitle(paper, slot, l, locale) ?? l.otherFiles,
    files: upload.files.filter((file) => file.side === slot),
    required: true,
  }));
  // Files with no side on a paper that has slots still show, in their own group.
  const loose = upload.files.filter(
    (file) => !file.side || !paper.slots.includes(file.side),
  );
  const groups =
    paper.slots.length > 0
      ? [
          ...slotted,
          ...(loose.length > 0
            ? [{ key: "other", title: l.otherFiles, files: loose, required: false }]
            : []),
        ]
      : [{ key: "all", title: null, files: upload.files, required: false }];
  return (
    <div className="min-w-0 space-y-3">
      {label && <h3 className="text-xs font-semibold text-slate-300">{label}</h3>}
      {groups.map((group) => (
        <section key={group.key} className="space-y-2">
          {group.title && (
            <h4 className="text-xs font-semibold text-slate-300">{group.title}</h4>
          )}
          {group.files.length === 0 ? (
            <p className="rounded-xl bg-muted p-6 text-center text-sm text-muted-foreground">
              {group.required ? l.slotMissing : p.noFiles}
            </p>
          ) : (
            group.files.map((file, index) => (
              <div key={file.id}>
                {group.files.length > 1 && (
                  <p className="mb-2 text-xs font-semibold text-slate-300">
                    {p.fileLabel
                      .replace("{n}", String(index + 1))
                      .replace("{total}", String(group.files.length))}
                  </p>
                )}
                {preview(file)}
              </div>
            ))
          )}
        </section>
      ))}
    </div>
  );
}

/** The selected paper's files in a dark panel, with zoom, rotate and Compare against its previous upload. */
export function PaperFiles({
  paper,
  current,
  previous,
  freshUrl,
}: {
  paper: ReviewPaper;
  current: UploadFiles | null;
  previous: UploadFiles | null;
  freshUrl: (fileId: string, current: string) => Promise<string>;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.studentWorkspace.review;
  const p = t.passport;
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [compare, setCompare] = useState(false);
  const showCompare = compare && previous !== null;
  const hasImage = current?.files.some((f) => f.mimeType.startsWith("image/"));
  return (
    <Card className="min-w-0">
      <CardContent className="p-4 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 flex-1 basis-40 text-sm font-semibold leading-5 wrap-anywhere">
            {localized(paper.title, locale)}
            {paper.versions > 0 && ` · v${paper.versions}`}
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
            {current && previous && (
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
          {current ? (
            <div className={cn("grid gap-4", showCompare && "md:grid-cols-2")}>
              {showCompare && (
                <Upload
                  paper={paper}
                  upload={previous}
                  label={p.previous.replace("{n}", String(previous.attempt))}
                  zoom={zoom}
                  rotation={rotation}
                  freshUrl={freshUrl}
                />
              )}
              <Upload
                paper={paper}
                upload={current}
                label={
                  showCompare
                    ? p.current.replace("{n}", String(current.attempt))
                    : undefined
                }
                zoom={zoom}
                rotation={rotation}
                freshUrl={freshUrl}
              />
            </div>
          ) : (
            <p className="rounded-xl bg-muted p-6 text-center text-sm text-muted-foreground">
              {t.legalized.paperNotSentBody}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
