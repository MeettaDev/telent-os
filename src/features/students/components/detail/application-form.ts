import type { FieldErrors, Resolver } from "react-hook-form";
import {
  amountInput,
  certificateFormSchema,
  interviewFormSchema,
  invoiceFormSchema,
  resultFormSchema,
  sentFormSchema,
} from "@/features/students/lib/application-records";
import { yangonToday } from "@/shared/checklist/status";
import type { ApplicationRecord } from "./application-types";

// Form side of the 10.2 record sheets. The field rules are the backend's form schemas
// (lib/application-records.ts); this file only picks one per sheet and holds the sheet's values.

export type SheetKind = "sent" | "interview" | "result" | "invoice" | "certificate";

/** Every field any sheet can have; each sheet's schema reads its own and ignores the rest. */
export type FormValues = {
  sentOn: string;
  applicationNumber: string;
  interviewOn: string;
  outcome: "accepted" | "rejected" | "";
  decidedOn: string;
  receivedOn: string;
  amount: string;
  currency: "KRW" | "USD";
  payBy: string;
  fileId: string | null;
  staffNote: string;
};

/** `decidedOn`: the accepted result's date, the lower bound of Pay by on Change invoice. */
export function schemaFor(kind: SheetKind, decidedOn: string | null) {
  const today = yangonToday();
  switch (kind) {
    case "sent":
      return sentFormSchema(today);
    case "interview":
      return interviewFormSchema(today);
    case "result":
      return resultFormSchema(today);
    case "invoice":
      return invoiceFormSchema(decidedOn);
    case "certificate":
      return certificateFormSchema(today);
  }
}

/** react-hook-form resolver over the sheet's schema; errors are the schema's message keys. */
export function formResolver(kind: SheetKind, decidedOn: string | null): Resolver<FormValues> {
  return async (values) => {
    const parsed = schemaFor(kind, decidedOn).safeParse(values);
    if (parsed.success) return { values, errors: {} };
    const errors: FieldErrors<FormValues> = {};
    for (const issue of parsed.error.issues) {
      const name = String(issue.path[0]) as keyof FormValues;
      // A field the schema rejects without a key of ours (an unpicked choice) reads as required.
      errors[name] ??= { type: "validate", message: issue.code === "custom" ? issue.message : "required" };
    }
    return { values: {}, errors };
  };
}

/** The row whose file a sheet starts with: Change invoice and Change certificate their own, Change result the invoice's. */
export function existingFileOf(kind: SheetKind, latest: ApplicationRecord | null, invoice: ApplicationRecord | null) {
  const source = kind === "result" ? invoice : kind === "invoice" || kind === "certificate" ? latest : null;
  return source?.files[0] ?? null;
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** Empty for a new record; from the latest row of the kind for a change. `invoice` prefills Change result. */
export function defaultValues(
  latest: ApplicationRecord | null,
  invoice: ApplicationRecord | null,
  kind: SheetKind,
): FormValues {
  const d = latest?.details ?? {};
  const inv = (kind === "invoice" ? latest : invoice)?.details ?? {};
  const minor = Number(inv.amountMinor);
  const currency = inv.currency === "USD" ? "USD" : "KRW";
  return {
    sentOn: str(d.sentOn),
    applicationNumber: str(d.applicationNumber),
    interviewOn: str(d.interviewOn),
    outcome: latest?.outcome === "accepted" || latest?.outcome === "rejected" ? latest.outcome : "",
    decidedOn: str(d.decidedOn),
    receivedOn: str(d.receivedOn),
    amount: minor > 0 ? amountInput(minor, currency) : "",
    currency,
    payBy: str(inv.payBy),
    // A change keeps the current file until it is replaced or removed.
    fileId: existingFileOf(kind, latest, invoice)?.id ?? null,
    staffNote: "",
  };
}

export const saveSignature = (values: FormValues, acknowledge: boolean) => JSON.stringify([values, acknowledge]);

/** The server replays a repeated requestId and ignores the new input, so the id is kept only for the exact values that were lost. */
export const requestIdFor = (lost: { id: string; signature: string } | null, signature: string, fresh: () => string) =>
  lost && lost.signature === signature ? lost.id : fresh();

/** What a file field tells the sheet: `busy` while an upload runs, `blocked` after a failed one (Retry or Remove first). */
export type FileFieldValue = { fileId: string | null; busy: boolean; blocked: boolean };

/** A running upload locks the sheet; a failed one only disables Save, so Retry, Remove and Cancel stay usable. */
export const fileGate = (file: { busy: boolean; blocked: boolean }) => ({
  sheetBusy: file.busy,
  saveDisabled: file.busy || file.blocked,
});
