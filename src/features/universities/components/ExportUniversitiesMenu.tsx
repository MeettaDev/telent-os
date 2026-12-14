"use client";

import { Download } from "lucide-react";
import { ButtonDropdown } from "@/common/components/ButtonDropdown";
import { useLocale } from "@/providers/locale-provider";
import { IMPORT_FORMATS } from "../import/types";

/** Export the whole catalog in the import shape; the browser downloads the file the route sends. */
export function ExportUniversitiesMenu() {
  const t = useLocale().dictionary.universityWorkspace.export;
  return (
    <ButtonDropdown
      icon={<Download aria-hidden="true" />}
      label={t.button}
      ariaLabel={t.label}
      className="grow sm:grow-0"
      items={IMPORT_FORMATS.map((format) => ({
        key: format,
        label: t[format],
        href: `/api/universities/export?format=${format}`,
        download: true,
      }))}
    />
  );
}
