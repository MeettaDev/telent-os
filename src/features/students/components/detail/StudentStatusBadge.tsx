"use client";
import type { BannerBadge } from "@/features/students/lib/detail-banner";
import { Badge } from "@/components/ui/badge";
import { useLocale } from "@/providers/locale-provider";

export type StatusBadgeKind = BannerBadge;

const statusBadgeVariant = {
  confirmed: "success",
  changeRequested: "destructive",
  planSent: "tint",
  planToWrite: "warning",
  consultationDone: "secondary",
  booked: "purple",
  notBooked: "secondary",
} as const;

export function StudentStatusBadge({ kind }: { kind: StatusBadgeKind | null }) {
  const { dictionary } = useLocale();
  if (!kind) return null;
  return (
    <Badge variant={statusBadgeVariant[kind]}>
      {dictionary.detailLayout.badge[kind]}
    </Badge>
  );
}
