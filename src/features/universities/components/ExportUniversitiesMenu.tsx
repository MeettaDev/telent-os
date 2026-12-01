"use client";

import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLocale } from "@/providers/locale-provider";
import { IMPORT_FORMATS } from "../import/types";

/** Export the whole catalog in the import shape; the browser downloads the file the route sends. */
export function ExportUniversitiesMenu() {
  const t = useLocale().dictionary.universityWorkspace.export;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={t.label}
          className="grow sm:grow-0"
        >
          <Download aria-hidden="true" />
          {t.button}
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {IMPORT_FORMATS.map((format) => (
          <DropdownMenuItem key={format} asChild>
            <a href={`/api/universities/export?format=${format}`} download>
              {t[format]}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
