"use client";

import { useEffect, useRef } from "react";
import {
  BadgeCheck,
  Building2,
  CalendarCheck,
  CalendarRange,
  BookOpen,
  CalendarDays,
  Clapperboard,
  FileText,
  GraduationCap,
  Landmark,
  ListChecks,
  Megaphone,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Settings,
  Shapes,
  ShieldCheck,
  UsersRound,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { NotificationBell } from "@/features/notifications/components";
import { UserProfileMenu } from "@/common/components/UserProfileMenu";
import { useAppShellStore } from "@/common/stores/app-shell-store";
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
import type { Dashboard } from "@/features/dashboard/types";
import { useDashboard } from "@/features/dashboard/queries";

// Every group has a small title with a line under it (never a dropdown); collapsed, groups split by a line.
const groups = [
  {
    title: "overview",
    items: [
      { key: "today", href: "/", icon: CalendarDays },
      { key: "inbox", href: "/inbox", icon: MessageCircle },
    ],
  },
  {
    title: "students",
    items: [
      { key: "students", href: "/students", icon: UsersRound },
      { key: "consultations", href: "/consultations", icon: CalendarCheck },
      { key: "topikCalendar", href: "/topik-calendar", icon: CalendarRange },
    ],
  },
  {
    title: "outreach",
    items: [
      { key: "announcements", href: "/announcements", icon: Megaphone },
      { key: "content", href: "/content", icon: Clapperboard },
    ],
  },
  {
    title: "catalog",
    items: [
      { key: "programs", href: "/programs", icon: GraduationCap },
      { key: "routes", href: "/routes", icon: Route },
      { key: "universities", href: "/universities", icon: Landmark },
      { key: "departments", href: "/departments", icon: Shapes },
      { key: "visas", href: "/visas", icon: BadgeCheck },
      { key: "employers", href: "/employers", icon: Building2 },
    ],
  },
  {
    title: "templates",
    items: [
      { key: "taskTemplates", href: "/task-templates", icon: ListChecks },
      { key: "guides", href: "/guides", icon: BookOpen },
      { key: "templates", href: "/templates", icon: FileText },
    ],
  },
  {
    title: "team",
    items: [{ key: "staff", href: "/staffs", icon: ShieldCheck }],
  },
] as const;

const countKeys = {
  today: "queue",
  inbox: "inboxUnread",
} as const;
const selectCounts = (data: Dashboard) => data.counts;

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
  const closeMobileSidebar = useAppShellStore(
    (state) => state.closeMobileSidebar,
  );
  const toggleSidebar = useAppShellStore((state) => state.toggleSidebar);
  const { data: counts } = useDashboard({ select: selectCounts });

  return (
    <div
      className="flex h-full min-h-0 flex-col p-2.5"
    >
      <div
        className={cn(
          "flex min-h-9 items-center",
          collapsed ? "justify-center" : "justify-between gap-1 pl-2",
        )}
      >
        {!collapsed && (
          <Link
            href="/"
            onClick={closeMobileSidebar}
            aria-label={dictionary.sidebar.today}
            className="flex items-baseline gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="text-xl font-bold tracking-tight text-primary-hover">
              {dictionary.appName}
            </span>
            <span className="text-sm font-semibold text-muted-foreground">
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
            className={cn(
              "size-8 text-muted-foreground pointer-coarse:size-11",
              !collapsed && "-mr-1.5",
            )}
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
        className="mt-3 flex-1 overflow-y-auto"
      >
        {groups.map((group, index) => (
          <div
            key={group.title}
            role="group"
            aria-label={dictionary.sidebar.groups[group.title]}
            // Collapsed: the divider is inset on its own, so the icons stay in one column with the first group's and the footer's.
            className={cn(
              "flex flex-col gap-1",
              index > 0 && "mt-5",
              index > 0 && collapsed && "relative pt-2.5 before:absolute before:inset-x-2 before:top-0 before:border-t before:border-border",
            )}
          >
            {!collapsed && (
              <p
                aria-hidden="true"
                className={cn(
                  "mx-[13px] border-b pb-1 text-[11px] font-semibold leading-4 text-muted-foreground",
                  locale !== "my" && "uppercase tracking-wider",
                )}
              >
                {dictionary.sidebar.groups[group.title]}
              </p>
            )}
            {group.items.map(({ key, href, icon: Icon }) => {
              const active =
                pathname === href ||
                (href !== "/" && pathname.startsWith(`${href}/`)) ||
                (key === "inbox" && pathname === "/messages");
              const countKey =
                key in countKeys ? countKeys[key as keyof typeof countKeys] : null;
              const count = (countKey && counts?.[countKey]) || 0;
              const label = dictionary.sidebar[key];
              const labelWithCount = count > 0 ? `${label} · ${count}` : label;
              return (
                <Link
                  key={key}
                  href={href}
                  onClick={closeMobileSidebar}
                  aria-current={active ? "page" : undefined}
                  aria-label={collapsed || count > 0 ? labelWithCount : undefined}
                  title={collapsed ? labelWithCount : undefined}
                  className={cn(
                    "relative flex min-h-7 items-center gap-2.5 rounded-full py-1 text-sm font-medium transition-colors pointer-coarse:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    "px-[13px]",
                    active
                      ? "bg-primary-tint font-semibold text-primary-hover"
                      : "text-foreground/80 hover:bg-muted",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "size-[18px] shrink-0",
                      !active && "text-muted-foreground",
                    )}
                    strokeWidth={1.8}
                  />
                  {!collapsed && (
                    <span
                      className={cn("min-w-0 flex-1", locale === "my" && "text-sm")}
                    >
                      {label}
                    </span>
                  )}
                  {count > 0 &&
                    (collapsed ? (
                      <span
                        aria-hidden="true"
                        className="absolute right-2.5 top-2 size-2 rounded-full bg-primary ring-2 ring-card"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="ml-auto min-w-5 shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums text-primary-foreground"
                      >
                        {count > 99 ? "99+" : count}
                      </span>
                    ))}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      {/* Full-width panel: the menu scrolls behind a clear edge instead of being cut under the bottom three. */}
      <div className="-mx-2.5 -mb-2.5 mt-2 space-y-1 border-t bg-muted/60 p-2.5">
        <NotificationBell collapsed={collapsed} mobile={mobile} onNavigate={closeMobileSidebar} />
        <Link
          href="/settings"
          onClick={closeMobileSidebar}
          aria-current={pathname === "/settings" ? "page" : undefined}
          aria-label={collapsed ? dictionary.sidebar.settings : undefined}
          title={collapsed ? dictionary.sidebar.settings : undefined}
          className={cn(
            "flex min-h-7 items-center gap-2.5 rounded-full py-1 text-sm font-medium pointer-coarse:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "px-[13px]",
            pathname === "/settings"
              ? "bg-primary-tint font-semibold text-primary-hover"
              : "text-foreground/80 hover:bg-muted",
          )}
        >
          <Settings
            aria-hidden="true"
            className="size-[18px] shrink-0 text-muted-foreground"
            strokeWidth={1.8}
          />
          {!collapsed && dictionary.sidebar.settings}
        </Link>
        <UserProfileMenu
          trigger="profile"
          align="start"
          collapsed={collapsed}
        />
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
          "sticky top-0 hidden h-dvh shrink-0 overflow-hidden border-r bg-card transition-[width] duration-200 motion-reduce:transition-none lg:block",
          isSidebarCollapsed ? "w-16" : "w-56",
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
