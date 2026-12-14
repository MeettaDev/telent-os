"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { StudentListRow } from "@/features/students/types/list";
import { useRouteNames } from "@/features/universities/route-names";
import { useLocale } from "@/providers/locale-provider";

/** Short route label (E-7-M, Root, Caregiver...); any other route keeps its long catalog name, an unknown id its code. */
export function useRouteLabel() {
  const { dictionary } = useLocale();
  const short: Record<string, string> = dictionary.students.list.route;
  const { routes: long } = useRouteNames();
  return (route: { id: string; code: string }) =>
    short[route.id] ?? long[route.id] ?? route.code;
}

/** One Board card: name link, "Route · School", and the next-step chip tinted by whose turn it is. */
export function StudentCard({ student }: { student: StudentListRow }) {
  const { dictionary } = useLocale();
  const t = dictionary.students.list;
  const routeLabel = useRouteLabel();
  const route = student.route ? routeLabel(student.route) : null;
  const action = student.customAction?.trim();
  const variant = !action
    ? "destructive"
    : student.turn === "meetta"
      ? "tint"
      : student.turn === "student"
        ? "warning"
        : "secondary";
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-xs">
      <Link
        href={"/students/" + student.id}
        className="rounded-sm text-base font-semibold wrap-anywhere hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {student.name}
      </Link>
      <p className="mt-1 text-sm text-muted-foreground wrap-anywhere">
        {route
          ? student.school
            ? route + " · " + student.school
            : route
          : t.routeNotSet}
      </p>
      <Badge
        variant={variant}
        className="mt-2 max-w-full whitespace-normal text-start wrap-anywhere"
      >
        {action || t.noAction}
      </Badge>
    </div>
  );
}
