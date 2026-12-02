"use client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { channelLabel, yangonDate } from "@/features/students/lib/detail-labels";
import type { ContactEntry } from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";

/** 02.6: staff-only contact log, newest first (the server sorts). */
export function ContactHistoryCard({ contacts }: { contacts: ContactEntry[] }) {
  const { dictionary, locale } = useLocale();
  const t = dictionary.contactHistory;
  const channels: Record<string, string> = t.options.channels;
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{t.title}</CardTitle>
      </CardHeader>
      <CardContent>
        {contacts.length ? (
          <ul className="divide-y divide-border">
            {contacts.map((entry) => (
              <li
                key={entry.id}
                className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 py-3 first:pt-0 last:pb-0"
              >
                <p className="text-xs font-semibold text-muted-foreground">
                  {yangonDate(entry.recordedAt, locale)}
                </p>
                <div className="min-w-0">
                  <p className="text-sm leading-5 wrap-anywhere">
                    <span className="font-semibold">
                      {channelLabel(channels, entry.channel)}
                    </span>
                    {entry.note && (
                      <span className="whitespace-pre-wrap">
                        {" · "}
                        {entry.note}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                    {t.recordedBy.replace("{name}", entry.recordedByName)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t.empty}</p>
        )}
      </CardContent>
    </Card>
  );
}
