"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useStaffSession } from "@/common/auth/staff-session";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ChangePasswordDialog } from "@/features/settings/components/ChangePasswordDialog";
import { EditNameDialog } from "@/features/settings/components/EditNameDialog";
import { StudentWorkspace } from "@/features/students/components/StudentWorkspace";
import { useLocale } from "@/providers/locale-provider";

export function MyAccountView() {
  const { dictionary } = useLocale();
  const t = dictionary.settings.account;
  const { name, email, role } = useStaffSession();
  const rows = [
    {
      label: t.name,
      value: (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="min-w-0">{name}</span>
          <EditNameDialog name={name} />
        </div>
      ),
    },
    { label: t.email, value: email },
    {
      label: t.role,
      value: (
        <Badge variant={role === "super_admin" ? "purple" : "secondary"}>
          {role === "super_admin"
            ? dictionary.sidebar.superAdminRole
            : dictionary.sidebar.adminRole}
        </Badge>
      ),
    },
  ];

  return (
    <StudentWorkspace>
      <main id="main-content">
        <WorkspacePageHeader
          title={t.title}
          description={t.description}
          actions={<ChangePasswordDialog />}
        />
        <div className="px-4 pb-10 md:px-6 xl:px-8">
          <Card className="max-w-2xl">
            <CardContent className="p-4 lg:p-6">
              <dl className="divide-y">
                {rows.map(({ label, value }) => (
                  <div
                    key={label}
                    className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[10rem_1fr] sm:gap-4"
                  >
                    <dt className="text-sm font-semibold text-muted-foreground">
                      {label}
                    </dt>
                    <dd className="min-w-0 font-semibold wrap-anywhere">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
          <Card className="mt-4 max-w-2xl">
            <CardContent className="p-0">
              <Link
                href="/settings/guides"
                className="flex items-center justify-between gap-3 rounded-xl p-4 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:p-6"
              >
                <span className="min-w-0">
                  <span className="block font-semibold">{dictionary.chatContent.link}</span>
                  <span className="block text-sm text-muted-foreground">{dictionary.chatContent.linkDescription}</span>
                </span>
                <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              </Link>
            </CardContent>
          </Card>
        </div>
      </main>
    </StudentWorkspace>
  );
}
