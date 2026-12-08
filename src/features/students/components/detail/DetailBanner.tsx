"use client";
import type { ReactNode } from "react";
import {
  CalendarClock,
  CheckCircle2,
  FileText,
  MessageSquareWarning,
  Send,
  Info,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { StatusBadgeKind } from "./StudentStatusBadge";

const icons: Record<StatusBadgeKind, LucideIcon> = {
  confirmed: CheckCircle2,
  changeRequested: MessageSquareWarning,
  planSent: Send,
  planToWrite: FileText,
  consultationDone: CheckCircle2,
  booked: CalendarClock,
  notBooked: CalendarClock,
};

/** One line for the current state and at most one action; ux supplies the text and the button. */
export function DetailBanner({
  badge,
  text,
  sub,
  action,
  tone = "primary",
}: {
  badge: StatusBadgeKind | null;
  text: string;
  sub?: string;
  action?: ReactNode;
  /** muted = a closed or read-only state (16.2), not something to act on. */
  tone?: "primary" | "muted";
}) {
  const Icon = badge ? icons[badge] : Info;
  return (
    <Card
      className={
        tone === "muted"
          ? "border-border bg-muted/60"
          : "border-primary/40 bg-primary-tint/60"
      }
    >
      <CardContent className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Icon
            aria-hidden="true"
            className={
              "mt-0.5 size-5 shrink-0 " +
              (tone === "muted" ? "text-muted-foreground" : "text-primary-hover")
            }
          />
          <div role="status" className="min-w-0">
            <h2 className="text-base font-bold leading-6 wrap-anywhere">
              {text}
            </h2>
            {sub && (
              <p className="text-sm leading-5 text-muted-foreground wrap-anywhere">
                {sub}
              </p>
            )}
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </CardContent>
    </Card>
  );
}
