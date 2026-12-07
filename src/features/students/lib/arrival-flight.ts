import { arrivalItineraryDetailsSchema, type RecordInput } from "@/shared/steps/record-kinds";

// Flight details dialog rules (feature doc 12.1). Client-safe. Every field is optional; blank
// fields are left out of `details`, and {} clears them. Error values are keys for
// studentWorkspace.arrival.fieldErrors.

export type FlightDetails = RecordInput<"arrival_itinerary">["details"];
export type FlightForm = {
  departOn: string;
  departTime: string;
  landOn: string;
  landTime: string;
  orientationOn: string;
  staffNote: string;
};
export type FlightField = keyof FlightForm;
export const FLIGHT_FIELD_ORDER = ["departOn", "departTime", "landOn", "landTime", "orientationOn", "staffNote"] as const;
export const STAFF_NOTE_MAX = 2000;

export function flightFormOf(details: FlightDetails | null, staffNote: string | null): FlightForm {
  return {
    departOn: details?.departOn ?? "",
    departTime: details?.departTime ?? "",
    landOn: details?.landOn ?? "",
    landTime: details?.landTime ?? "",
    orientationOn: details?.orientationOn ?? "",
    staffNote: staffNote ?? "",
  };
}

export function flightDetailsOf(form: FlightForm): FlightDetails {
  const { staffNote: _note, ...fields } = form;
  void _note;
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value));
}

/** One error key per field; empty when the form can be saved. */
export function flightFieldErrors(form: FlightForm): Partial<Record<FlightField, "timeNeedsDate" | "beforeLeaving" | "tooLong" | "invalid">> {
  const errors: ReturnType<typeof flightFieldErrors> = {};
  if (form.departTime && !form.departOn) errors.departTime = "timeNeedsDate";
  if (form.landTime && !form.landOn) errors.landTime = "timeNeedsDate";
  if (form.departOn && form.landOn && form.landOn < form.departOn) errors.landOn = "beforeLeaving";
  if (form.staffNote.trim().length > STAFF_NOTE_MAX) errors.staffNote = "tooLong";
  if (!Object.keys(errors).length && !arrivalItineraryDetailsSchema.safeParse(flightDetailsOf(form)).success)
    errors.departOn = "invalid";
  return errors;
}
