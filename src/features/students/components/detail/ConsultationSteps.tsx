"use client";
import { Check } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { yangonDay, yangonTime } from "@/features/students/lib/detail-labels";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

type Props = {
  booking: { startsAt: string; mode: "office" | "online" } | null;
  completed: { at: string; byName: string | null } | null;
  planSent: { version: number } | null;
  confirmed: { at: string; method: string } | null;
};

function Step({
  done,
  title,
  detail,
}: {
  done: boolean;
  title: string;
  detail: string;
}) {
  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border",
          done
            ? "border-transparent bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
            : "border-border bg-card",
        )}
      >
        {done && <Check className="size-3.5" />}
      </span>
      <div className="min-w-0">
        <p
          className={cn(
            "text-sm font-semibold leading-5",
            !done && "text-muted-foreground",
          )}
        >
          {title}
        </p>
        <p className="text-xs leading-5 text-muted-foreground wrap-anywhere">
          {detail}
        </p>
      </div>
    </li>
  );
}

export function ConsultationSteps({
  booking,
  completed,
  planSent,
  confirmed,
}: Props) {
  const { dictionary, locale } = useLocale();
  const d = dictionary.detailLayout;
  const time = (iso: string) => yangonTime(iso, locale);
  const day = (iso: string) => yangonDay(iso, locale);
  const methods: Record<string, string> = {
    student_acceptance: d.steps.methodApp,
    admin_confirmation: d.steps.methodInPerson,
  };
  const modes = { online: d.steps.online, office: d.steps.office };

  const bookDetail = booking
    ? d.steps.bookDetail
        .replace("{day}", day(booking.startsAt))
        .replace("{time}", time(booking.startsAt))
        .replace("{mode}", modes[booking.mode])
    : completed
      ? day(completed.at)
      : d.steps.bookNone;
  const callDetail = completed
    ? completed.byName
      ? d.steps.callBy
          .replace("{date}", day(completed.at))
          .replace("{name}", completed.byName)
      : d.steps.callDone.replace("{date}", day(completed.at))
    : d.steps.callNone;
  const confirmDetail = confirmed
    ? [
        d.steps.confirmed.replace("{date}", day(confirmed.at)),
        Object.hasOwn(methods, confirmed.method)
          ? methods[confirmed.method]
          : confirmed.method,
      ]
        .filter(Boolean)
        .join(" · ")
    : d.steps.confirmNone;
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{d.steps.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          <Step
            done={!!booking || !!completed}
            title={d.steps.book}
            detail={bookDetail}
          />
          <Step done={!!completed} title={d.steps.call} detail={callDetail} />
          <Step
            done={!!planSent}
            title={d.steps.plan}
            detail={
              planSent
                ? d.steps.planSent.replace(
                    "{version}",
                    String(planSent.version),
                  )
                : d.steps.planNone
            }
          />
          <Step
            done={!!confirmed}
            title={d.steps.confirm}
            detail={confirmDetail}
          />
        </ol>
      </CardContent>
    </Card>
  );
}
