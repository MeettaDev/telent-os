import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRecord } from "@/shared/steps/record-kinds";
import { embassyDetailsSchema, embassyFormOf, issueMinDate, visaResultSchema } from "./visa-records";

const today = "2026-12-07";
const form = {
  applicationNumber: "  KV-2026-0042 ",
  date: "2026-12-20",
  time: "09:30",
  locationEn: " Embassy of Korea, Yangon ",
  locationMm: "",
};

const errorsOf = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));

test("embassy details build visa_appointment details with a +06:30 ISO time, trimmed", () => {
  const r = embassyDetailsSchema(today).parse(form);
  assert.deepEqual(r, {
    applicationNumber: "KV-2026-0042",
    embassyAt: "2026-12-20T09:30:00+06:30",
    location: { en: "Embassy of Korea, Yangon" },
  });
  // The output is exactly what the server's strict schema accepts.
  assert.equal(parseRecord("visa_appointment", { outcome: null, details: r }).success, true);
  const withMm = embassyDetailsSchema(today).parse({ ...form, locationMm: " ရန်ကုန် " });
  assert.deepEqual(withMm.location, { en: "Embassy of Korea, Yangon", mm: "ရန်ကုန်" });
});

test("embassy number: required, 40 characters ok, 41 refused", () => {
  const s = embassyDetailsSchema(today);
  assert.equal(s.safeParse({ ...form, applicationNumber: "x".repeat(40) }).success, true);
  assert.deepEqual(errorsOf(s.safeParse({ ...form, applicationNumber: "x".repeat(41) })), { applicationNumber: "tooLong" });
  assert.deepEqual(errorsOf(s.safeParse({ ...form, applicationNumber: "   " })), { applicationNumber: "required" });
});

test("embassy date: today ok, yesterday refused; time and English location required", () => {
  const s = embassyDetailsSchema(today);
  assert.equal(s.safeParse({ ...form, date: today }).success, true);
  assert.deepEqual(errorsOf(s.safeParse({ ...form, date: "2026-12-06" })), { date: "pastDate" });
  assert.deepEqual(errorsOf(s.safeParse({ ...form, date: "" })), { date: "required" });
  assert.deepEqual(errorsOf(s.safeParse({ ...form, time: "" })), { time: "required" });
  assert.deepEqual(errorsOf(s.safeParse({ ...form, time: "25:00" })), { time: "invalid" });
  assert.deepEqual(errorsOf(s.safeParse({ ...form, locationEn: " " })), { locationEn: "required" });
  assert.equal(s.safeParse({ ...form, locationEn: "x".repeat(120), locationMm: "y".repeat(120) }).success, true);
  assert.deepEqual(errorsOf(s.safeParse({ ...form, locationEn: "x".repeat(121) })), { locationEn: "tooLong" });
  assert.deepEqual(errorsOf(s.safeParse({ ...form, locationMm: "y".repeat(121) })), { locationMm: "tooLong" });
});

test("embassyFormOf prefills a correction in Yangon time, empty without a record", () => {
  assert.deepEqual(embassyFormOf(null), { applicationNumber: "", date: "", time: "", locationEn: "", locationMm: "" });
  assert.deepEqual(
    embassyFormOf({ applicationNumber: "A1", embassyAt: "2026-12-20T03:00:00Z", location: { en: "E", mm: "M" } }),
    { applicationNumber: "A1", date: "2026-12-20", time: "09:30", locationEn: "E", locationMm: "M" },
  );
});

const embassyAt = "2026-11-20T09:30:00+06:30";
const result = (over: object) => ({ outcome: "issued", issuedOn: "", paperCodes: [], message: "", staffNote: "", ...over });

test("issued: date required, not in the future, not before the embassy date", () => {
  const s = visaResultSchema({ today, embassyAt });
  const ok = s.parse(result({ issuedOn: "2026-11-20" }));
  assert.deepEqual(ok, { outcome: "issued", details: { issuedOn: "2026-11-20" }, staffNote: null });
  assert.equal(parseRecord("visa_result", { outcome: ok.outcome, details: ok.details }).success, true);
  assert.equal(s.safeParse(result({ issuedOn: today })).success, true);
  assert.deepEqual(errorsOf(s.safeParse(result({ issuedOn: "" }))), { issuedOn: "required" });
  assert.deepEqual(errorsOf(s.safeParse(result({ issuedOn: "2026-12-08" }))), { issuedOn: "futureDate" });
  assert.deepEqual(errorsOf(s.safeParse(result({ issuedOn: "2026-11-19" }))), { issuedOn: "beforeEmbassy" });
});

test("more documents: 1 to 11 distinct papers and a 1-2000 message", () => {
  const s = visaResultSchema({ today, embassyAt });
  const ok = s.parse(result({ outcome: "more_documents", paperCodes: ["bank", "form"], message: " Bring the original. " }));
  assert.deepEqual(ok, {
    outcome: "more_documents",
    details: { paperCodes: ["bank", "form"], message: "Bring the original." },
    staffNote: null,
  });
  assert.equal(parseRecord("visa_result", { outcome: ok.outcome, details: ok.details }).success, true);
  const eleven = Array.from({ length: 11 }, (_, i) => `p${i}`);
  assert.equal(s.safeParse(result({ outcome: "more_documents", paperCodes: eleven, message: "m" })).success, true);
  assert.deepEqual(errorsOf(s.safeParse(result({ outcome: "more_documents", paperCodes: [], message: "m" }))), { paperCodes: "pickPaper" });
  assert.deepEqual(
    errorsOf(s.safeParse(result({ outcome: "more_documents", paperCodes: [...eleven, "p11"], message: "m" }))),
    { paperCodes: "tooManyPapers" },
  );
  assert.deepEqual(
    errorsOf(s.safeParse(result({ outcome: "more_documents", paperCodes: ["bank", "bank"], message: "m" }))),
    { paperCodes: "duplicatePapers" },
  );
  const bad = s.safeParse(result({ outcome: "more_documents", paperCodes: ["BAD CODE"], message: "m" }));
  assert.equal(bad.success, false);
  assert.deepEqual(errorsOf(bad), { paperCodes: "invalid" });
  assert.deepEqual(errorsOf(s.safeParse(result({ outcome: "more_documents", paperCodes: ["bank"], message: "  " }))), { message: "required" });
  assert.deepEqual(
    errorsOf(s.safeParse(result({ outcome: "more_documents", paperCodes: ["bank"], message: "m".repeat(2001) }))),
    { message: "tooLong" },
  );
});

test("refused sends empty details; the staff note is optional, trimmed, at most 2000", () => {
  const s = visaResultSchema({ today, embassyAt });
  assert.deepEqual(s.parse(result({ outcome: "refused", issuedOn: "junk" })), { outcome: "refused", details: {}, staffNote: null });
  assert.equal(s.parse(result({ outcome: "refused", staffNote: "  call Friday " })).staffNote, "call Friday");
  assert.equal(s.safeParse(result({ outcome: "refused", staffNote: "n".repeat(2000) })).success, true);
  assert.deepEqual(errorsOf(s.safeParse(result({ outcome: "refused", staffNote: "n".repeat(2001) }))), { staffNote: "tooLong" });
});

test("without an embassy date, issued only checks the future", () => {
  assert.equal(visaResultSchema({ today, embassyAt: null }).safeParse(result({ issuedOn: "2026-01-01" })).success, true);
});

test("a correction may keep a date that has passed, but not move to another past date", () => {
  const s = embassyDetailsSchema(today, "2026-12-06");
  assert.equal(s.safeParse({ ...form, date: "2026-12-06" }).success, true);
  assert.deepEqual(errorsOf(s.safeParse({ ...form, date: "2026-12-05" })), { date: "pastDate" });
  assert.deepEqual(errorsOf(embassyDetailsSchema(today).safeParse({ ...form, date: "2026-12-06" })), { date: "pastDate" });
});

test("Issued may not be before the earlier of the Embassy date and the hand-in day", () => {
  const embassyAt = "2026-12-20T09:00:00+06:30";
  const handedInAt = "2026-12-15T03:00:00Z";
  assert.equal(issueMinDate(embassyAt, handedInAt), "2026-12-15");
  assert.equal(issueMinDate(embassyAt, null), "2026-12-20");
  assert.equal(issueMinDate(null, handedInAt), "2026-12-15");
  assert.equal(issueMinDate(null, null), null);
  const s = visaResultSchema({ today: "2026-12-30", embassyAt, handedInAt });
  const issued = (issuedOn: string) =>
    s.safeParse({ outcome: "issued", issuedOn, paperCodes: [], message: "", staffNote: "" });
  assert.equal(issued("2026-12-15").success, true);
  assert.equal(issued("2026-12-14").success, false);
});
