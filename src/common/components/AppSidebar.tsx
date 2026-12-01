"use client";

import { useEffect, useRef } from "react";
import {
  CalendarCheck,
  CalendarDays,
  Landmark,
  ListChecks,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Settings,
  ShieldCheck,
  UsersRound,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { UserProfileMenu } from "@/common/components/UserProfileMenu";
import { useAppShellStore } from "@/common/stores/app-shell-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useLocale } from "@/providers/locale-provider";
import { cn } from "@/lib/utils";
import { waitingCount } from "@/features/inbox/mocks/inbox-data";
import { useStudentsStore } from "@/features/students/stores/students-store";

const items = [
  { key: "today", href: "/", icon: CalendarDays, count: 7 },
  { key: "students", href: "/students", icon: UsersRound, count: undefined },
  { key: "inbox", href: "/inbox", icon: MessageCircle, count: undefined },
  {
    key: "consultations",
    href: "/consultations",
    icon: CalendarCheck,
    count: undefined,
  },
  {
    key: "universities",
    href: "/universities",
    icon: Landmark,
    count: undefined,
  },
  { key: "routes", href: "/routes", icon: Route, count: undefined },
  {
    key: "taskTemplates",
    href: "/task-templates",
    icon: ListChecks,
    count: undefined,
  },
  { key: "staff", href: "/staffs", icon: ShieldCheck, count: undefined },
] as const;

function SidebarContent({
  mobile = false,
  collapsed = false,
}: {
  mobile?: boolean;
  /** Desktop only: icons alone, labels in tooltips. */
  collapsed?: boolean;
}) {
  const { dictionary, locale } = useLocale();
  const pathname = usePathname();
  const waiting = useStudentsStore((state) => waitingCount(state.messages));
  const closeMobileSidebar = useAppShellStore(
    (state) => state.closeMobileSidebar,
  );
  const toggleSidebar = useAppShellStore((state) => state.toggleSidebar);

  return (
    <div
      className={cn("flex h-full min-h-0 flex-col", collapsed ? "p-3" : "p-4")}
    >
      <div
        className={cn(
          "flex min-h-12 items-center",
          collapsed ? "justify-center" : "justify-between gap-2 px-2",
        )}
      >
        {!collapsed && (
          <Link
            href="/"
            onClick={closeMobileSidebar}
            aria-label={dictionary.sidebar.today}
            className="flex items-baseline gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="text-2xl font-bold tracking-tight text-primary-hover">
              {dictionary.appName}
            </span>
            <span className="text-base font-semibold text-muted-foreground">
              OS
            </span>
          </Link>
        )}
        {!mobile && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={
              collapsed
                ? dictionary.sidebar.expand
                : dictionary.sidebar.collapse
            }
            title={
              collapsed
                ? dictionary.sidebar.expand
                : dictionary.sidebar.collapse
            }
            className="text-muted-foreground"
            onClick={toggleSidebar}
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" />
            ) : (
              <PanelLeftClose aria-hidden="true" />
            )}
          </Button>
        )}
        {mobile && (
          <SheetClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={dictionary.sidebar.close}
            >
              <X aria-hidden="true" />
            </Button>
          </SheetClose>
        )}
      </div>
      <nav
        aria-label={dictionary.sidebar.workspace}
        className="mt-6 flex-1 space-y-1 overflow-y-auto"
      >
        {items.map(({ key, href, icon: Icon, count }) => {
          const badgeCount = key === "inbox" ? waiting || undefined : count;
          const active =
            pathname === href ||
            (href !== "/" && pathname.startsWith(`${href}/`)) ||
            (key === "inbox" && pathname === "/messages");
          return (
            <Link
              key={key}
              href={href}
              onClick={closeMobileSidebar}
              aria-current={active ? "page" : undefined}
              aria-label={collapsed ? dictionary.sidebar[key] : undefined}
              title={collapsed ? dictionary.sidebar[key] : undefined}
              className={cn(
                "relative flex min-h-11 items-center gap-3 rounded-xl py-3 text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                collapsed ? "justify-center px-0" : "px-3",
                active
                  ? "bg-primary-tint font-semibold text-primary-hover"
                  : "text-foreground/80 hover:bg-muted",
              )}
            >
              <Icon
                aria-hidden="true"
                className={cn(
                  "size-5 shrink-0",
                  !active && "text-muted-foreground",
                )}
                strokeWidth={1.8}
              />
              {!collapsed && (
                <span className={locale === "my" ? "text-sm" : undefined}>
                  {dictionary.sidebar[key]}
                </span>
              )}
              {/* Collapsed: the count shrinks to a dot on the icon. */}
              {collapsed && badgeCount !== undefined && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute right-2.5 top-2.5 size-2 rounded-full",
                    key === "inbox" ? "bg-primary" : "bg-muted-foreground",
                  )}
                />
              )}
              {!collapsed && badgeCount !== undefined && (
                <Badge
                  variant={key === "inbox" ? "default" : "secondary"}
                  className="ml-auto min-w-6 rounded-full px-2 py-0 text-sm"
                >
                  {badgeCount}
                </Badge>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-3 pt-6">
        <Link
          href="/settings"
          onClick={closeMobileSidebar}
          aria-current={pathname === "/settings" ? "page" : undefined}
          aria-label={collapsed ? dictionary.sidebar.settings : undefined}
          title={collapsed ? dictionary.sidebar.settings : undefined}
          className={cn(
            "flex items-center gap-3 rounded-xl py-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            collapsed ? "justify-center px-0" : "px-3",
            pathname === "/settings"
              ? "bg-primary-tint font-semibold text-primary-hover"
              : "text-foreground/80 hover:bg-muted",
          )}
        >
          <Settings
            aria-hidden="true"
            className="size-5 shrink-0 text-muted-foreground"
            strokeWidth={1.8}
          />
          {!collapsed && dictionary.sidebar.settings}
        </Link>
        {collapsed ? (
          <div className="flex justify-center">
            <UserProfileMenu trigger="avatar" align="start" />
          </div>
        ) : (
          <UserProfileMenu trigger="profile" align="start" />
        )}
      </div>
    </div>
  );
}

export function AppSidebar() {
  const { dictionary } = useLocale();
  const { isMobileSidebarOpen, closeMobileSidebar, isSidebarCollapsed } =
    useAppShellStore();
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (useStudentsStore.getState().hydrated) return;
    if (useStudentsStore.persist) {
      void useStudentsStore.persist.rehydrate();
    } else {
      useStudentsStore.setState({ hydrated: true });
    }
  }, []);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    function closeOnDesktop() {
      if (desktop.matches) closeMobileSidebar();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [closeMobileSidebar]);

  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 border-r bg-card transition-[width] duration-200 motion-reduce:transition-none lg:block",
          isSidebarCollapsed ? "w-[4.5rem]" : "w-60",
        )}
      >
        <SidebarContent collapsed={isSidebarCollapsed} />
      </aside>
      <Sheet
        open={isMobileSidebarOpen}
        onOpenChange={(open) => {
          if (!open) closeMobileSidebar();
        }}
      >
        <SheetContent
          onOpenAutoFocus={() => {
            opener.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
        >
          <SheetTitle className="sr-only">
            {dictionary.sidebar.workspace}
          </SheetTitle>
          <SheetDescription className="sr-only">
            {dictionary.sidebar.navigationDescription}
          </SheetDescription>
          <SidebarContent mobile />
        </SheetContent>
      </Sheet>
    </>
  );
}
