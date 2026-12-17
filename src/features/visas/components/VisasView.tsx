"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useLocale } from "@/providers/locale-provider";
import { deleteVisaAction } from "../actions";
import type { VisaRow } from "../schemas";
import { VisaDialog, type VisaDialogTarget } from "./VisaDialog";

/** Visas: the visa catalog (D-2-1, D-4-1 …). Add, edit the names or active flag, delete a visa nothing uses. */
export function VisasView({ visas }: { visas: VisaRow[] }) {
  const { dictionary } = useLocale();
  const t = dictionary.visasPage;
  const router = useRouter();
  const [target, setTarget] = useState<VisaDialogTarget | null>(null);
  const [deleting, setDeleting] = useState<VisaRow | null>(null);
  const [isPending, setIsPending] = useState(false);
  const pendingRef = useRef(false);

  async function confirmDelete(visa: VisaRow) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    try {
      const result = await deleteVisaAction({ id: visa.id });
      if (result.ok) toast.success(t.deleted);
      else if (result.code === "IN_USE")
        toast.error(t.errors.deleteInUse.replace("{code}", visa.code));
      else if (result.code === "NOT_FOUND") toast.error(t.errors.gone);
      else toast.error(t.errors.invalid);
    } catch {
      toast.error(t.errors.failed);
    }
    router.refresh();
    pendingRef.current = false;
    setIsPending(false);
    setDeleting(null);
  }

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={dictionary.sidebar.visas}
        description={t.description}
        actions={
          <Button
            type="button"
            className="grow sm:grow-0"
            onClick={() => setTarget({ kind: "add" })}
          >
            <Plus aria-hidden="true" />
            {t.addButton}
          </Button>
        }
      />
      <div className="px-4 pb-10 md:px-6 xl:px-8">
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <Table className="min-w-2xl" aria-label={t.label} compact>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.columns.code}</TableHead>
                  <TableHead>{t.columns.name}</TableHead>
                  <TableHead>{t.columns.status}</TableHead>
                  <TableHead numeric>{t.columns.inUse}</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">{t.columns.actions}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visas.map((visa) => (
                  <TableRow key={visa.id}>
                    <TableCell className="font-semibold">{visa.code}</TableCell>
                    <TableCell className="wrap-anywhere">
                      {visa.nameEn ?? (
                        <span className="text-muted-foreground">
                          {t.noName}
                        </span>
                      )}
                      {visa.nameMm && (
                        <span className="block text-sm text-muted-foreground">
                          {visa.nameMm}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={visa.active ? "success" : "secondary"}>
                        {visa.active ? t.active : t.inactive}
                      </Badge>
                    </TableCell>
                    <TableCell numeric>{visa.usedCount}</TableCell>
                    <TableCell className="w-12 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t.rowActions.replace(
                              "{code}",
                              visa.code,
                            )}
                          >
                            <MoreHorizontal aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="max-w-72">
                          <DropdownMenuItem
                            onSelect={() => setTarget({ kind: "edit", visa })}
                          >
                            {t.edit}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={visa.usedCount > 0}
                            className="flex-col items-start gap-0.5"
                            onSelect={() => setDeleting(visa)}
                          >
                            {t.delete}
                            {visa.usedCount > 0 && (
                              <span className="text-xs font-normal text-muted-foreground">
                                {t.deleteBlocked.replace(
                                  "{count}",
                                  String(visa.usedCount),
                                )}
                              </span>
                            )}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {visas.length === 0 && (
              <p className="py-12 text-center text-sm text-muted-foreground">
                {t.empty}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
      <VisaDialog target={target} onClose={() => setTarget(null)} />
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && !isPending && setDeleting(null)}
          title={t.deleteTitle}
          description={t.deleteDescription.replace("{code}", deleting.code)}
          cancelLabel={t.cancel}
          confirmLabel={t.delete}
          pendingLabel={t.deleting}
          isPending={isPending}
          onConfirm={() => void confirmDelete(deleting)}
        />
      )}
    </main>
  );
}
