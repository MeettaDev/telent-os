"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import { formatTimestamp } from "../format";
import { programName } from "../program-types";
import { useProgramTypes } from "../queries";
import { ProgramTypeAddDialog } from "./ProgramTypeAddDialog";
import { ProgramTypeDialog } from "./ProgramTypeDialog";

const columns = ["program", "active", "routes", "sortOrder", "updated"] as const;
const numericColumns = new Set<string>(["routes", "sortOrder"]);

/** Programs (26.1): the program types and how many routes each has. A row opens its modal; Add opens the add form. */
export function ProgramTypesView() {
  const { dictionary, locale } = useLocale();
  const t = dictionary.programTypes;
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, error } = useProgramTypes();
  if (error) throw error;
  const nextSortOrder =
    Math.max(0, ...(data?.rows ?? []).map((row) => row.sortOrder ?? 0)) + 1;

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.programs}
        description={t.description}
        actions={
          <Button
            type="button"
            className="grow sm:grow-0"
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden="true" />
            {t.addButton}
          </Button>
        }
      />
      <div className="space-y-5 px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {!data ? (
              <TableSkeleton
                rows={6}
                label={t.label}
                className="min-w-3xl"
                compact
                columns={[
                  {
                    label: t.columns.program,
                    placeholder: "text",
                    width: "w-48",
                  },
                  {
                    label: t.columns.active,
                    placeholder: "badge",
                    width: "w-16",
                  },
                  {
                    label: t.columns.routes,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.columns.sortOrder,
                    placeholder: "text",
                    width: "w-8",
                    numeric: true,
                  },
                  {
                    label: t.columns.updated,
                    placeholder: "text",
                    width: "w-40",
                  },
                ]}
              />
            ) : (
              <>
                <Table className="min-w-3xl" aria-label={t.label} compact>
                  <TableHeader>
                    <TableRow>
                      {columns.map((key) => (
                        <TableHead key={key} numeric={numericColumns.has(key)}>
                          {t.columns[key]}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="w-72">
                          <button
                            type="button"
                            className="text-left font-semibold text-primary-hover wrap-anywhere hover:underline"
                            onClick={() => setOpenId(row.id)}
                          >
                            {programName(row, locale)}
                          </button>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {row.code}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={row.active ? "success" : "secondary"}
                            className="text-xs"
                          >
                            {row.active ? t.activeBadge : t.inactiveBadge}
                          </Badge>
                        </TableCell>
                        <TableCell numeric className="font-semibold">
                          {row.routeCount}
                        </TableCell>
                        <TableCell numeric>{row.sortOrder ?? "—"}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {row.updatedAt
                            ? t.updatedBy
                                .replace("{name}", row.updatedByName ?? "—")
                                .replace("{date}", formatTimestamp(row.updatedAt))
                            : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {data.rows.length === 0 && (
                  <p className="py-12 text-center text-sm text-muted-foreground">
                    {t.empty}
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
      <ProgramTypeAddDialog
        open={adding}
        onOpenChange={setAdding}
        nextSortOrder={nextSortOrder}
        onCreated={setOpenId}
      />
      {openId && (
        <ProgramTypeDialog id={openId} onClose={() => setOpenId(null)} />
      )}
    </main>
  );
}
