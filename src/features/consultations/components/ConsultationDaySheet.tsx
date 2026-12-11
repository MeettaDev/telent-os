"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import {
  createBlock,
  removeBlock,
} from "@/app/(workspace)/consultations/actions";
import { BlockedSlot } from "@/features/consultations/components/BlockedSlot";
import { useStaffAction } from "@/features/consultations/hooks/useStaffAction";
import { yangonToday } from "@/features/consultations/lib/yangon";
import { BookingCard } from "@/features/consultations/components/BookingCard";
import { useConsultationDay } from "@/features/consultations/queries";
import type { ConsultationDay } from "@/features/consultations/types";
import { dayTitle } from "@/features/consultations/lib/date-labels";
import { useLocale } from "@/providers/locale-provider";
import { cn } from "@/lib/utils";

// A past day or ended hour reads as unavailable, not as a washed-out active button.
const disabledLook =
  "disabled:border-transparent disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100";

type Slot = ConsultationDay["slots"][number];
type Block = NonNullable<Slot["block"]>;

function SlotRow({
  slot,
  firstOfBlock,
  busy,
  now,
  onBlock,
  onUnblock,
}: {
  slot: Slot;
  firstOfBlock: boolean;
  busy: boolean;
  now: number;
  onBlock: () => void;
  onUnblock: (block: Block, opener: HTMLElement) => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  const { block } = slot;
  // The hour is over: a block would only be refused by the server.
  const ended = Date.parse(slot.startsAt) + 3_600_000 <= now;
  const t = useLocale().dictionary.consultations;
  const cards = slot.bookings.map((booking) => (
    <BookingCard key={booking.id} booking={booking} startsAt={slot.startsAt} />
  ));
  // Cancelled bookings (shown with Show cancelled) don't hold the hour.
  const open = slot.bookings.every((booking) => booking.status === "cancelled");
  return (
    <li
      ref={row}
      data-time={slot.time}
      className="flex gap-3 border-b px-4 py-3 last:border-b-0 md:px-6"
    >
      <span
        className={cn(
          "w-12 shrink-0 text-sm font-semibold tabular-nums text-muted-foreground",
          // Line the hour up with the row's first line: the Block button, a card title, or the blocked label.
          block ? "pt-0.5" : open ? "pt-2" : "pt-3.5",
        )}
      >
        {slot.time}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        {block ? (
          <BlockedSlot
            block={block}
            compact={!firstOfBlock}
            pending={busy}
            onUnblock={() => {
              const opener = row.current?.querySelector<HTMLElement>(
                "[data-block] button",
              );
              if (opener) onUnblock(block, opener);
            }}
          >
            {cards}
          </BlockedSlot>
        ) : (
          <>
            {cards}
            {open && (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">{t.open}</p>
                <Button
                  data-focus
                  aria-label={`${t.block} ${slot.time}`}
                  size="sm"
                  variant="outline"
                  className={disabledLook}
                  disabled={ended}
                  aria-disabled={busy}
                  onClick={onBlock}
                >
                  {t.block}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function SlotsSkeleton() {
  const t = useLocale().dictionary.consultations;
  return (
    <div aria-busy="true" aria-label={t.title}>
      <LoadingStatus />
      <ul>
        {Array.from({ length: 12 }, (_, index) => (
          <li
            key={index}
            className="flex gap-3 border-b px-4 py-3 last:border-b-0 md:px-6"
          >
            <SkeletonBlock className="h-4 w-12" />
            <SkeletonBlock className="h-5 w-40" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConsultationDaySheet({
  date,
  cancelled,
  onClose,
}: {
  date: string | null;
  cancelled: boolean;
  onClose: () => void;
}) {
  const t = useLocale().dictionary.consultations;
  // Keep the last date while the sheet animates closed so it doesn't go blank.
  const [lastDate, setLastDate] = useState(date);
  if (date && date !== lastDate) setLastDate(date);
  const shown = date ?? lastDate;
  return (
    <Sheet open={date !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md"
        onCloseAutoFocus={(event) => {
          // No trigger element: hand focus back to the day cell that opened the sheet.
          const cell = shown
            ? document.querySelector<HTMLElement>(`[data-day="${shown}"]`)
            : null;
          if (cell) {
            event.preventDefault();
            cell.focus();
          }
        }}
      >
        <div className="flex items-start justify-between gap-3 border-b px-4 py-4 md:px-6">
          <div className="min-w-0">
            <SheetTitle className="text-lg font-semibold">
              {shown ? dayTitle(shown, t, true) : ""}
            </SheetTitle>
            <SheetDescription className="text-sm text-muted-foreground">
              {t.sheetDescription}
            </SheetDescription>
          </div>
          <SheetClose asChild>
            <Button
              data-sheet-close
              variant="ghost"
              size="icon"
              aria-label={t.close}
            >
              <X className="size-5" aria-hidden="true" />
            </Button>
          </SheetClose>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-8">
          {shown && <DayBody date={shown} cancelled={cancelled} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DayBody({ date, cancelled }: { date: string; cancelled: boolean }) {
  const t = useLocale().dictionary.consultations;
  const { data, isError, refetch } = useConsultationDay({ date, cancelled });
  const { run, pending: step } = useStaffAction<"block">(t.blockErrors);
  const pending = step !== null;
  const [now, setNow] = useState(() => Date.now());
  // Re-evaluate which hours have ended while the sheet stays open.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [asking, setAsking] = useState<Block | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // 250 ms: after the confirm dialog's 200 ms fade, which would otherwise take focus back.
  // Row control, else the day-level one, else Close: never leave focus on <body>.
  const focusRow = (time: string) =>
    setTimeout(() => {
      const find = (selector: string) =>
        document.querySelector<HTMLElement>(selector);
      (
        find(
          `li[data-time="${time}"] :is([data-focus]:enabled, [data-block] button)`,
        ) ??
        find("[data-day-block]:enabled") ??
        find("[data-sheet-close]")
      )?.focus();
    }, 250);
  if (isError && !data)
    return (
      <div role="alert" className="space-y-3 p-4 md:p-6">
        <p className="text-sm text-destructive">{t.loadError}</p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          {t.retry}
        </Button>
      </div>
    );
  if (!data) return <SlotsSkeleton />;
  const allBlocked = data.slots.every((slot) => slot.block);
  const past = date < yangonToday();
  const seen = new Set<string>();
  return (
    <>
      <div className="flex justify-end border-b px-4 py-3 md:px-6">
        <Button
          size="sm"
          variant="outline"
          className={cn(
            disabledLook,
            "aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
          )}
          data-day-block
          disabled={past}
          aria-disabled={allBlocked || pending}
          onClick={async () => {
            if (allBlocked) return;
            await run(
              "block",
              () => createBlock({ kind: "day", date }),
              t.blockDone,
            );
          }}
        >
          {t.blockDay}
        </Button>
      </div>
      <ul>
        {data.slots.map((slot) => {
          const first = !slot.block || !seen.has(slot.block.id);
          if (slot.block) seen.add(slot.block.id);
          return (
            <SlotRow
              key={slot.time}
              slot={slot}
              firstOfBlock={first}
              busy={pending}
              now={now}
              onBlock={async () => {
                const message = await run(
                  "block",
                  () =>
                    createBlock({
                      kind: "slot",
                      date,
                      hour: Number(slot.time.slice(0, 2)),
                    }),
                  t.blockDone,
                );
                if (!message) focusRow(slot.time);
              }}
              onUnblock={(block, el) => {
                opener.current = el;
                setAsking(block);
              }}
            />
          );
        })}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(next) => {
          if (next) return;
          setAsking(null);
          setTimeout(() => opener.current?.focus(), 50);
        }}
        tone="default"
        title={t.unblockTitle}
        description={t.unblockDescription}
        confirmLabel={t.blockedUnblock}
        cancelLabel={t.cancel}
        isPending={pending}
        onConfirm={async () => {
          if (!asking) return;
          const block = asking;
          const message = await run(
            "block",
            () => removeBlock({ blockId: block.id }),
            t.unblockDone,
            { missingIsDone: true },
          );
          setAsking(null);
          if (!message) {
            const time = data.slots.find((s) => s.block?.id === block.id)?.time;
            if (time) focusRow(time);
          }
        }}
      />
    </>
  );
}
