"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import type { ContentEvent } from "../types";

const dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Yangon",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** One line per event, newest first (the server sends them that way). Collapsed on phones. */
export function ContentHistory({ history }: { history: ContentEvent[] }) {
  const t = useLocale().dictionary.content.history;
  const [open, setOpen] = useState(false);
  const listId = "content-history-list";
  return (
    <Card>
      <CardHeader className="px-4 pt-4 pb-3 md:px-5">
        <CardTitle className="text-sm font-semibold">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            className="flex w-full items-center justify-between gap-2 text-start md:pointer-events-none md:cursor-default"
            onClick={() => setOpen((v) => !v)}
          >
            {t.title}
            <ChevronDown
              aria-hidden="true"
              className={cn("size-4 md:hidden", open && "rotate-180")}
            />
          </button>
        </CardTitle>
      </CardHeader>
      <CardContent
        id={listId}
        className={cn("px-4 pb-4 md:block md:px-5", open ? "block" : "hidden")}
      >
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.empty}</p>
        ) : (
          <ol className="space-y-2 text-sm">
            {history.map((event) => (
              <li key={event.id}>
                <p>
                  {t.line
                    .replace("{action}", () => t.actions[event.action])
                    .replace("{name}", () => event.actorName)}
                  <span className="text-muted-foreground">
                    {" · "}
                    {dateTime.format(new Date(event.createdAt))}
                  </span>
                </p>
                {event.comment && (
                  <blockquote className="mt-1 border-s-2 ps-3 text-muted-foreground wrap-anywhere">
                    {event.comment}
                  </blockquote>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
