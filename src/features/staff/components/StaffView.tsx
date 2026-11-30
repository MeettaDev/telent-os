"use client";

import { Pagination, usePagination } from "@/common/components/Pagination";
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
import { ChangePasswordDialog } from "@/features/settings/components/ChangePasswordDialog";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import type { StaffMember } from "@/lib/server/staff-directory";
import { useLocale } from "@/providers/locale-provider";

const columns = ["name", "email", "role", "added"] as const;

export function StaffView({
  staff,
  currentUserId,
  canManage,
}: {
  staff: StaffMember[];
  currentUserId: number;
  canManage: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.staff;
  const { pageRows, pagination } = usePagination(staff, "staff");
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
            <CardContent className="p-4 lg:p-6">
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
                  {pageRows.map((member) => (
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
                      <TableCell className="wrap-anywhere">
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
                              <Button type="button" variant="outline" size="sm">
                                {t.reset.changeOwn}
                              </Button>
                            }
                          />
                        ) : canManage && member.role === "admin" ? (
                          <ResetPasswordDialog
                            staffMember={{ id: member.id, name: member.name }}
                          />
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination {...pagination} tableLabel={t.title} />
            </CardContent>
          </Card>
        </div>
      </main>
    </StudentWorkspace>
  );
}
