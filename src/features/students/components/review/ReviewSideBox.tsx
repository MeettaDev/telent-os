import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export type SideRow = { label: string; value: ReactNode };

/**
 * A read-only box beside a review page's decision (Student's score, Reported balance, Chosen hospital):
 * a title and label/value rows. The page maps its read model to rows; `badges` sit under the rows.
 */
export function ReviewSideBox({
  title,
  rows,
  badges,
}: {
  title: string;
  rows: SideRow[];
  badges?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <dl className="grid gap-2 text-sm leading-5">
          {rows.map((row) => (
            <div
              key={row.label}
              className="grid gap-1 sm:grid-cols-5 sm:gap-3"
            >
              <dt className="font-semibold text-muted-foreground sm:col-span-2">
                {row.label}
              </dt>
              <dd className="wrap-anywhere sm:col-span-3">{row.value}</dd>
            </div>
          ))}
        </dl>
        {badges && <div className="flex flex-wrap gap-2">{badges}</div>}
      </CardContent>
    </Card>
  );
}
