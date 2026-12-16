import assert from "node:assert/strict";
import { test } from "node:test";
import {
  amountInput,
  certificateFormSchema,
  interviewFormSchema,
  invoiceFormSchema,
  resultFormSchema,
  sentFormSchema,
  toAmountMinor,
} from "./application-records";

const TODAY = "2027-02-10";
const FILE = "00000000-0000-4000-8000-000000000001";
const errors = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((r.error?.issues ?? []).map((i) => [String(i.path[0]), i.message]));

test("sent: number trimmed and optional; date required and not in the future; note ≤ 2000", () => {
  assert.deepEqual(sentFormSchema(TODAY).parse({ sentOn: "2027-01-10", applicationNumber: " HY-1 ", staffNote: "" }), {
    sentOn: "2027-01-10",
    applicationNumber: "HY-1",
  });
  assert.deepEqual(sentFormSchema(TODAY).parse({ sentOn: TODAY, applicationNumber: "  ", staffNote: " hi " }), {
    sentOn: TODAY,
    staffNote: "hi",
  });
  const bad = sentFormSchema(TODAY).safeParse({ sentOn: "2027-02-11", applicationNumber: "x".repeat(61), staffNote: "n".repeat(2001) });
  assert.deepEqual(errors(bad), { sentOn: "dateInFuture", applicationNumber: "tooLong", staffNote: "tooLong" });
  assert.deepEqual(errors(sentFormSchema(TODAY).safeParse({ sentOn: "", applicationNumber: "", staffNote: "" })), { sentOn: "required" });
  assert.deepEqual(errors(sentFormSchema(TODAY).safeParse({ sentOn: "10/01/2027", applicationNumber: "", staffNote: "" })), { sentOn: "invalid" });
});

test("interview: date rules", () => {
  assert.deepEqual(interviewFormSchema().parse({ interviewOn: "2027-01-20", staffNote: "" }), { interviewOn: "2027-01-20" });
  assert.deepEqual(interviewFormSchema().parse({ interviewOn: "2027-03-01", staffNote: "" }), { interviewOn: "2027-03-01" });
  assert.deepEqual(errors(interviewFormSchema().safeParse({ interviewOn: "2027-02-30", staffNote: "" })), { interviewOn: "invalid" });
});

test("amounts: KRW whole won ≤ 1e9, USD ≤ 2 decimals ≤ 10M; commas ignored", () => {
  assert.equal(toAmountMinor("4,500,000", "KRW"), 4_500_000);
  assert.equal(toAmountMinor("1000000000", "KRW"), 1_000_000_000);
  assert.equal(toAmountMinor("1000000001", "KRW"), null);
  assert.equal(toAmountMinor("12.5", "KRW"), null);
  assert.equal(toAmountMinor("0", "KRW"), null);
  assert.equal(toAmountMinor("12.5", "USD"), 1250);
  assert.equal(toAmountMinor("0.07", "USD"), 7);
  assert.equal(toAmountMinor("10000000", "USD"), 1_000_000_000);
  assert.equal(toAmountMinor("10000000.01", "USD"), null);
  assert.equal(toAmountMinor("1.234", "USD"), null);
  assert.equal(toAmountMinor("abc", "USD"), null);
  assert.equal(amountInput(1250, "USD"), "12.50");
  assert.equal(amountInput(4_500_000, "KRW"), "4500000");
});

const result = {
  outcome: "accepted" as const,
  decidedOn: "2027-02-05",
  amount: "4500000",
  currency: "KRW" as const,
  payBy: "2027-02-19",
  fileId: null,
  staffNote: "",
};

test("result accepted: invoice built; pay-by not before decided; amount checked", () => {
  assert.deepEqual(resultFormSchema(TODAY).parse({ ...result, fileId: FILE }), {
    outcome: "accepted",
    decidedOn: "2027-02-05",
    invoice: { amountMinor: 4_500_000, currency: "KRW", payBy: "2027-02-19", fileId: FILE },
  });
  assert.deepEqual(resultFormSchema(TODAY).parse(result).invoice, { amountMinor: 4_500_000, currency: "KRW", payBy: "2027-02-19" });
  const bad = resultFormSchema(TODAY).safeParse({ ...result, decidedOn: "2027-02-11", amount: "", payBy: "2027-02-01" });
  assert.deepEqual(errors(bad), { decidedOn: "dateInFuture", amount: "required", payBy: "payByBeforeDecided" });
  assert.deepEqual(errors(resultFormSchema(TODAY).safeParse({ ...result, amount: "-5" })), { amount: "amountInvalid" });
  assert.deepEqual(errors(resultFormSchema(TODAY).safeParse({ ...result, payBy: "" })), { payBy: "required" });
});

test("result rejected: invoice fields ignored, no invoice sent", () => {
  assert.deepEqual(resultFormSchema(TODAY).parse({ ...result, outcome: "rejected", amount: "junk", payBy: "" }), {
    outcome: "rejected",
    decidedOn: "2027-02-05",
  });
});

test("invoice change: pay-by not before the latest decided date; fileId null removes the file", () => {
  const form = { amount: "12.5", currency: "USD" as const, payBy: "2027-02-19", fileId: null, staffNote: "" };
  assert.deepEqual(invoiceFormSchema("2027-02-05").parse(form), { amountMinor: 1250, currency: "USD", payBy: "2027-02-19", fileId: null });
  assert.deepEqual(errors(invoiceFormSchema("2027-02-20").safeParse(form)), { payBy: "payByBeforeDecided" });
  assert.equal(invoiceFormSchema(null).safeParse(form).success, true);
});

test("certificate: file and date required", () => {
  assert.deepEqual(certificateFormSchema(TODAY).parse({ receivedOn: TODAY, fileId: FILE, staffNote: "" }), { receivedOn: TODAY, fileId: FILE });
  assert.deepEqual(errors(certificateFormSchema(TODAY).safeParse({ receivedOn: "", fileId: null, staffNote: "" })), {
    receivedOn: "required",
    fileId: "required",
  });
});
