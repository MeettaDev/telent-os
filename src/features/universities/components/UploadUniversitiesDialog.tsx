"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { taskTemplateKeys } from "@/features/task-templates/queries";
import { useLocale } from "@/providers/locale-provider";
import {
  importUniversities,
  previewUniversityImport,
  readUniversityImportColumns,
} from "../actions";
import { fill } from "../history";
import {
  IMPORT_COLUMNS,
  LIST_COLUMN_KEYS,
  REQUIRED_COLUMN_KEYS,
  type ImportColumnKey,
  type ImportMapping,
} from "../import/columns";
import {
  IMPORT_FORMATS,
  IMPORT_MAX_BYTES,
  type ImportColumnsResult,
  type ImportPreview,
} from "../import/types";
import { universityKeys } from "../queries";
import { UploadFileStage } from "./UploadFileStage";
import { UploadMapStage } from "./UploadMapStage";
import { UploadPreviewStage } from "./UploadPreviewStage";
import { failureText } from "./upload-text";

const STORAGE_KEY = "meetta-university-import-mapping-v1";
type Stage = "file" | "map" | "preview";
type Columns = Extract<ImportColumnsResult, { ok: true }>["columns"];

// Remembered mapping: file header -> our column key | null. A Map, so headers like "constructor" or
// "__proto__" are plain keys. Convenience only; storage may be blocked.
function readRemembered(): Map<string, ImportColumnKey | null> {
  const out = new Map<string, ImportColumnKey | null>();
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "{}",
    );
    if (typeof parsed !== "object" || parsed === null) return out;
    for (const [header, key] of Object.entries(parsed)) {
      if (key === null) out.set(header, null);
      else {
        const known = IMPORT_COLUMNS.find((column) => column.key === key);
        if (known) out.set(header, known.key);
      }
    }
  } catch {
    // Nothing remembered.
  }
  return out;
}

function remember(columns: Columns, mapping: ImportMapping) {
  try {
    const next = readRemembered();
    columns.forEach((column, index) => {
      next.set(column.header, mapping[index]);
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(next)));
  } catch {
    // Not remembered; the dialog works without it.
  }
}

/** The remembered choice for a header wins over the guess; a single field is used by its first column only. */
function initialMapping(columns: Columns): ImportMapping {
  const remembered = readRemembered();
  const used = new Set<ImportColumnKey>();
  return columns.map((column) => {
    const key = remembered.has(column.header)
      ? (remembered.get(column.header) ?? null)
      : column.guess;
    if (!key) return null;
    if (used.has(key) && !LIST_COLUMN_KEYS.includes(key)) return null;
    used.add(key);
    return key;
  });
}

/** Wide dialog: pick a file, match its columns, preview, upload. Nothing is written before the last button. */
export function UploadUniversitiesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useLocale().dictionary.universityWorkspace;
  const pendingRef = useRef(false); // sync guard; state is stale inside handlers
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pendingRef.current) onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={t.editor.close}
        className="inset-0 flex h-dvh max-h-none max-w-none flex-col overflow-hidden rounded-none border-0 sm:inset-4 sm:h-fit sm:max-h-[calc(100dvh-2rem)] sm:max-w-5xl sm:rounded-2xl sm:border"
      >
        <DialogTitle>{t.import.title}</DialogTitle>
        <DialogDescription>{t.import.description}</DialogDescription>
        <UploadFlow
          pendingRef={pendingRef}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function UploadFlow({
  pendingRef,
  onClose,
}: {
  pendingRef: { current: boolean };
  onClose: () => void;
}) {
  const t = useLocale().dictionary.universityWorkspace;
  const imp = t.import;
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<Stage>("file");
  const [file, setFile] = useState<File | null>(null);
  const [columns, setColumns] = useState<Columns>([]);
  const [rowCount, setRowCount] = useState(0);
  const [mapping, setMapping] = useState<ImportMapping>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [stale, setStale] = useState(false);
  const [alreadyAdded, setAlreadyAdded] = useState(false);
  const [pending, setPending] = useState<"read" | "preview" | "upload" | null>(
    null,
  );
  const [error, setError] = useState("");

  const failed = (result: Parameters<typeof failureText>[1]) =>
    setError(failureText(imp, result));

  const run = async (
    kind: "read" | "preview" | "upload",
    work: () => Promise<void>,
  ) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(kind);
    setError("");
    try {
      await work();
    } catch {
      setError(imp.failures.generic);
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };

  const formData = (withMapping: boolean) => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    if (withMapping) fd.set("mapping", JSON.stringify(mapping));
    return fd;
  };

  const choose = (next: File) => {
    // The server checks again; this saves a round trip for the obvious cases.
    if (next.size > IMPORT_MAX_BYTES)
      return failed({ error: "FILE_TOO_LARGE" });
    const extension = next.name.split(".").pop()?.toLowerCase() ?? "";
    if (!IMPORT_FORMATS.some((format) => format === extension))
      return failed({ error: "FILE_TYPE" });
    return run("read", async () => {
      const fd = new FormData();
      fd.set("file", next);
      const result = await readUniversityImportColumns(fd);
      if (!result.ok) {
        failed(result);
        return;
      }
      setFile(next);
      setColumns(result.columns);
      setRowCount(result.rowCount);
      setMapping(initialMapping(result.columns));
      setPreview(null);
      setStale(false);
      setAlreadyAdded(false);
      setStage("map");
    });
  };

  const checkFile = () =>
    run("preview", async () => {
      const result = await previewUniversityImport(formData(true));
      if (!result.ok) {
        failed(result);
        return;
      }
      remember(columns, mapping);
      setPreview({ counts: result.counts, lines: result.lines });
      setStale(false);
      setAlreadyAdded(false);
      setStage("preview");
    });

  // The catalog may have changed whatever the outcome (a lost reply, a half-seen success).
  const refreshCatalog = () => {
    void queryClient.invalidateQueries({ queryKey: universityKeys.all });
    void queryClient.invalidateQueries({
      queryKey: taskTemplateKeys.catalogOptions(),
    });
  };

  const upload = () =>
    run("upload", async () => {
      let result;
      try {
        result = await importUniversities(formData(true));
      } finally {
        refreshCatalog();
      }
      if (result.ok) {
        toast.success(
          fill(imp.success, {
            universities: String(result.universities),
            programs: String(result.programs),
          }),
        );
        pendingRef.current = false; // closing is allowed from here
        onClose();
        return;
      }
      if (result.error === "HAS_ERRORS") {
        setPreview(result.preview);
        setStale(true);
        // Every error is "name exists": an earlier upload probably went through.
        setAlreadyAdded(
          result.preview.counts.errors > 0 &&
            result.preview.lines.every((line) =>
              line.errors.every((issue) => issue.code === "NAME_EXISTS"),
            ),
        );
        return;
      }
      failed(result);
      if (result.error === "NAME_EXISTS") {
        // Show the updated errors and keep Upload off.
        const again = await previewUniversityImport(formData(true));
        if (again.ok) {
          setPreview({ counts: again.counts, lines: again.lines });
          setStale(true);
          setAlreadyAdded(false);
        }
      }
    });

  const missing = REQUIRED_COLUMN_KEYS.filter((key) => !mapping.includes(key));
  const stageIndex = stage === "file" ? 1 : stage === "map" ? 2 : 3;
  const busy = pending !== null;

  return (
    <>
      <p className="mt-3 text-sm font-semibold text-muted-foreground">
        {fill(imp.stepLabel, {
          n: String(stageIndex),
          name: imp.steps[stage],
        })}
      </p>
      <div
        className="-mx-6 mt-4 min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-1"
        aria-busy={busy}
      >
        {error && (
          <Alert role="alert">
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0"
            />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {stage === "file" && (
          <UploadFileStage reading={pending === "read"} onPick={choose} />
        )}
        {stage === "map" && file && (
          <UploadMapStage
            fileName={file.name}
            rowCount={rowCount}
            columns={columns}
            mapping={mapping}
            missing={missing}
            disabled={busy}
            onChange={(index, key) =>
              setMapping((current) =>
                current.map((value, i) => (i === index ? key : value)),
              )
            }
          />
        )}
        {stage === "preview" && preview && (
          <UploadPreviewStage
            preview={preview}
            stale={stale}
            alreadyAdded={alreadyAdded}
          />
        )}
      </div>
      <DialogFooter>
        {stage === "file" ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            {t.editor.cancel}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setError("");
              setStage(stage === "preview" ? "map" : "file");
            }}
          >
            {imp.preview.back}
          </Button>
        )}
        {stage === "map" && (
          <Button
            type="button"
            disabled={busy || missing.length > 0}
            onClick={() => void checkFile()}
          >
            {pending === "preview" && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {pending === "preview" ? imp.map.checking : imp.map.next}
          </Button>
        )}
        {stage === "preview" && (
          <Button
            type="button"
            disabled={busy || !preview || preview.counts.errors > 0}
            onClick={() => void upload()}
          >
            {pending === "upload" ? (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            ) : (
              <Upload aria-hidden="true" />
            )}
            {pending === "upload" ? imp.preview.uploading : imp.preview.upload}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
