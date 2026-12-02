"use client";
import type { BannerKind } from "@/features/students/lib/detail-banner";
import { Badge } from "@/components/ui/badge";
import { useLocale } from "@/providers/locale-provider";

export type StatusBadgeKind = Exclude<BannerKind, "noJourney">;

const statusBadgeVariant = {
  confirmed: "success",
  changeRequested: "destructive",
  planSent: "tint",
  planToWrite: "warning",
  booked: "purple",
  notBooked: "secondary",
} as const;

export function StudentStatusBadge({
  kind,
}: {
  kind: StatusBadgeKind | null;
}) {
  const { dictionary } = useLocale();
  if (!kind) return null;
  return (
    <Badge variant={statusBadgeVariant[kind]}>
      {dictionary.detailLayout.badge[kind]}
    </Badge>
  );
}
