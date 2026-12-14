"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import {
  changeOutcome,
  recordOutcome,
  recordWalkIn,
} from "@/app/(workspace)/students/actions";
import { useStaffSession } from "@/common/auth/staff-session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectDropdown } from "@/common/components/SelectDropdown";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { NotifyStudentCheckbox } from "@/features/notifications/components";
import { useConfirmNotifyCopy } from "@/features/notifications/useConfirmNotifyCopy";
import {
  DueDateField,
  fieldLabel,
} from "@/features/students/components/NextActionFields";
import {
  NOTES_MAX,
  ROUTE_REQUIRED,
  consultationOutcomes,
  buildOutcomeCall,
  yangonParts,
  consultationHours,
  nextPreview,
  recordOutcomeTarget,
  type ConsultationOutcome,
  type OutcomeTarget,
  type OutcomeSuccess,
} from "@/features/students/lib/consultation-outcome";
import {
  yangonDateDay,
  yangonDay,
  yangonTime,
} from "@/features/students/lib/detail-labels";
import { addDays, yangonToday } from "@/features/students/lib/student-workflow";
import { useStudentPlan } from "@/features/students/queries";
import type { StudentDetail } from "@/features/students/types/detail";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { useRouteNames } from "@/features/universities/route-names";
import { Choices } from "./OutcomeChoices";
import { Field } from "./OutcomeField";
import {
  HourSelect,
  ReschedulePicker,
  nextSlot,
  slotError,
  type SlotError,
} from "./ReschedulePicker";
import {
  errorMessage,
  hourLabel,
  staleCodes,
  useOutcomeSave,
  yangonHour,
} from "./outcome-action";

type Result = "completed" | "no_show" | "moved";

/** Change outcome edits the completed booking; Record outcome asks recordOutcomeTarget. */
function findTarget(
  student: StudentDetail,
  mode: "record" | "change",
  source: "header" | "banner",
): OutcomeTarget | null {
  if (mode === "record")
    return recordOutcomeTarget(student, Date.now(), source);
  const done = student.lastCompleted;
  return done
    ? {
        kind: "booking",
        bookingId: done.bookingId,
        startsAt: done.startsAt,
        open: false,
      }
    : null;
}

/**
 * Record outcome (feature doc 02.7), a right sheet, full screen on a phone. `mode` "record" opens on
 * the target recordOutcomeTarget picks (open booking, completed booking without outcome, or a
 * walk-in); "change" is View notes > Change outcome (Completed, prefilled).
 */
export function RecordOutcomeSheet({
  student,
  open,
  onOpenChange,
  mode = "record",
  source = "header",
  returnFocus,
}: {
  student: StudentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: "record" | "change";
  /** Which button opened it: the header or the banner (they pick different bookings). */
  source?: "header" | "banner";
  returnFocus?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        onOpenChange(next);
      }}
    >
      <SheetContent
        side="right"
        className="w-full sm:w-130"
        onCloseAutoFocus={(event) => {
          if (!returnFocus) return;
          event.preventDefault();
          returnFocus();
        }}
      >
        <OutcomeForm
          student={student}
          mode={mode}
          source={source}
          onClose={() => onOpenChange(false)}
          onBusy={setBusy}
        />
      </SheetContent>
    </Sheet>
  );
}

function OutcomeForm({
  student,
  mode,
  source,
  onClose,
  onBusy,
}: {
  student: StudentDetail;
  mode: "record" | "change";
  source: "header" | "banner";
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.recordOutcome;
  const { routes: routeNames } = useRouteNames();
  const staff = useStaffSession();
  const prefix = useId();
  // Fixed when the sheet opens: a refetch under it must not change what it saves.
  const [target] = useState(() => findTarget(student, mode, source));
  const prefill = mode === "change" ? student.latestOutcome : null;

  const [result, setResult] = useState<Result>("completed");
  const [outcome, setOutcome] = useState<ConsultationOutcome | "">(
    prefill?.outcome ?? "",
  );
  const [routeId, setRouteId] = useState(prefill?.routeId ?? "");
  const [notes, setNotes] = useState(prefill?.notes ?? "");
  const [walk, setWalk] = useState(() => {
    const now = yangonHour();
    const last = consultationHours[consultationHours.length - 1];
    return now >= consultationHours[0]
      ? { date: yangonToday(), hour: Math.min(now, last) }
      : { date: addDays(yangonToday(), -1), hour: last };
  });
  // Completed on a booked call: the day and hour it happened, starting at the booked time.
  const [callAt, setCallAt] = useState(() =>
    target?.kind === "booking" ? yangonParts(target.startsAt) : walk,
  );
  const [notify, setNotify] = useState(false);
  const notifyCopy = useConfirmNotifyCopy();
  const [walkMode, setWalkMode] = useState<"office" | "online">("office");
  const [move, setMove] = useState(nextSlot);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [moveError, setMoveError] = useState<SlotError | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const { save, pending } = useOutcomeSave();
  const plan = useStudentPlan(student.id);
  const routes = plan.data?.options.routes ?? [];
  // The prefilled route stays while the options are unknown; once loaded, one that is no longer
  // active is dropped, not saved.
  const routeValue =
    !plan.data || routes.some((route) => route.id === routeId) ? routeId : "";

  if (!target) return null;
  const canChooseResult = target.kind === "booking" && target.open;
  const effective: Result = canChooseResult ? result : "completed";
  const e = t.fieldErrors;

  const clearError = (...keys: string[]) => {
    setErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([key]) => !keys.includes(key)),
      ),
    );
    setFormError(null);
  };

  // The Next card, from the shared table (lib/consultation-outcome.ts).
  const next = nextPreview(
    effective,
    outcome || null,
    !!student.plan,
    yangonToday(),
  );
  const preview = !next
    ? null
    : next.kind === "pick"
      ? { title: null, sub: t.nextPick }
      : next.kind === "kept"
        ? { title: null, sub: t.nextKept }
        : next.kind === "cleared"
          ? { title: null, sub: t.nextCleared }
          : {
              title: t.nextActions[next.key],
              sub:
                t.nextDue.replace("{date}", yangonDateDay(next.due)) +
                " · " +
                (student.journey?.owner?.name ?? staff.name),
            };

  function validate(): boolean {
    if (!target) return false;
    const found: Record<string, string> = {};
    if (effective === "completed") {
      if (!outcome) found.outcome = e.outcomeRequired;
      else if (outcome === ROUTE_REQUIRED && !routeValue)
        found.route = e.routeRequired;
      if (target.kind === "walkIn") {
        if (!walk.date || walk.date > yangonToday())
          found.date = e.dateRequired;
        else if (walk.date === yangonToday() && walk.hour > yangonHour())
          found.hour = e.future;
      }
    }
    if (effective !== "moved" && notes.trim().length > NOTES_MAX)
      found.notes = e.notesTooLong;
    const slot =
      effective === "moved" && target.kind === "booking"
        ? slotError(move.date, move.hour, target.startsAt)
        : null;
    setErrors(found);
    setMoveError(slot);
    const first = found.outcome
      ? "outcome"
      : found.route
        ? "route"
        : found.date
          ? "date"
          : found.hour
            ? "hour"
            : found.notes
              ? "notes"
              : slot
                ? slot === "dateRequired"
                  ? "move-date"
                  : "move-hour"
                : null;
    if (first) document.getElementById(prefix + first)?.focus();
    return first === null;
  }

  // Only a booked call's completed or no-show result can notify (never Change outcome); a move always does, a walk-in has no call to tell about.
  const showNotify =
    target?.kind === "booking" &&
    target.open &&
    mode === "record" &&
    effective !== "moved";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !target || (effective === "completed" && !plan.data)) return;
    setFormError(null);
    if (!validate()) return;
    const toastFor = (r: OutcomeSuccess) => {
      if (effective === "moved")
        return t.movedToast
          .replace("{day}", yangonDateDay(move.date))
          .replace("{time}", hourLabel(move.hour));
      if (r.kept) return t.updated;
      if (r.next)
        return t.saved
          .replace("{action}", t.nextActions[r.next.key])
          .replace("{date}", yangonDateDay(r.next.due));
      return t.savedCleared;
    };
    const built = buildOutcomeCall({
      studentId: student.id,
      target,
      change: mode === "change",
      result: effective,
      outcome: outcome as ConsultationOutcome,
      routeId: routeValue,
      notes,
      walk: { ...walk, mode: walkMode },
      callAt,
      move,
      notifyStudent: showNotify && notify,
    });
    const call = () =>
      built.action === "walkIn"
        ? recordWalkIn(built.input)
        : built.action === "change"
          ? changeOutcome(built.input)
          : recordOutcome(built.input);
    onBusy(true);
    const response = await save(call);
    onBusy(false);
    if (!response) return;
    if (response.ok) {
      toast.success(toastFor(response));
      onClose();
      return;
    }
    const message = errorMessage(
      t.errors,
      response.code,
      dictionary.errors.studentDeactivated,
    );
    if (staleCodes.includes(response.code)) {
      toast.error(message);
      onClose();
      return;
    }
    // Slot taken or blocked, unavailable program, network: the sheet stays open.
    if (response.code === "ROUTE_UNAVAILABLE") setRouteId("");
    setFormError(message);
  }

  const title = mode === "change" ? dictionary.outcomeNotes.change : t.title;
  const intro =
    mode === "change"
      ? t.changeIntro
      : target.kind === "walkIn"
        ? t.walkInIntro
        : effective === "no_show"
          ? t.noShowIntro
          : effective === "moved"
            ? t.movedIntro
            : null;
  const formId = prefix + "form";
  const bookedWhen =
    target.kind === "booking"
      ? yangonDay(target.startsAt) + " · " + yangonTime(target.startsAt)
      : "";

  return (
    <>
      <div className="shrink-0 space-y-1 px-5 pt-5 pb-3 sm:px-8 sm:pt-8">
        <SheetTitle className="pe-8 text-[28px] leading-8 font-bold tracking-tight">
          {title}
        </SheetTitle>
        <SheetDescription className="text-base text-muted-foreground">
          {student.name}
        </SheetDescription>
      </div>
      <form
        id={formId}
        noValidate
        onSubmit={submit}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-2 sm:px-8"
      >
        <fieldset
          disabled={pending}
          aria-busy={pending}
          className="min-w-0 space-y-5 pb-4"
        >
          {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
          {canChooseResult && (
            <div className="space-y-1.5">
              <p id={prefix + "result"} className={fieldLabel}>
                {t.didItHappen}
              </p>
              <Choices
                name={prefix + "result"}
                labelledBy={prefix + "result"}
                variant="segment"
                value={result}
                onChange={(value) => {
                  setResult(value);
                  setErrors({});
                  setMoveError(null);
                  setFormError(null);
                }}
                options={[
                  { value: "completed", label: t.completed },
                  { value: "no_show", label: t.noShow },
                  { value: "moved", label: t.moved },
                ]}
              />
            </div>
          )}

          {effective === "moved" && (
            <ReschedulePicker
              idPrefix={prefix + "move-"}
              date={move.date}
              hour={move.hour}
              onDate={(date) => {
                setMove((current) => ({ ...current, date }));
                setMoveError(null);
                setFormError(null);
              }}
              onHour={(hour) => {
                setMove((current) => ({ ...current, hour }));
                setMoveError(null);
                setFormError(null);
              }}
              error={moveError}
            />
          )}

          {effective === "completed" && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-4">
                {target.kind === "booking" ? (
                  target.open ? (
                    <DueDateField
                      id={prefix + "date"}
                      label={t.date}
                      value={callAt.date}
                      onChange={(date) =>
                        setCallAt((current) => ({ ...current, date }))
                      }
                      error={errors.date}
                    />
                  ) : (
                    <Field id={prefix + "date"} label={t.date}>
                      <Input
                        id={prefix + "date"}
                        readOnly
                        className="h-11 px-3"
                        value={bookedWhen}
                      />
                    </Field>
                  )
                ) : (
                  <DueDateField
                    id={prefix + "date"}
                    label={t.date}
                    value={walk.date}
                    onChange={(date) => {
                      setWalk((current) => ({ ...current, date }));
                      clearError("date", "hour");
                    }}
                    getMaxDate={yangonToday}
                    error={errors.date}
                  />
                )}
                <Field
                  id={prefix + "route"}
                  label={t.program}
                  hint={outcome === ROUTE_REQUIRED ? undefined : t.optional}
                  error={errors.route}
                >
                  <SelectDropdown
                    id={prefix + "route"}
                    invalid={!!errors.route}
                    describedBy={
                      errors.route ? prefix + "route-error" : undefined
                    }
                    disabled={plan.isPending || plan.isError}
                    value={routeValue}
                    onValueChange={(next) => {
                      setRouteId(next);
                      clearError("route");
                    }}
                    emptyLabel={
                      plan.isPending ? t.programLoading : t.programPlaceholder
                    }
                    options={routes.map((route) => ({
                      value: route.id,
                      label: routeNames[route.id] ?? route.code,
                    }))}
                  />
                  {plan.isError && (
                    <p className="text-sm text-destructive">
                      {t.programError}{" "}
                      <button
                        type="button"
                        className="font-semibold underline"
                        onClick={() => void plan.refetch()}
                      >
                        {t.retry}
                      </button>
                    </p>
                  )}
                </Field>
              </div>

              {target.kind === "booking" && target.open && (
                <HourSelect
                  id={prefix + "hour"}
                  label={t.hour}
                  value={callAt.hour}
                  date={callAt.date}
                  error={errors.hour}
                  onChange={(hour) =>
                    setCallAt((current) => ({ ...current, hour }))
                  }
                />
              )}

              {target.kind === "walkIn" && (
                <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-4">
                  <HourSelect
                    id={prefix + "hour"}
                    label={t.hour}
                    value={walk.hour}
                    date={walk.date}
                    hideFuture
                    error={errors.hour}
                    onChange={(hour) => {
                      setWalk((current) => ({ ...current, hour }));
                      clearError("hour");
                    }}
                  />
                  <label className={`${fieldLabel} min-w-0 space-y-1.5`}>
                    <span className="block">{t.mode}</span>
                    <SelectDropdown
                      value={walkMode}
                      onValueChange={(next) =>
                        setWalkMode(next === "online" ? "online" : "office")
                      }
                      options={[
                        { value: "office", label: t.modeOffice },
                        { value: "online", label: t.modeOnline },
                      ]}
                    />
                  </label>
                </div>
              )}

              <div className="space-y-1.5">
                <p id={prefix + "outcome-label"} className={fieldLabel}>
                  {t.outcome}
                </p>
                <Choices
                  name={prefix + "outcome"}
                  labelledBy={prefix + "outcome-label"}
                  variant="chip"
                  value={outcome}
                  options={consultationOutcomes.map((value) => ({
                    value,
                    label: t.outcomes[value],
                  }))}
                  onChange={(value) => {
                    setOutcome(value);
                    clearError("outcome", "route");
                  }}
                />
                {/* Focus target for the missing-outcome error. */}
                <span
                  id={prefix + "outcome"}
                  tabIndex={-1}
                  className="sr-only"
                />
                {errors.outcome && (
                  <p role="alert" className="text-sm text-destructive">
                    {errors.outcome}
                  </p>
                )}
              </div>
            </>
          )}

          {effective !== "moved" && (
            <Field
              id={prefix + "notes"}
              label={t.notes}
              hint={t.optional}
              error={errors.notes}
            >
              <Textarea
                id={prefix + "notes"}
                rows={4}
                value={notes}
                aria-invalid={!!errors.notes}
                aria-describedby={
                  errors.notes ? prefix + "notes-error" : undefined
                }
                onChange={(event) => {
                  setNotes(event.target.value);
                  clearError("notes");
                }}
              />
              <p
                className={cn(
                  "text-end text-xs text-muted-foreground",
                  notes.trim().length > NOTES_MAX && "text-destructive",
                )}
              >
                {t.notesCount.replace("{count}", String(notes.trim().length))}
              </p>
            </Field>
          )}

          {preview && (
            <div className="space-y-1.5">
              <p className={fieldLabel}>{t.next}</p>
              <div className="rounded-xl bg-primary-tint px-4 py-3">
                {preview.title && (
                  <p className="text-base font-semibold">{preview.title}</p>
                )}
                <p
                  className={cn(
                    "text-sm",
                    preview.title ? "text-muted-foreground" : "text-foreground",
                  )}
                >
                  {preview.sub}
                </p>
              </div>
            </div>
          )}
        </fieldset>
        {showNotify && (
          <NotifyStudentCheckbox
            checked={notify}
            disabled={pending}
            helper={notifyCopy.notifyHelper}
            label={notifyCopy.notifyLabel}
            onCheckedChange={setNotify}
          />
        )}
      </form>
      <div className="shrink-0 space-y-2 border-t px-5 py-4 sm:px-8">
        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full px-6"
            disabled={pending}
            onClick={onClose}
          >
            {t.cancel}
          </Button>
          <Button
            type="submit"
            form={formId}
            className="h-11 rounded-full px-8"
            disabled={pending || (effective === "completed" && !plan.data)}
          >
            {pending ? t.saving : effective === "moved" ? t.saveMove : t.save}
          </Button>
        </div>
      </div>
    </>
  );
}
