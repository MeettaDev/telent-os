"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  Pagination,
  type PageSize,
} from "@/common/components/Pagination";
import { TableSkeleton } from "@/common/components/TableSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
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
import { DeactivateStaffDialog } from "@/features/staff/components/DeactivateStaffDialog";
import { ChangeRoleDialog } from "@/features/staff/components/ChangeRoleDialog";
import { AddStaffDialog } from "@/features/staff/components/AddStaffDialog";
import { ResetPasswordDialog } from "@/features/staff/components/ResetPasswordDialog";
import { useStaffList } from "@/features/staff/queries";
import { ChangePasswordDialog } from "@/features/settings/components/ChangePasswordDialog";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { useLocale } from "@/providers/locale-provider";

const columns = ["name", "email", "role", "added"] as const;

export function StaffView({
  currentUserId,
  canManage,
}: {
  currentUserId: number;
  canManage: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.staff;
  // Page and size live in the URL (?page=&pageSize=) so Back restores them; defaults are omitted.
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const page = parsePage(searchParams.get("page"));
  const pageSize = parsePageSize(searchParams.get("pageSize"));
  function setTableState(next: { page: number; pageSize: PageSize }) {
    const params = new URLSearchParams(searchParams);
    if (next.page === 1) params.delete("page");
    else params.set("page", String(next.page));
    if (next.pageSize === DEFAULT_PAGE_SIZE) params.delete("pageSize");
    else params.set("pageSize", String(next.pageSize));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
  }
  // One server page at a time. An uncached page shows the skeleton while it loads; cached pages
  // show instantly.
  const { data } = useStaffList({ page, pageSize });
  // Last known total keeps the pagination row usable while a new page loads.
  const [lastTotal, setLastTotal] = useState<number | null>(null);
  if (data && data.total !== lastTotal) setLastTotal(data.total);
  const dateFormat = new Intl.DateTimeFormat(
    locale === "my" ? "my-MM" : "en-US",
    {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Yangon",
    },
  );

  return (
    <StudentWorkspace>
      <main id="main-content">
        <WorkspacePageHeader
          title={t.title}
          description={t.description}
          actions={canManage ? <AddStaffDialog /> : undefined}
        />
        <div className="px-4 pb-10 md:px-6 xl:px-8">
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              {!data ? (
                <TableSkeleton
                  rows={pageSize}
                  label={t.title}
                  className="min-w-3xl"
                  compact
                  columns={[
                    {
                      label: t.columns.name,
                      placeholder: "text",
                      width: "w-36",
                    },
                    {
                      label: t.columns.email,
                      placeholder: "text",
                      width: "w-48",
                    },
                    {
                      label: t.columns.role,
                      placeholder: "badge",
                      width: "w-20",
                    },
                    {
                      label: t.columns.added,
                      placeholder: "text",
                      width: "w-24",
                    },
                    {
                      label: t.columns.actions,
                      srOnlyLabel: true,
                      placeholder: "button",
                      width: "w-32",
                    },
                  ]}
                />
              ) : (
                <>
                  <Table className="min-w-3xl" aria-label={t.title} compact>
                    <TableHeader>
                      <TableRow>
                        {columns.map((key) => (
                          <TableHead key={key}>{t.columns[key]}</TableHead>
                        ))}
                        <TableHead>
                          <span className="sr-only">{t.columns.actions}</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rows.map((member) => (
                        <TableRow
                          key={member.id}
                          className="transition-colors hover:bg-muted/40"
                        >
                          <TableCell className="min-w-28 font-semibold wrap-anywhere">
                            {member.name}
                            {member.id === currentUserId && (
                              <Badge variant="tint" className="ml-2 py-0.5">
                                {t.you}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {member.email}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                member.role === "super_admin"
                                  ? "purple"
                                  : "secondary"
                              }
                            >
                              {member.role === "super_admin"
                                ? dictionary.sidebar.superAdminRole
                                : dictionary.sidebar.adminRole}
                            </Badge>
                            {member.deactivated && (
                              <Badge variant="secondary" className="ml-2">
                                {t.deactivated}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            {dateFormat.format(new Date(member.createdAt))}
                          </TableCell>
                          <TableCell className="text-right">
                            {member.id === currentUserId ? (
                              <ChangePasswordDialog
                                trigger={
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                  >
                                    {t.reset.changeOwn}
                                  </Button>
                                }
                              />
                            ) : canManage && member.deactivated ? (
                              <div className="flex flex-wrap justify-end gap-2">
                                <DeactivateStaffDialog
                                  mode="reactivate"
                                  staffMember={{
                                    id: member.id,
                                    name: member.name,
                                  }}
                                />
                              </div>
                            ) : canManage ? (
                              <div className="flex flex-wrap justify-end gap-2">
                                <ChangeRoleDialog
                                  staffMember={{
                                    id: member.id,
                                    name: member.name,
                                    role: member.role,
                                  }}
                                />
                                {member.role === "admin" && (
                                  <ResetPasswordDialog
                                    staffMember={{
                                      id: member.id,
                                      name: member.name,
                                    }}
                                  />
                                )}
                                <DeactivateStaffDialog
                                  mode="deactivate"
                                  staffMember={{
                                    id: member.id,
                                    name: member.name,
                                  }}
                                />
                              </div>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
              {lastTotal !== null && (
                <Pagination
                  currentPage={page}
                  onPageChange={(next) =>
                    setTableState({ page: next, pageSize })
                  }
                  pageSize={pageSize}
                  onPageSizeChange={(size) =>
                    setTableState({ page: 1, pageSize: size })
                  }
                  tableLabel={t.title}
                  totalRows={lastTotal}
                  totalPages={Math.max(1, Math.ceil(lastTotal / pageSize))}
                />
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </StudentWorkspace>
  );
}

// Invalid or missing values fall back to the defaults.
function parsePage(value: string | null): number {
  const page = Number(value);
  return /^\d+$/.test(value ?? "") && page >= 1 && Number.isSafeInteger(page)
    ? page
    : 1;
}

function parsePageSize(value: string | null): PageSize {
  return PAGE_SIZES.find((size) => String(size) === value) ?? DEFAULT_PAGE_SIZE;
}
