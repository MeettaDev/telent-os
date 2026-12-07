"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  yangonDate,
  yangonDay,
  yangonTime,
} from "@/features/students/lib/detail-labels";
import type { ActivityEntry } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

const SHOWN = 20;

/** 02.7: staff-only Activity, newest first (the server sorts); 20 rows, then Show all. */
export function ActivityCard({ entries }: { entries: ActivityEntry[] }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.activity;
  const outcomes: Record<string, string> = dictionary.recordOutcome.outcomes;
  const routes: Record<string, string> = dictionary.universityWorkspace.routes;
  const [all, setAll] = useState(false);
  if (!entries.length) return null;
  const shown = all ? entries : entries.slice(0, SHOWN);
  const day = (iso: string | null) => (iso ? yangonDay(iso, locale) : "");
  // A move can stay inside one day, so moved lines carry the time too.
  const dayTime = (iso: string | null) =>
    iso ? yangonDay(iso, locale) + " " + yangonTime(iso, locale) : "";

  const line = (entry: ActivityEntry) => {
    const version = String(entry.version ?? "");
    switch (entry.kind) {
      case "added":
        return entry.byName
          ? t.added.replace("{name}", entry.byName)
          : t.addedNoName;
      case "signed_up":
        return t.signedUp;
      case "booked":
        return t.booked
          .replace("{day}", day(entry.startsAt))
          .replace(
            "{time}",
            entry.startsAt ? yangonTime(entry.startsAt, locale) : "",
          );
      case "completed":
        return t.completed.replace("{day}", day(entry.startsAt));
      case "no_show":
        return t.noShow.replace("{day}", day(entry.startsAt));
      case "cancelled":
        return t.cancelled.replace("{day}", day(entry.startsAt));
      case "outcome": {
        if (entry.result === "moved")
          return t.moved
            .replace("{from}", dayTime(entry.previousStartsAt))
            .replace("{to}", dayTime(entry.newStartsAt));
        if (entry.result === "no_show") return t.outcomeNoShow;
        const outcome = entry.outcome
          ? (outcomes[entry.outcome] ?? entry.outcome)
          : "";
        return entry.routeId
          ? t.outcomeRoute
              .replace("{outcome}", outcome)
              .replace("{route}", routes[entry.routeId] ?? entry.routeId)
          : t.outcome.replace("{outcome}", outcome);
      }
      case "owner_changed": {
        const side = (name: string | null) => name ?? t.ownerUnassigned;
        const to =
          entry.reason === "deactivation"
            ? t.ownerDeactivated
            : side(entry.toName);
        // One pass, so a name that contains "{to}" or "$&" is never re-read.
        return t.ownerChanged.replace(/\{(from|to)\}/g, (_, key: string) =>
          key === "from" ? side(entry.fromName) : to,
        );
      }
      case "plan_sent":
        return t.planSent.replace("{version}", version);
      case "plan_withdrawn":
        return t.planWithdrawn.replace("{version}", version);
      case "plan_confirmed":
        return (
          entry.method === "student_acceptance"
            ? t.planConfirmedApp
            : entry.method === "admin_confirmation"
              ? t.planConfirmedInPerson
              : t.planConfirmed
        ).replace("{version}", version);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{t.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {shown.map((entry, index) => {
            const text = line(entry);
            // "added" already names the staff member.
            const by =
              entry.byName && entry.kind !== "added"
                ? t.by.replace("{line}", text).replace("{name}", entry.byName)
                : text;
            return (
              <li
                key={index}
                className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 py-3 first:pt-0 last:pb-0"
              >
                <time
                  dateTime={entry.at}
                  title={
                    yangonDate(entry.at, locale) +
                    " " +
                    yangonTime(entry.at, locale)
                  }
                  className="text-xs font-semibold text-muted-foreground"
                >
                  {yangonDate(entry.at, locale)}
                </time>
                <p className="min-w-0 text-sm leading-5 wrap-anywhere">{by}</p>
              </li>
            );
          })}
        </ul>
        {entries.length > SHOWN && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-3 mt-3 text-sm"
            aria-expanded={all}
            onClick={() => setAll((value) => !value)}
          >
            {all ? t.showLess : t.showAll.replace("{count}", String(entries.length))}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
