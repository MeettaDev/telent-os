"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppShellStore } from "@/common/stores/app-shell-store";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

export function WorkspacePageHeader({
  title,
  avatar,
  description,
  actions,
  breadcrumbs,
  breadcrumbLabel,
  children,
  toolbar,
  back,
}: {
  title: ReactNode;
  avatar?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: { label: ReactNode; href?: string }[];
  breadcrumbLabel?: string;
  children?: ReactNode;
  toolbar?: ReactNode;
  back?: { href: string; label: string };
}) {
  const { dictionary } = useLocale();
  const toggle = useAppShellStore((state) => state.toggleMobileSidebar);
  return (
    <header
      className={cn(
        "sticky top-0 z-20 bg-background px-4 pt-4 md:px-6 xl:px-8",
        breadcrumbs || back
          ? "space-y-4 pb-4 sm:pt-8"
          : "space-y-5 pb-5 md:pt-6 xl:pt-8",
      )}
    >
      {back ? (
        <Link
          href={back.href}
          className="inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-muted-foreground hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {dictionary.sidebar.backTo.replace("{name}", () => back.label)}
        </Link>
      ) : breadcrumbs && (
        <nav
          aria-label={breadcrumbLabel ?? dictionary.studentWorkspace.breadcrumb}
          className="flex flex-wrap items-center gap-2 text-sm font-semibold text-muted-foreground"
        >
          {breadcrumbs.map((item, index) => (
            <span
              key={index}
              className="inline-flex min-w-0 max-w-full items-center gap-2 wrap-anywhere"
            >
              {index > 0 && <span aria-hidden="true">/</span>}
              {item.href ? (
                <Link
                  href={item.href}
                  className="rounded-sm hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {item.label}
                </Link>
              ) : (
                <span aria-current="page">{item.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-3 xl:min-w-64 xl:flex-1">
          <Button
            variant="outline"
            size="icon"
            type="button"
            aria-label={dictionary.sidebar.open}
            className="shrink-0 pointer-coarse:size-11 lg:hidden"
            onClick={toggle}
          >
            <Menu aria-hidden="true" />
          </Button>
          {avatar}
          <div className="min-w-0 flex-1">
            <h1
              className={cn(
                "workspace-title-size font-bold leading-tight tracking-tight text-foreground wrap-anywhere",
                breadcrumbs && "leading-8",
              )}
            >
              {title}
            </h1>
            {description && (
              <div className="mt-1 text-sm leading-5 text-muted-foreground">
                {description}
              </div>
            )}
            {children && <div className="mt-1">{children}</div>}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
            {actions}
          </div>
        )}
      </div>
      {toolbar}
    </header>
  );
}
