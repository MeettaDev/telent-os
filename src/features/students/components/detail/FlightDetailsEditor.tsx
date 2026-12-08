"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  FLIGHT_FIELD_ORDER,
  flightDetailsOf,
  flightFieldErrors,
  flightFormOf,
  type FlightDetails,
  type FlightField,
  type FlightForm,
} from "@/features/students/lib/arrival-flight";
import { useLocale } from "@/providers/locale-provider";
import { FlightDetailsDialog } from "./FlightDetailsDialog";
import { useFlightRecord } from "./useFlightRecord";

/** Refusals after which the card reloads and the dialog reopens on the latest; any other closes it. */
const RELOAD = ["STALE", "REQUEST_REUSED"];
const CLOSE = ["STEP_NOT_OPEN", "NOT_FOUND", "UNAUTHORIZED", "STUDENT_DEACTIVATED"];

/**
 * Flight details (feature doc 12.1): add or change the itinerary at any time while Arrival is
 * unlocked, prefilled with the latest details and the latest staff note. `expectedLatestId`
 * guards against the student's save landing first.
 */
export function FlightDetailsEditor({
  studentId,
  stepId,
  latest,
  onClose,
  onStale,
  returnFocus,
}: {
  studentId: number;
  stepId: string;
  /** The latest saved itinerary, or null for a first save. Fixed when the dialog opens. */
  latest: { id: string; details: FlightDetails; staffNote: string | null } | null;
  onClose: () => void;
  /** Another save landed: the owner refetches and remounts the dialog with the latest. */
  onStale: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.studentWorkspace.arrival;
  const [initial] = useState(latest);
  const [form, setForm] = useState<FlightForm>(() => flightFormOf(initial?.details ?? null, initial?.staffNote ?? null));
  const [errors, setErrors] = useState<Partial<Record<FlightField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const { save, pending } = useFlightRecord();
  const fieldMessages: Record<string, string> = t.fieldErrors;
  const codeMessages: Record<string, string> = t.errors;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const found = flightFieldErrors(form);
    if (FLIGHT_FIELD_ORDER.some((name) => found[name])) {
      setErrors(Object.fromEntries(Object.entries(found).map(([key, code]) => [key, fieldMessages[code]])));
      return;
    }
    setErrors({});
    const result = await save({
      stepId,
      studentId,
      details: flightDetailsOf(form),
      staffNote: form.staffNote,
      expectedLatestId: initial?.id ?? null,
    });
    if (!result) return;
    if (result.ok) {
      toast.success(t.saved);
      onClose();
      return;
    }
    // 16.1: the closed-account copy is shared, not an arrival error.
    const message =
      result.code === "STUDENT_DEACTIVATED"
        ? dictionary.errors.studentDeactivated
        : (codeMessages[result.code] ?? t.errors.failed);
    if (RELOAD.includes(result.code)) {
      toast.error(message);
      onStale();
      return;
    }
    if (CLOSE.includes(result.code)) {
      toast.error(message);
      onClose();
      return;
    }
    setFormError(message);
  }

  return (
    <FlightDetailsDialog
      copy={{ ...t.dialog, save: t.save, saving: t.saving, cancel: t.cancel }}
      form={form}
      errors={errors}
      formError={formError}
      pending={pending}
      onChange={(key, value) => {
        setForm((current) => ({ ...current, [key]: value }));
        setErrors((current) => ({ ...current, [key]: undefined }));
        setFormError(null);
      }}
      onSubmit={(event) => void submit(event)}
      onClose={onClose}
      returnFocus={returnFocus}
    />
  );
}
