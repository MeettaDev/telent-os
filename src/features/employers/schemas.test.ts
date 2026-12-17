import assert from "node:assert/strict";
import test from "node:test";
import { yangonToday } from "@/shared/checklist/status";
import en from "@/common/i18n/dictionaries/en.json";
import {
  EMPLOYER_REGIONS,
  employerInputSchema,
  employerListQuerySchema,
  employerVersionInputSchema,
  employerUpdateInputSchema,
  normalizeCompanyName,
} from "./schemas";

const valid = {
  companyName: "  Hanil   Machinery  Co. ",
  field: " Machinery ",
  region: "Gyeongnam",
  jobs: [" Welder ", "welder", "CNC operator", "  "],
  departmentIds: ["upd-1", "upd-1", "upd-2"],
  routes: ["e7m", "care_ba", "e7m"],
  partnerStatus: "agreement",
  checkedBy: 5,
  checkedOn: "2026-12-01",
  showOnWebsite: false,
  websiteLine: "",
};

/** The first issue message per path, as the form reads it. */
function messages(input: unknown) {
  const parsed = employerInputSchema.safeParse(input);
  assert.equal(parsed.success, false);
  const out: Record<string, string> = {};
  for (const issue of parsed.error!.issues)
    out[issue.path.join(".")] ??= issue.message;
  return out;
}

test("the region list matches the SQL CHECK (17 provinces and metro cities)", () => {
  assert.deepEqual(
    [...EMPLOYER_REGIONS],
    [
      "Seoul",
      "Busan",
      "Daegu",
      "Incheon",
      "Gwangju",
      "Daejeon",
      "Ulsan",
      "Sejong",
      "Gyeonggi",
      "Gangwon",
      "Chungbuk",
      "Chungnam",
      "Jeonbuk",
      "Jeonnam",
      "Gyeongbuk",
      "Gyeongnam",
      "Jeju",
    ],
  );
});

test("names are trimmed with inner spaces collapsed; jobs, routes and departments are de-duplicated", () => {
  assert.equal(normalizeCompanyName("  a \t b\n c "), "a b c");
  const out = employerInputSchema.parse(valid);
  assert.equal(out.companyName, "Hanil Machinery Co.");
  assert.equal(out.field, "Machinery");
  assert.deepEqual(out.jobs, ["Welder", "CNC operator"]);
  assert.deepEqual(out.departmentIds, ["upd-1", "upd-2"]);
  assert.deepEqual(out.routes, ["e7m", "care_ba"]);
});

test("required fields fail with the required key", () => {
  const m = messages({
    ...valid,
    companyName: "   ",
    field: "",
    region: "",
    partnerStatus: "",
    checkedOn: "",
  });
  assert.equal(m.companyName, "required");
  assert.equal(m.field, "required");
  assert.equal(m.region, "required");
  assert.equal(m.partnerStatus, "required");
  assert.equal(m.checkedOn, "required");
});

test("no route, an unknown route, 11 jobs and 21 departments are refused", () => {
  assert.equal(messages({ ...valid, routes: [] }).routes, "noRoute");
  assert.equal(
    messages({ ...valid, routes: ["d4"] })["routes.0"],
    "invalidRoute",
  );
  assert.equal(messages({ ...valid, region: "Tokyo" }).region, "invalidRegion");
  const jobs = Array.from({ length: 11 }, (_, i) => `Job ${i}`);
  assert.equal(messages({ ...valid, jobs }).jobs, "tooManyJobs");
  // Duplicates do not count toward the cap.
  assert.ok(
    employerInputSchema.safeParse({
      ...valid,
      jobs: [...jobs.slice(0, 10), "job 0"],
    }).success,
  );
  const departmentIds = Array.from({ length: 21 }, (_, i) => `upd-${i}`);
  assert.equal(
    messages({ ...valid, departmentIds }).departmentIds,
    "tooManyDepartments",
  );
});

test("every message is an employers.errors key; lengths: name 160, field 80, each job 80", () => {
  assert.equal(
    messages({ ...valid, companyName: "x".repeat(161) }).companyName,
    "tooLong",
  );
  assert.ok(
    employerInputSchema.safeParse({ ...valid, companyName: "x".repeat(160) })
      .success,
  );
  assert.equal(messages({ ...valid, field: "x".repeat(81) }).field, "tooLong");
  assert.equal(
    messages({ ...valid, jobs: ["x".repeat(81)] }).jobs,
    "jobTooLong",
  );
});

test("checked date: Yangon today is fine, tomorrow is futureDate, before 2000 or not a date is refused", () => {
  const today = yangonToday();
  assert.ok(
    employerInputSchema.safeParse({ ...valid, checkedOn: today }).success,
  );
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  assert.equal(
    messages({ ...valid, checkedOn: tomorrow.toISOString().slice(0, 10) })
      .checkedOn,
    "futureDate",
  );
  assert.equal(
    messages({ ...valid, checkedOn: "1999-12-31" }).checkedOn,
    "dateTooOld",
  );
  assert.equal(
    messages({ ...valid, checkedOn: "2026-02-30" }).checkedOn,
    "INVALID",
  );
  assert.equal(
    messages({ ...valid, checkedOn: "08/12/2026" }).checkedOn,
    "INVALID",
  );
});

test("checkedBy is a positive integer; partner status one of two", () => {
  assert.equal(messages({ ...valid, checkedBy: 0 }).checkedBy, "required");
  assert.equal(messages({ ...valid, checkedBy: "5" }).checkedBy, "required");
  assert.equal(
    messages({ ...valid, partnerStatus: "gold" }).partnerStatus,
    "INVALID",
  );
});

test("update adds a bigint id and a version; retire and restore take id and version", () => {
  const out = employerUpdateInputSchema.parse({
    ...valid,
    id: "12",
    version: 3,
  });
  assert.equal(out.id, "12");
  assert.equal(out.version, 3);
  for (const bad of [
    { id: "0", version: 1 },
    { id: "1x", version: 1 },
    { id: "99999999999999999999", version: 1 },
    { id: "1", version: 0 },
  ])
    assert.equal(
      employerVersionInputSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad),
    );
  assert.ok(
    employerVersionInputSchema.safeParse({
      id: "9223372036854775807",
      version: 1,
    }).success,
  );
});

test("list query: bad values fall back, unknown route is all, long search dropped", () => {
  const parse = (q: string) =>
    employerListQuerySchema.parse(Object.fromEntries(new URLSearchParams(q)));
  assert.deepEqual(parse(""), {
    page: 1,
    pageSize: 5,
    q: "",
    route: "all",
    retired: false,
  });
  assert.deepEqual(parse("page=0&pageSize=7&route=d4&retired=yes"), {
    page: 1,
    pageSize: 5,
    q: "",
    route: "all",
    retired: false,
  });
  assert.deepEqual(parse("page=3&pageSize=25&q=weld&route=care&retired=1"), {
    page: 3,
    pageSize: 25,
    q: "weld",
    route: "care",
    retired: true,
  });
  assert.equal(parse(`q=${"x".repeat(101)}`).q, "");
});

test("the form's keys exist in the dictionary (en)", () => {
  const keys = Object.keys(en.employers.errors);
  for (const key of [
    "required",
    "tooLong",
    "noRoute",
    "futureDate",
    "dateTooOld",
    "tooManyJobs",
    "jobTooLong",
    "tooManyDepartments",
    "invalidRegion",
    "invalidRoute",
    "inactiveChecker",
    "INVALID",
  ])
    assert.ok(keys.includes(key), key);
});

// ---- 37.1 Show on website ----

test("website line: trimmed, NFC, blank is null", () => {
  const off = employerInputSchema.parse(valid);
  assert.equal(off.showOnWebsite, false);
  assert.equal(off.websiteLine, null);
  for (const blank of ["", "   ", null])
    assert.equal(
      employerInputSchema.parse({ ...valid, websiteLine: blank }).websiteLine,
      null,
    );
  const decomposed = "  Café partner  ";
  const out = employerInputSchema.parse({
    ...valid,
    showOnWebsite: true,
    websiteLine: decomposed,
  });
  assert.equal(out.showOnWebsite, true);
  assert.equal(out.websiteLine, "Café partner");
});

test("website line: at most 160 characters counted as code points", () => {
  const emoji = "\u{1F600}"; // 2 UTF-16 units, 1 Postgres character
  assert.equal(
    employerInputSchema.safeParse({ ...valid, websiteLine: emoji.repeat(160) })
      .success,
    true,
  );
  assert.deepEqual(messages({ ...valid, websiteLine: "x".repeat(161) }), {
    websiteLine: "websiteLineTooLong",
  });
});

test("website line: ZWNJ and ZWJ allowed (Burmese); hidden, control and direction characters refused", () => {
  const burmese = "မြန်‌မာ‍";
  assert.equal(
    employerInputSchema.parse({ ...valid, websiteLine: burmese }).websiteLine,
    burmese,
  );
  for (const bad of [
    "​",
    "‎",
    "‏",
    " ",
    "‪",
    "‮",
    "⁦",
    "⁩",
    "﻿",
    "\u0000",
    "\u0007",
    "\n",
    "\t",
    "\u007f",
  ])
    assert.deepEqual(
      messages({ ...valid, websiteLine: `a${bad}b` }),
      { websiteLine: "websiteCharacters" },
      JSON.stringify(bad),
    );
});

test("ticked with no line is a field error on websiteLine, also next to other errors", () => {
  for (const websiteLine of [null, "", "  "])
    assert.deepEqual(messages({ ...valid, showOnWebsite: true, websiteLine }), {
      websiteLine: "websiteLineRequired",
    });
  assert.deepEqual(
    messages({
      ...valid,
      companyName: " ",
      showOnWebsite: true,
      websiteLine: "",
    }),
    { companyName: "required", websiteLine: "websiteLineRequired" },
  );
  // The update schema carries the same rule.
  const parsed = employerUpdateInputSchema.safeParse({
    ...valid,
    id: "4",
    version: 2,
    showOnWebsite: true,
  });
  assert.equal(parsed.success, false);
  assert.equal(parsed.error!.issues[0].path[0], "websiteLine");
  assert.equal(
    employerInputSchema.safeParse({ ...valid, showOnWebsite: "yes" }).success,
    false,
  );
});

test("company name and field refuse the same hidden characters (they become public)", () => {
  assert.deepEqual(
    messages({ ...valid, companyName: "Han‮il", field: "Mach​ine" }),
    { companyName: "websiteCharacters", field: "websiteCharacters" },
  );
  assert.equal(
    employerInputSchema.safeParse({ ...valid, companyName: "A‌B" }).success,
    true,
  );
});

test("every new website error key has English text", () => {
  for (const key of [
    "websiteLineRequired",
    "websiteLineTooLong",
    "websiteCharacters",
  ])
    assert.equal(
      typeof (en.employers.errors as Record<string, string>)[key],
      "string",
      key,
    );
});

test("both website fields are required on create and update (an old client never unticks)", () => {
  const noTick: Record<string, unknown> = { ...valid };
  delete noTick.showOnWebsite;
  const noLine: Record<string, unknown> = { ...valid };
  delete noLine.websiteLine;
  assert.deepEqual(messages(noTick), { showOnWebsite: "INVALID" });
  assert.deepEqual(messages(noLine), { websiteLine: "INVALID" });
  for (const input of [noTick, noLine])
    assert.equal(
      employerUpdateInputSchema.safeParse({ ...input, id: "4", version: 2 })
        .success,
      false,
    );
});

test("a line needs at least one visible character", () => {
  for (const ok of [
    "\u1019\u103c\u1014\u103a\u200c\u1019\u102c", // Burmese with ZWNJ
    "\ud55c\uad6d \uae30\uc5c5", // Korean
    "x",
    "1",
    "!",
  ])
    assert.equal(
      employerInputSchema.safeParse({ ...valid, websiteLine: ok }).success,
      true,
      JSON.stringify(ok),
    );
  for (const bad of [
    "\u200c",
    "\u200c\u200d",
    "\u2060",
    "\u00ad",
    "\u200c \u200d",
    "\u00a0\u200c",
  ])
    assert.deepEqual(
      messages({ ...valid, showOnWebsite: true, websiteLine: bad }),
      { websiteLine: "websiteCharacters" },
      JSON.stringify(bad),
    );
  // Unticked too: a stored draft line follows the same rule.
  assert.deepEqual(messages({ ...valid, websiteLine: "\u200c" }), {
    websiteLine: "websiteCharacters",
  });
});
