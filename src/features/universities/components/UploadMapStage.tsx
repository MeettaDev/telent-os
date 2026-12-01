"use client";

import { useId } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { fill } from "../history";
import {
  IMPORT_COLUMNS,
  LIST_COLUMN_KEYS,
  type ImportColumnKey,
  type ImportMapping,
} from "../import/columns";
import type { ImportColumnsResult } from "../import/types";

type Columns = Extract<ImportColumnsResult, { ok: true }>["columns"];

export function UploadMapStage({
  fileName,
  rowCount,
  columns,
  mapping,
  missing,
  disabled,
  onChange,
}: {
  fileName: string;
  rowCount: number;
  columns: Columns;
  mapping: ImportMapping;
  missing: ImportColumnKey[];
  disabled: boolean;
  onChange: (index: number, key: ImportColumnKey | null) => void;
}) {
  const imp = useLocale().dictionary.universityWorkspace.import;
  const prefix = useId();
  const names: Record<string, string> = imp.columns;
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-muted-foreground">{imp.map.intro}</p>
        <p className="mt-1 text-sm font-semibold wrap-anywhere">
          {fill(imp.map.rowCount, {
            count: String(rowCount),
            name: fileName,
          })}
        </p>
      </div>
      {missing.length > 0 && (
        <p role="status" className="text-sm font-medium text-destructive">
          {fill(imp.map.missing, {
            fields: missing.map((key) => names[key]).join(", "),
          })}
        </p>
      )}
      <ul className="divide-y overflow-hidden rounded-xl border">
        <li
          aria-hidden="true"
          className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-4 bg-muted/60 px-4 py-2 text-sm font-semibold sm:grid"
        >
          <span>{imp.map.columnHeader}</span>
          <span>{imp.map.sampleHeader}</span>
          <span>{imp.map.fieldHeader}</span>
        </li>
        {columns.map((column, index) => {
          const selectId = `${prefix}-${index}`;
          const header = column.header || imp.map.noHeader;
          return (
            <li
              key={index}
              className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-4"
            >
              <label htmlFor={selectId} className="font-semibold wrap-anywhere">
                {header}
              </label>
              <p
                className={cn(
                  "line-clamp-2 text-sm wrap-anywhere text-muted-foreground",
                  !column.sample && "italic",
                )}
              >
                {column.sample || imp.map.noSample}
              </p>
              <NativeSelect
                id={selectId}
                aria-label={fill(imp.map.fieldFor, { header })}
                disabled={disabled}
                value={mapping[index] ?? ""}
                onChange={(event) =>
                  onChange(
                    index,
                    IMPORT_COLUMNS.find(
                      (item) => item.key === event.target.value,
                    )?.key ?? null,
                  )
                }
              >
                <option value="">{imp.map.ignore}</option>
                {IMPORT_COLUMNS.map((item) => (
                  <option
                    key={item.key}
                    value={item.key}
                    disabled={
                      !LIST_COLUMN_KEYS.includes(item.key) &&
                      mapping.some(
                        (key, other) => key === item.key && other !== index,
                      )
                    }
                  >
                    {names[item.key]}
                    {"required" in item ? " *" : ""}
                  </option>
                ))}
              </NativeSelect>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted-foreground">{imp.map.listHint}</p>
    </div>
  );
}
