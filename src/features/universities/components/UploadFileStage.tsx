"use client";

import { useId, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";
import { FileSpreadsheet, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { IMPORT_FORMATS } from "../import/types";

export const IMPORT_ACCEPT = IMPORT_FORMATS.map((format) => "." + format).join(
  ",",
);

export function UploadFileStage({
  reading,
  onPick,
}: {
  reading: boolean;
  onPick: (file: File) => void;
}) {
  const imp = useLocale().dictionary.universityWorkspace.import;
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [dragging, setDragging] = useState(false);
  const open = () => {
    if (!reading) inputRef.current?.click();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open();
    }
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped && !reading) onPick(dropped);
  };
  return (
    <div className="space-y-4">
      <div
        role="button"
        tabIndex={0}
        aria-label={imp.file.dropLabel}
        aria-describedby={hintId}
        aria-disabled={reading}
        onClick={open}
        onKeyDown={onKeyDown}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex min-h-52 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border px-4 py-8 text-center transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
          dragging && "border-primary bg-primary-tint",
          reading && "cursor-progress opacity-70",
        )}
      >
        {reading ? (
          <LoaderCircle
            aria-hidden="true"
            className="size-8 animate-spin text-muted-foreground motion-reduce:animate-none"
          />
        ) : (
          <FileSpreadsheet
            aria-hidden="true"
            className="size-8 text-muted-foreground"
          />
        )}
        <p className="font-semibold">
          {reading ? imp.file.reading : imp.file.dropTitle}
        </p>
        {!reading && (
          <span className="inline-flex h-10 items-center rounded-xl border border-border bg-card px-4 font-semibold text-primary-hover">
            {imp.file.choose}
          </span>
        )}
        <p id={hintId} className="max-w-md text-sm text-muted-foreground">
          {imp.file.accepted}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept={IMPORT_ACCEPT}
          tabIndex={-1}
          className="sr-only"
          aria-hidden="true"
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = ""; // the same file can be chosen again
            if (picked) onPick(picked);
          }}
        />
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="text-muted-foreground">{imp.file.examples}</span>
        {IMPORT_FORMATS.map((format) => (
          <a
            key={format}
            href={`/api/universities/import-template?format=${format}`}
            download
            className="font-semibold text-primary underline-offset-2 hover:text-primary-hover hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            example.{format}
          </a>
        ))}
      </p>
    </div>
  );
}
