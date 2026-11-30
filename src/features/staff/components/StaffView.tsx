"use client";

import { useState } from "react";
import {
  DEFAULT_PAGE_SIZE,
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
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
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
                  rows={
                    lastTotal === null
                      ? pageSize
                      : Math.min(
                          pageSize,
                          Math.max(1, lastTotal - (page - 1) * pageSize),
                        )
                  }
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
                          <TableCell className="font-semibold wrap-anywhere">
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
                            ) : canManage && member.role === "admin" ? (
                              <ResetPasswordDialog
                                staffMember={{
                                  id: member.id,
                                  name: member.name,
                                }}
                              />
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
                  onPageChange={setPage}
                  pageSize={pageSize}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setPage(1);
                  }}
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
