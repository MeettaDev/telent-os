"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Popover as PopoverPrimitive } from "radix-ui";
import { toast } from "sonner";
import { setNextAction } from "@/app/(workspace)/students/actions";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent } from "@/components/ui/popover";
import {
  fieldLabel,
  useOwnerField,
} from "@/features/students/components/NextActionFields";
import { OwnerPicker } from "@/features/students/components/OwnerPicker";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { studentKeys } from "@/features/students/queries";
import {
  setNextActionInputSchema,
  type SetNextActionResult,
  type StudentJourney,
} from "@/features/students/types/detail";
import { actorSchema } from "@/features/students/types/student";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

/** Set the next action, whose turn, check date and owner on a student's active journey: a card under the Set next action button. */
export function NextActionDialog({
  studentId,
  studentName,
  journey,
  anchor,
  onClose,
  returnFocus,
}: {
  studentId: number;
  studentName: string;
  journey: StudentJourney;
  /** The button that opened it: the card hangs under it. */
  anchor: HTMLElement | null;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary, locale } = useLocale();
  const s = dictionary.students;
  const t = dictionary.studentWorkspace;
  const queryClient = useQueryClient();
  const prefix = useId();
  const [action, setAction] = useState(journey.customAction ?? "");
  const [turn, setTurn] = useState(journey.turn);
  const [date, setDate] = useState(journey.nextCheck ?? "");
  const ownerField = useOwnerField(prefix + "owner", journey.owner);
  const [error, setError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  // Captured when the card opens: a refetch while it is open must not refresh the revision this save is checked against.
  const [openedRevision] = useState(journey.revision);

  const save = useMutation({
    mutationFn: async (
      input: Parameters<typeof setNextAction>[0],
    ): Promise<SetNextActionResult | { ok: false; code: "NETWORK" }> => {
      try {
        return await setNextAction(input);
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },
    onSuccess(result) {
      if (result.ok) {
        toast.success(s.detailDialogSuccess);
        onClose();
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        return;
      }
      if (result.code === "STALE" || result.code === "NOT_FOUND") {
        // Show what the other person saved, and make this form read-only.
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        setDone(true);
      }
      if (result.code === "STUDENT_DEACTIVATED") {
        // 16.1: the student's account is closed: refresh (they leave the lists), form read-only.
        void queryClient.invalidateQueries({ queryKey: studentKeys.all });
        setDone(true);
        setError(dictionary.errors.studentDeactivated);
        return;
      }
      if (result.code === "OWNER_UNAVAILABLE") {
        // The picked owner was deactivated: show it on the field and refresh the options.
        void queryClient.invalidateQueries({
          queryKey: [...studentKeys.all, "staffOptions"],
          refetchType: "all",
        });
        ownerField.setError(
          s.ownerUnavailable.replace("{name}", () => ownerField.owner?.name ?? ""),
        );
        document.getElementById(ownerField.id)?.focus();
        return;
      }
      setError(
        result.code === "STALE"
          ? s.detailDialogStale
          : result.code === "NOT_FOUND"
            ? s.detailDialogGone
            : result.code === "FORBIDDEN"
              ? s.addErrors.forbidden
              : result.code === "NETWORK"
                ? s.detailDialogNetwork
                : s.addErrors.failed,
      );
    },
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (save.isPending || done) return;
    setError(null);
    setDateError(null);
    if (!ownerField.check(s.addOwnerPick)) return;
    const parsed = setNextActionInputSchema.safeParse({
      studentId,
      journeyId: journey.id,
      customAction: action,
      nextCheck: date || null,
      turn,
      ownerId: ownerField.owner?.id ?? null,
      expectedRevision: openedRevision,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.path[0] === "ownerId") {
        ownerField.setError(s.detailDialogOwnerNeeded);
        document.getElementById(ownerField.id)?.focus();
      } else if (issue?.path[0] === "nextCheck") {
        setDateError(s.addErrors.pastDueDate);
        document.getElementById(prefix + "date")?.focus();
      } else setError(s.addErrors.failed);
      return;
    }
    save.mutate(parsed.data);
  }

  const formId = prefix + "form";
  const d = dictionary.detailLayout.nextAction;
  const dirty =
    action !== (journey.customAction ?? "") ||
    turn !== journey.turn ||
    date !== (journey.nextCheck ?? "") ||
    (ownerField.owner?.id ?? null) !== (journey.owner?.id ?? null);
  const turnOptions = [
    { value: "meetta", label: t.meetta },
    { value: "student", label: t.student },
    { value: "office", label: d.office },
    { value: "noOne", label: t.noOne },
  ] as const;
  // A chip fills WHAT in the current locale and sets whose turn.
  const chips = [
    { text: d.chips.file, turn: "student" },
    { text: d.chips.chat, turn: "student" },
    { text: d.chips.call, turn: "student" },
    { text: d.chips.university, turn: "office" },
  ] as const;
  const ownerInitial = (
    Array.from(ownerField.owner?.name.trim() ?? "")[0] ?? ""
  ).toUpperCase();
  const pill =
    "h-11 rounded-full border-transparent bg-muted px-4 text-sm font-medium hover:bg-muted/80";
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <PopoverPrimitive.Anchor
        virtualRef={{
          current: anchor ?? document.getElementById("main-content"),
        }}
      />
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        collisionPadding={16}
        aria-label={d.title.replace("{name}", studentName)}
        className="w-[min(24rem,calc(100vw-2rem))] gap-0 rounded-2xl p-5 shadow-xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(prefix + "action")?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
        onEscapeKeyDown={(event) => {
          // Escape first closes an open suggestions list (the owner picker), not the card.
          if (
            event.target instanceof Element &&
            event.target.closest('[aria-expanded="true"]')
          )
            event.preventDefault();
        }}
        // A click outside never throws away typed changes; Esc and Cancel still close.
        onInteractOutside={(event) => {
          if (dirty || save.isPending) event.preventDefault();
        }}
      >
        <h2 className="text-base leading-6 font-bold">
          {d.title.replace("{name}", studentName)}
        </h2>
        <form id={formId} noValidate className="mt-4" onSubmit={submit}>
          <fieldset
            disabled={save.isPending || done}
            aria-busy={save.isPending}
            className="min-w-0 space-y-4"
          >
            <div
              role="radiogroup"
              aria-labelledby={prefix + "turn"}
              className="space-y-1.5"
            >
              <span
                id={prefix + "turn"}
                className={cn(fieldLabel, "text-xs uppercase")}
              >
                {s.detailDialogTurn}
              </span>
              <div className="flex gap-0.5 rounded-full bg-muted p-1">
                {turnOptions.map((option) => (
                  <label
                    key={option.value}
                    className={cn(
                      "relative flex min-w-0 cursor-pointer",
                      option.value === "noOne"
                        ? "flex-[0.8]"
                        : option.value === "office"
                          ? "flex-[1.5]"
                          : "flex-1",
                    )}
                  >
                    <input
                      type="radio"
                      name={prefix + "turn"}
                      value={option.value}
                      checked={turn === option.value}
                      onChange={() => {
                        setTurn(actorSchema.parse(option.value));
                        ownerField.setError(null);
                      }}
                      className="peer sr-only"
                    />
                    <span
                      className={cn(
                        "flex w-full items-center justify-center rounded-full px-1.5 py-2 text-center text-xs leading-4 font-semibold text-muted-foreground transition-colors peer-checked:bg-card peer-checked:text-foreground peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                        option.value === "noOne" && "font-medium",
                      )}
                    >
                      {option.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <label
                htmlFor={prefix + "action"}
                className={cn(fieldLabel, "text-xs uppercase")}
              >
                {d.what}
              </label>
              <Input
                id={prefix + "action"}
                className="h-11 rounded-full border-primary/60 px-4"
                maxLength={200}
                autoComplete="off"
                value={action}
                onChange={(event) => setAction(event.target.value)}
              />
              <div className="flex flex-wrap gap-2 pt-1">
                {chips.map((chip) => (
                  <button
                    key={chip.text}
                    type="button"
                    onClick={() => {
                      setAction(chip.text);
                      setTurn(chip.turn);
                      ownerField.setError(null);
                    }}
                    className="rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {chip.text}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor={ownerField.id}
                  className={cn(fieldLabel, "text-xs uppercase")}
                >
                  {s.detailDialogOwner}
                </label>
                <OwnerPicker
                  id={ownerField.id}
                  value={ownerField.owner}
                  onChange={ownerField.onChange}
                  onTextChange={ownerField.onTextChange}
                  error={ownerField.error ?? undefined}
                  menu
                  inputClassName={cn(
                    "rounded-full border-transparent bg-muted text-sm font-medium",
                    ownerField.owner ? "ps-10" : "ps-4",
                  )}
                  adornment={
                    ownerField.owner && (
                      <span
                        aria-hidden="true"
                        className="absolute start-2.5 top-1/2 z-10 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
                      >
                        {ownerInitial}
                      </span>
                    )
                  }
                  labels={{
                    placeholder: s.addOwnerSearch,
                    empty: s.addOwnerEmpty,
                    error: s.addOwnerError,
                    clear: s.addOwnerClear,
                  }}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor={prefix + "date"}
                  className={cn(fieldLabel, "text-xs uppercase")}
                >
                  {s.detailDialogDate}
                </label>
                <DatePicker
                  id={prefix + "date"}
                  getMinDate={yangonToday}
                  value={date}
                  onChange={(value) => {
                    setDate(value);
                    setDateError(null);
                  }}
                  aria-invalid={!!dateError}
                  aria-describedby={
                    dateError ? prefix + "date-error" : undefined
                  }
                  label={s.detailDialogDate}
                  locale={locale === "my" ? "my-MM" : "en-GB"}
                  placeholder={s.addPickDate}
                  clearLabel={s.addClearDate}
                  className={pill}
                  displayOptions={{
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  }}
                />
              </div>
            </div>
            {dateError && (
              <span
                id={prefix + "date-error"}
                className="block text-sm text-destructive"
              >
                {dateError}
              </span>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-full px-5"
              disabled={save.isPending}
              onClick={onClose}
            >
              {done ? t.close : t.cancel}
            </Button>
            {!done && (
              <Button
                type="submit"
                className="h-10 rounded-full px-6"
                disabled={save.isPending}
              >
                {save.isPending ? s.addSaving : s.detailDialogSave}
              </Button>
            )}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
