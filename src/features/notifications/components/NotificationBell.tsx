"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { fill } from "../lib/notification-text";
import { useNotifications } from "../queries";

/**
 * The sidebar Notifications row (same shape as Settings): a link to the Notifications page with the count badge.
 * `onNavigate` runs on click (closes the mobile sidebar).
 */
export function NotificationBell({ collapsed = false, onNavigate }: { collapsed?: boolean; mobile?: boolean; onNavigate?: () => void }) {
  const { dictionary, locale } = useLocale();
  const copy = dictionary.notifications;
  const pathname = usePathname();
  const active = pathname === "/notifications";
  const query = useNotifications();

  // Bell count = stored unread + message rows (computed by the server); null when it can't load.
  const count = query.isError && !query.data ? null : (query.data?.unreadCount ?? null);
  const label =
    count === null
      ? copy.bellLabelUnavailable
      : count > 0
        ? fill(copy.bellLabelUnread, { count })
        : copy.bellLabel;

  // Hidden at 0 and while the first load runs; "–" when it can't load; 99+ cap.
  const badge = query.isPending || count === 0 ? null : count === null ? "–" : count > 99 ? "99+" : String(count);

  return (
    <Link
      aria-current={active ? "page" : undefined}
      aria-label={label}
      className={cn(
        "relative flex min-h-8 w-full items-center gap-2.5 rounded-full px-[13px] py-1.5 text-sm font-medium pointer-coarse:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-primary-tint font-semibold text-primary-hover" : "text-foreground/80 hover:bg-muted",
      )}
      href="/notifications"
      onClick={onNavigate}
      title={collapsed ? label : undefined}
    >
      <Bell aria-hidden="true" className="size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.8} />
      {!collapsed && <span className={cn("min-w-0 flex-1", locale === "my" && "text-sm")}>{copy.title}</span>}
      {badge !== null &&
        (collapsed ? (
          <span
            aria-hidden="true"
            className={cn("absolute right-2.5 top-2 size-2 rounded-full ring-2 ring-card", badge === "–" ? "bg-muted-foreground" : "bg-primary")}
          />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "ml-auto min-w-5 shrink-0 rounded-full px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums",
              badge === "–" ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground",
            )}
          >
            {badge}
          </span>
        ))}
    </Link>
  );
}
