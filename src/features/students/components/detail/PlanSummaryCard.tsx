"use client";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

const dash = "—";

export function PlanSummaryCard({
  href,
  version,
  status,
  school,
  program,
  start,
  topik,
}: {
  href: string;
  version: number;
  status: "sent" | "confirmed";
  school: string | null;
  program: string | null;
  start: string | null;
  topik: string | null;
}) {
  const { dictionary } = useLocale();
  const d = dictionary.detailLayout.plan;
  const rows = [
    [d.school, school],
    [d.program, program],
    [d.start, start],
    [d.topik, topik],
  ] as const;
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
        <CardTitle>
          {d.title} · v{version}
        </CardTitle>
        <Badge variant={status === "confirmed" ? "success" : "tint"}>
          {status === "confirmed" ? d.confirmed : d.sent}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="space-y-3">
          {rows.map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt className="text-xs font-semibold text-muted-foreground">
                {name}
              </dt>
              <dd className="mt-1 text-sm leading-5 wrap-anywhere">
                {value || dash}
              </dd>
            </div>
          ))}
        </dl>
        <Link
          href={href}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "text-sm",
          )}
        >
          {d.open}
        </Link>
      </CardContent>
    </Card>
  );
}
