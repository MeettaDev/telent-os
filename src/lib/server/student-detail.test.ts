import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { studentDetailSchema } from "@/features/students/types/detail";
import { testEnv } from "./auth-test-utils";
import { Prisma } from "./generated/prisma/client";
import type { DetailStore, NextActionRow } from "./student-detail";

let mod: typeof import("./student-detail");
let active: typeof import("./student-active");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-detail");
  active = await import("./student-active");
});

let calls: unknown[][];
let staff: { userId: number } | null;
let found: unknown;
let updated: boolean | Error;
let current: { revision: number; ownerId: number | null } | null;
let logged: string[];

const journeyRow = (overrides: Record<string, unknown> = {}) => ({
  journeyId: "j-1",
  stage: "consultation",
  stageHost: "consultation",
  stages: null,
  taskStages: null,
  customAction: "Call about TOPIK",
  nextCheck: "2026-12-03",
  turn: "meetta",
  contactChannel: "viber",
  revision: 4,
  ownerId: 7,
  ownerName: "Hnin",
  intakePhone: "09 123 456",
  contactPerson: "guardian",
  cameInBy: "office",
  heardFrom: null,
  ...overrides,
});

// json_agg rows as Postgres returns them, newest first.
const contactsRow = () => [
  { id: "c-2", channel: "viber", note: "Asked about fees", recordedAt: "2026-11-25T10:00:00+06:30", recordedByName: "Hnin" },
  { id: "c-1", channel: "office", note: null, recordedAt: "2026-11-20T08:15:00+00:00", recordedByName: "Ko Ko" },
];

// 02.7 outcome rows (json_agg, newest first): a later change of outcome, the first outcome, a move.
const outcome = (overrides: Record<string, unknown> = {}) => ({
  id: "o-3",
  bookingId: "b-done",
  result: "completed",
  outcome: "needs_help_choosing",
  routeId: null,
  notes: null,
  previousStartsAt: null,
  newStartsAt: null,
  recordedAt: "2026-11-28T12:00:00+06:30",
  recordedByName: "Ko Ko",
  ...overrides,
});
const outcomesRow = () => [
  outcome(),
  outcome({ id: "o-2", outcome: "ready_for_plan", routeId: "d2", notes: "Wants D-2", recordedAt: "2026-11-28T11:00:00+06:30", recordedByName: "Hnin" }),
  outcome({
    id: "o-1",
    result: "moved",
    outcome: null,
    previousStartsAt: "2026-11-27T10:00:00+06:30",
    newStartsAt: "2026-11-28T10:00:00+06:30",
    recordedAt: "2026-11-26T09:00:00+06:30",
    recordedByName: "Hnin",
  }),
];
const activityNulls = {
  byName: null,
  startsAt: null,
  result: null,
  outcome: null,
  routeId: null,
  previousStartsAt: null,
  newStartsAt: null,
  version: null,
  method: null,
  fromName: null,
  toName: null,
  reason: null,
  taskKey: null,
};
const activityRow = () => [
  { ...activityNulls, kind: "owner_changed", at: "2026-11-30T10:00:00+06:30", byName: "Ko Min", toName: "Ma Su", reason: "change_owner" },
  { ...activityNulls, kind: "plan_sent", at: "2026-11-29T09:00:00+06:30", byName: "Hnin", version: 2 },
  { ...activityNulls, kind: "outcome", at: "2026-11-28T11:00:00+06:30", byName: "Hnin", result: "completed", outcome: "ready_for_plan", routeId: "d2" },
  { ...activityNulls, kind: "booked", at: "2026-11-24T08:00:00+06:30", startsAt: "2026-11-27T10:00:00+06:30" },
  { ...activityNulls, kind: "added", at: "2026-11-20T08:15:00+00:00", byName: "Hnin" },
];

// 02.5 columns as Postgres returns them: json_build_object timestamps carry an offset.
const layoutRow = () => ({
  openBooking: {
    id: "b-open",
    startsAt: "2026-12-09T11:00:00+06:30",
    date: "2026-12-09",
    time: "11:00",
    mode: "online",
    status: "scheduled",
  },
  lastCompleted: {
    bookingId: "b-done",
    startsAt: "2026-11-28T10:00:00+06:30",
    date: "2026-11-28",
    time: "10:00",
    mode: "office",
    completedAt: "2026-11-28T05:10:00+00:00",
    completedByName: "Hnin",
  },
  lastClosed: { status: "no_show", date: "2026-11-25" },
  outcomes: outcomesRow(),
  activity: activityRow(),
  plan: {
    version: 2,
    status: "sent",
    university: "Busan U",
    program: "Korean language",
    schedule: "March 2027",
    topik: "TOPIK 2",
    confirmedAt: null,
    confirmationMethod: null,
  },
  changePending: false,
  addedByName: "Hnin",
});

const layoutNulls = {
  openBooking: null,
  lastCompleted: null,
  lastClosed: null,
  plan: null,
  changePending: false,
  addedByName: null,
  outcomes: [],
  activity: [],
};

const detailRow = (overrides: Record<string, unknown> = {}) => ({
  id: 21,
  name: "Aye Aye",
  email: "aye@gmail.com",
  image: "https://evil.example.com/x.png",
  staffCreated: true,
  claimedAt: null,
  createdAt: new Date("2026-11-20T08:15:00Z"),
  ...journeyRow(),
  submittedAt: new Date("2026-11-21T03:00:00Z"),
  goal: "degree",
  timing: "asap",
  education: "hs_grad",
  fields: ["it", "business"],
  korean: "topik2",
  english: "",
  passport: "pe",
  birthYear: 2004,
  // The panel's phone is her latest non-empty one; her latest snapshot's own phone is empty.
  phone: "09 555",
  snapshotPhone: "",
  contactBy: "viber",
  saved: [
    { universityId: "12", universityName: "Busan U", routeId: "d4", valid: true },
    { universityId: "13", universityName: "Old U", routeId: null, valid: false },
    { universityId: "14", universityName: "Retired U", routeId: "d2", valid: false },
  ],
  // 36.6 columns.
  city: "Yangon",
  submissionId: "-4412345678901234",
  writtenByStaff: false,
  countryCode: "mm",
  graduationYear: 2023,
  grade: "hs_450_499",
  savedOptions: [{ universityId: "12", universityName: "Busan U", routeIds: ["d2", "d4"] }],
  internalNote: "never shown",
  deactivatedAt: null,
  deactivatedById: null,
  deactivatedByName: null,
  onboardingDone: true,
  consultationDone: true,
  ...layoutRow(),
  contacts: contactsRow(),
  firstChannel: "office",
  ...overrides,
});

const store: DetailStore = {
  async find(id) {
    calls.push(["find", id]);
    return found;
  },
  async setNextAction(row, staffId) {
    calls.push(["setNextAction", row, staffId]);
    if (updated instanceof Error) throw updated;
    return updated;
  },
  async changeOwner() {
    throw new Error("unused");
  },
  async journeyOwner(journeyId, studentId) {
    calls.push(["journeyOwner", journeyId, studentId]);
    return current;
  },
};

beforeEach(() => {
  calls = [];
  staff = { userId: 3 };
  found = detailRow();
  updated = true;
  current = { revision: 4, ownerId: 7 };
  logged = [];
});

const get = (id: string) => mod.studentDetailResponse(id, { getStaff: async () => staff, store });

test("GET detail: no staff session is 401 before anything is read", async () => {
  staff = null;
  const response = await get("21");
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.deepEqual(calls, []);
});

test("GET detail: a non-numeric or out-of-range id is 404 without a read", async () => {
  for (const id of ["MM-2026-0150", "0", "-1", "1.5", "21abc", " 21", "2147483648", "99999999999999999999"]) {
    const response = await get(id);
    assert.equal(response.status, 404, id);
    assert.deepEqual(await response.json(), { error: "not_found" });
  }
  assert.deepEqual(calls, []);
});

test("GET detail: an unknown id or non-student (store returns null) is 404", async () => {
  found = null;
  const response = await get("3");
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, [["find", 3]]);
});

test("GET detail: maps profile, journey, onboarding and saved universities only", async () => {
  const response = await get("21");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const json: unknown = await response.json();
  assert.deepEqual(json, {
    id: 21,
    name: "Aye Aye",
    email: "aye@gmail.com",
    image: null,
    signUp: { state: "notSignedUp", at: null },
    profile: { name: "Aye Aye", city: "Yangon" },
    signedUp: false,
    savedUniversityOptions: [{ universityId: "12", universityName: "Busan U", routeIds: ["d2", "d4"] }],
    onboardingDone: true,
    consultationDone: true,
    openBooking: {
      id: "b-open",
      startsAt: "2026-12-09T04:30:00.000Z",
      date: "2026-12-09",
      time: "11:00",
      mode: "online",
      status: "scheduled",
    },
    openPractice: null,
    practice: null,
    lastCompleted: {
      bookingId: "b-done",
      startsAt: "2026-11-28T03:30:00.000Z",
      date: "2026-11-28",
      time: "10:00",
      mode: "office",
      completedAt: "2026-11-28T05:10:00.000Z",
      completedByName: "Hnin",
    },
    lastClosed: { status: "no_show", date: "2026-11-25" },
    latestOutcome: {
      id: "o-3",
      bookingId: "b-done",
      result: "completed",
      outcome: "needs_help_choosing",
      routeId: null,
      notes: null,
      previousStartsAt: null,
      newStartsAt: null,
      recordedAt: "2026-11-28T05:30:00.000Z",
      recordedByName: "Ko Ko",
    },
    outcomes: [
      {
        id: "o-3",
        bookingId: "b-done",
        result: "completed",
        outcome: "needs_help_choosing",
        routeId: null,
        notes: null,
        previousStartsAt: null,
        newStartsAt: null,
        recordedAt: "2026-11-28T05:30:00.000Z",
        recordedByName: "Ko Ko",
      },
      {
        id: "o-2",
        bookingId: "b-done",
        result: "completed",
        outcome: "ready_for_plan",
        routeId: "d2",
        notes: "Wants D-2",
        previousStartsAt: null,
        newStartsAt: null,
        recordedAt: "2026-11-28T04:30:00.000Z",
        recordedByName: "Hnin",
      },
      {
        id: "o-1",
        bookingId: "b-done",
        result: "moved",
        outcome: null,
        routeId: null,
        notes: null,
        previousStartsAt: "2026-11-27T03:30:00.000Z",
        newStartsAt: "2026-11-28T03:30:00.000Z",
        recordedAt: "2026-11-26T02:30:00.000Z",
        recordedByName: "Hnin",
      },
    ],
    activity: [
      { ...activityNulls, kind: "owner_changed", at: "2026-11-30T03:30:00.000Z", byName: "Ko Min", toName: "Ma Su", reason: "change_owner" },
      { ...activityNulls, kind: "plan_sent", at: "2026-11-29T02:30:00.000Z", byName: "Hnin", version: 2 },
      {
        ...activityNulls,
        kind: "outcome",
        at: "2026-11-28T04:30:00.000Z",
        byName: "Hnin",
        result: "completed",
        outcome: "ready_for_plan",
        routeId: "d2",
      },
      { ...activityNulls, kind: "booked", at: "2026-11-24T01:30:00.000Z", startsAt: "2026-11-27T03:30:00.000Z" },
      { ...activityNulls, kind: "added", at: "2026-11-20T08:15:00.000Z", byName: "Hnin" },
    ],
    plan: {
      version: 2,
      status: "sent",
      university: "Busan U",
      program: "Korean language",
      start: "March 2027",
      topik: "TOPIK 2",
      confirmedAt: null,
      confirmationMethod: null,
    },
    changePending: false,
    addedBy: { name: "Hnin", at: "2026-11-20T08:15:00.000Z" },
    journey: {
      id: "j-1",
      stage: "consultation",
      stages: ["consultation", "documents", "application", "visa", "arrival", "study"].map((key) => ({ key, title: null, icon: null })),
      customAction: "Call about TOPIK",
      nextCheck: "2026-12-03",
      turn: "meetta",
      owner: { id: 7, name: "Hnin" },
      contactChannel: "viber",
      revision: 4,
      phone: "09 123 456",
      contactPerson: "guardian",
      cameInBy: "office",
      heardFrom: null,
    },
    firstChannel: "office",
    deactivation: null,
    contacts: [
      {
        id: "c-2",
        channel: "viber",
        note: "Asked about fees",
        recordedAt: "2026-11-25T03:30:00.000Z",
        recordedByName: "Hnin",
      },
      {
        id: "c-1",
        channel: "office",
        note: null,
        recordedAt: "2026-11-20T08:15:00.000Z",
        recordedByName: "Ko Ko",
      },
    ],
    onboarding: {
      submittedAt: "2026-11-21T03:00:00.000Z",
      goal: "degree",
      timing: "asap",
      education: "hs_grad",
      fields: ["it", "business"],
      korean: "topik2",
      english: null,
      passport: "pe",
      birthYear: 2004,
      phone: "09 555",
      contactBy: "viber",
      latest: {
        id: "-4412345678901234",
        writtenByStaff: false,
        countryCode: "mm",
        highSchoolGraduationYear: 2023,
        answers: { edu: "hs_grad", goal: "degree", field: ["it", "business"], birth: "2004", grade: "hs_450_499", topik: "topik2", eng: "", when: "asap" },
        // Her snapshot's phone (empty), never the intake phone "09 123 456".
        contact: { phone: "", contactBy: "viber", passport: "pe" },
        savedUniversities: [
          { universityId: "12", universityName: "Busan U", routeId: "d4", valid: true },
          { universityId: "14", universityName: "Retired U", routeId: "d2", valid: false },
        ],
      },
    },
    savedUniversities: [
      { universityId: "12", universityName: "Busan U", routeId: "d4" },
      { universityId: "13", universityName: "Old U", routeId: null },
      { universityId: "14", universityName: "Retired U", routeId: "d2" },
    ],
  });
  studentDetailSchema.parse(json);
});

test("GET detail: no journey and no submission are null; google image kept", async () => {
  found = detailRow({
    ...Object.fromEntries(Object.keys(journeyRow()).map((key) => [key, null])),
    ...layoutNulls,
    submittedAt: null,
    goal: null,
    timing: null,
    education: null,
    fields: null,
    korean: null,
    english: null,
    passport: null,
    birthYear: null,
    phone: null,
    contactBy: null,
    saved: [],
    city: null,
    submissionId: null,
    writtenByStaff: null,
    countryCode: null,
    graduationYear: null,
    grade: null,
    staffCreated: false,
    image: "https://lh3.googleusercontent.com/a/x",
    contacts: [],
    firstChannel: "app_signup",
  });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.journey, null);
  assert.equal(body.onboarding, null);
  assert.deepEqual(body.savedUniversities, []);
  assert.equal(body.image, "https://lh3.googleusercontent.com/a/x");
  assert.deepEqual(body.signUp, { state: "signedUp", at: "2026-11-20T08:15:00.000Z" });
  assert.equal(body.openBooking, null);
  assert.equal(body.lastCompleted, null);
  assert.equal(body.lastClosed, null);
  assert.equal(body.plan, null);
  assert.equal(body.changePending, false);
  assert.equal(body.addedBy, null);
  assert.deepEqual(body.contacts, []);
  assert.equal(body.firstChannel, "app_signup");
});

test("GET detail 02.6: an older staff-added student without history has no first channel", async () => {
  found = detailRow({ contacts: [], firstChannel: null });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.deepEqual(body.contacts, []);
  assert.equal(body.firstChannel, null);
});

test("GET detail 02.5: a confirmed plan maps its date and method; a change request shows", async () => {
  found = detailRow({
    plan: {
      ...layoutRow().plan,
      status: "confirmed",
      confirmedAt: "2026-12-01T10:00:00+06:30",
      confirmationMethod: "admin_confirmation",
    },
    changePending: true,
    lastCompleted: { ...layoutRow().lastCompleted, completedByName: null },
    lastClosed: { status: "cancelled", date: "2026-11-26" },
    openBooking: { ...layoutRow().openBooking, status: "delayed", mode: "office" },
  });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.plan?.status, "confirmed");
  assert.equal(body.plan?.confirmedAt, "2026-12-01T03:30:00.000Z");
  assert.equal(body.plan?.confirmationMethod, "admin_confirmation");
  assert.equal(body.changePending, true);
  assert.equal(body.lastCompleted?.completedByName, null);
  assert.deepEqual(body.lastClosed, { status: "cancelled", date: "2026-11-26" });
  assert.equal(body.openBooking?.status, "delayed");
  assert.equal(body.openBooking?.mode, "office");
});

// 36.5: the open interview practice and the school-interview step facts feed the booking card's pills.
test("GET detail 36.5: openPractice (Yangon wall time, ISO start) and practice (step status, done)", async () => {
  found = detailRow({
    openBooking: null,
    openPractice: { id: "p-open", startsAt: "2026-12-19T11:00:00+06:30", date: "2026-12-19", time: "11:00", mode: "office", status: "scheduled" },
    practice: { stepStatus: "current", done: false },
  });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.deepEqual(body.openPractice, {
    id: "p-open", startsAt: "2026-12-19T04:30:00.000Z", date: "2026-12-19", time: "11:00", mode: "office", status: "scheduled",
  });
  assert.deepEqual(body.practice, { stepStatus: "current", done: false });
  found = detailRow({ practice: { stepStatus: "locked", done: true } });
  const locked = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(locked.openPractice, null);
  assert.deepEqual(locked.practice, { stepStatus: "locked", done: true });
});

test("GET detail 02.5: a draft plan is not shown (it was never sent)", async () => {
  found = detailRow({ plan: { ...layoutRow().plan, status: "draft" } });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.plan, null);
});

test("GET detail 02.5: an app sign-up or a missing creator name has no addedBy", async () => {
  found = detailRow({ staffCreated: false, addedByName: null });
  assert.equal(studentDetailSchema.parse(await (await get("21")).json()).addedBy, null);
  found = detailRow({ staffCreated: true, addedByName: null });
  assert.equal(studentDetailSchema.parse(await (await get("21")).json()).addedBy, null);
});

test("GET detail 02.5: an unknown booking or plan value fails loudly instead of guessing", async () => {
  for (const bad of [
    { openBooking: { ...layoutRow().openBooking, status: "completed" } },
    { lastClosed: { status: "scheduled", date: "2026-11-26" } },
    { plan: { ...layoutRow().plan, confirmationMethod: "phone" } },
  ]) {
    found = detailRow(bad);
    await assert.rejects(get("21"), Error, JSON.stringify(bad));
  }
});

// setNextAction

const actions = () =>
  mod.createDetailActions({ getStaff: async () => staff, store, log: (line) => void logged.push(line) });

const input = (overrides: Record<string, unknown> = {}) => ({
  studentId: 21,
  journeyId: "j-1",
  customAction: "  Call about TOPIK ",
  nextCheck: yangonToday(),
  turn: "meetta",
  ownerId: 7,
  expectedRevision: 4,
  ...overrides,
});

test("setNextAction: no staff session is FORBIDDEN before anything is read", async () => {
  staff = null;
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("setNextAction: a deactivated student (checked under the write's locks) is STUDENT_DEACTIVATED, nothing else read", async () => {
  updated = new active.StudentDeactivatedError();
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "STUDENT_DEACTIVATED" });
  assert.deepEqual(calls.map(([name]) => name), ["setNextAction"]);
  assert.deepEqual(logged, []);
});

test("setNextAction: invalid input is INVALID without a write", async () => {
  const yesterday = new Date(Date.now() - 86_400_000 * 2).toISOString().slice(0, 10);
  for (const bad of [
    input({ customAction: "x".repeat(201) }),
    input({ nextCheck: yesterday }),
    input({ nextCheck: "2026-13-01" }),
    input({ turn: "admin" }),
    input({ turn: "meetta", ownerId: null }),
    input({ turn: "meetta", ownerId: undefined }),
    input({ studentId: "21" }),
    input({ studentId: 0 }),
    input({ journeyId: "" }),
    input({ expectedRevision: -1 }),
    input({ expectedRevision: undefined }),
    null,
  ]) {
    assert.deepEqual(await actions().setNextAction(bad), { ok: false, code: "INVALID" }, JSON.stringify(bad));
  }
  assert.deepEqual(calls, []);
});

test("setNextAction: writes trimmed values and returns ok", async () => {
  const result = await actions().setNextAction(input());
  const expected: NextActionRow = {
    studentId: 21,
    journeyId: "j-1",
    customAction: "Call about TOPIK",
    nextCheck: yangonToday(),
    turn: "meetta",
    ownerId: 7,
    expectedRevision: 4,
  };
  assert.deepEqual(calls, [["setNextAction", expected, 3]]);
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(logged, ["student.next_action_set student=21 journey=j-1 by=3 turn=meetta owner=7"]);
});

test("setNextAction: blank action, no date and no owner clear the fields", async () => {
  await actions().setNextAction(input({ customAction: "   ", nextCheck: null, turn: "student", ownerId: undefined }));
  assert.deepEqual(calls[0][1], {
    studentId: 21,
    journeyId: "j-1",
    customAction: null,
    nextCheck: null,
    turn: "student",
    ownerId: null,
    expectedRevision: 4,
  });
});

test("setNextAction: log says owner=none when the owner is cleared", async () => {
  await actions().setNextAction(input({ turn: "noOne", ownerId: null }));
  assert.deepEqual(logged, ["student.next_action_set student=21 journey=j-1 by=3 turn=noOne owner=none"]);
});

test("setNextAction: revision moved is STALE (retry with the old revision too)", async () => {
  updated = false;
  current = { revision: 5, ownerId: 7 };
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "STALE" });
  assert.deepEqual(calls.at(-1), ["journeyOwner", "j-1", 21]);
  assert.deepEqual(logged, []);
});

test("setNextAction: journey missing or another student's is NOT_FOUND", async () => {
  updated = false;
  current = null;
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "NOT_FOUND" });
});

test("setNextAction: same revision but no row updated means the owner is deactivated or not staff: OWNER_UNAVAILABLE", async () => {
  updated = false;
  current = { revision: 4, ownerId: 7 };
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "OWNER_UNAVAILABLE" });
  assert.deepEqual(await actions().setNextAction(input({ ownerId: null })), { ok: false, code: "INVALID" });
});

// 15.3 owner history.
const capture = () => {
  const seen: { sql: string; values: unknown[] }[] = [];
  const client = {
    $queryRaw: async (first: TemplateStringsArray | Prisma.Sql, ...values: unknown[]) => {
      // A tagged call or a prebuilt Sql; flatten nested fragments as Prisma does. "?" placeholders
      // read as "$" like the other tests.
      const query =
        first instanceof Prisma.Sql ? first : Prisma.sql(first, ...(values as Parameters<typeof Prisma.sql>[1][]));
      seen.push({ sql: query.sql.replace(/\?/g, "$").replace(/\s+/g, " "), values: query.values });
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlDetailStore>[0];
  return { seen, client };
};
const flat = (sql: { sql: string }) => sql.sql;

test("sqlDetailStore: setNextAction takes only an active staff owner, locked against a racing deactivation", async () => {
  const { seen, client } = capture();
  await mod.sqlDetailStore(client).setNextAction(
    { studentId: 21, journeyId: "j-1", expectedRevision: 4, customAction: null, nextCheck: null, turn: "meetta", ownerId: 7 },
    3,
  );
  assert.match(
    seen[2].sql,
    /EXISTS \( SELECT 1 FROM users WHERE id = \$::int AND role IN \('admin', 'super_admin'\) AND "deactivatedAt" IS NULL FOR SHARE\)/,
  );
  // 16.1: the student's journeys, then the users row, before the write (the mobile delete's order).
  assert.match(seen[0].sql, /FROM student_journeys WHERE student_id = \$::int AND status = 'active' ORDER BY id FOR UPDATE/);
  assert.match(seen[1].sql, /"deactivatedAt" IS NOT NULL AS deactivated FROM users WHERE id = \$::int FOR SHARE/);
  assert.deepEqual(seen[1].values, [21]);
});

// The rule lives in the SQL: a self-signed-up student came in by the app, whatever staff record later.
test("GET detail 02.7: latestOutcome is the newest completed row of the last completed booking only", async () => {
  const cases: Array<[Record<string, unknown>, string | null]> = [
    // Only a move and a no-show on other bookings: no outcome recorded for the completed call.
    [{ outcomes: [outcome({ id: "o-9", bookingId: "b-old", result: "no_show", outcome: null })] }, null],
    // A completed row on an older booking doesn't count for the latest completed one.
    [{ outcomes: [outcome({ id: "o-8", bookingId: "b-old" })] }, null],
    [{ outcomes: [outcome({ id: "o-1", result: "moved", outcome: null, previousStartsAt: "2026-11-27T10:00:00+06:30", newStartsAt: "2026-11-28T10:00:00+06:30" }), outcome({ id: "o-0" })] }, "o-0"],
    // No completed booking: nothing to record against.
    [{ lastCompleted: null, outcomes: [outcome()] }, null],
  ];
  for (const [overrides, id] of cases) {
    found = detailRow(overrides);
    const json = studentDetailSchema.parse(await (await get("21")).json());
    assert.equal(json.latestOutcome?.id ?? null, id, JSON.stringify(overrides));
  }
});

test("GET detail 02.7: an unknown activity kind or outcome value fails loudly", async () => {
  for (const overrides of [
    { activity: [{ ...activityNulls, kind: "deleted", at: "2026-11-20T08:15:00+00:00" }] },
    { activity: [{ ...activityNulls, kind: "owner_changed", at: "2026-11-20T08:15:00+00:00", reason: "bulk" }] },
    { outcomes: [outcome({ outcome: "maybe" })] },
  ]) {
    found = detailRow(overrides);
    await assert.rejects(get("21"));
  }
});

test("sqlDetailStore: firstChannel is app_signup for any self-signed-up student", async () => {
  let sql = "";
  const client = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      sql = strings.join("$").replace(/\s+/g, " ");
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlDetailStore>[0];
  await mod.sqlDetailStore(client).find(13);
  assert.match(
    sql,
    /CASE WHEN u."createdById" IS NULL THEN \$ ELSE \(SELECT sc.channel FROM student_contacts sc WHERE sc.student_id = u.id ORDER BY sc.recorded_at, sc.id LIMIT 1\) END AS "firstChannel"/,
  );
});


test("sqlDetailStore 15.3: setNextAction writes its history row from RETURNING old.owner_id, only when the owner changed", async () => {
  const { seen, client } = capture();
  await mod.sqlDetailStore(client).setNextAction(
    { studentId: 21, journeyId: "j-1", expectedRevision: 4, customAction: null, nextCheck: null, turn: "meetta", ownerId: 7 },
    3,
  );
  const sql = flat(seen[2]);
  assert.match(sql, /AND revision = \$ AND \(\$::int IS NULL OR EXISTS/);
  assert.match(sql, /RETURNING id, old\.owner_id AS f, new\.owner_id AS t\)/);
  assert.match(sql, /INSERT INTO student_owner_changes \(journey_id, from_owner_id, to_owner_id, reason, changed_by\) SELECT id, f, t, \$::owner_change_reason, \$::int FROM c WHERE f IS DISTINCT FROM t/);
  assert.deepEqual(seen[2].values.slice(-2), ["next_action", 3], "reason, and changed_by is the session user");
});

test("sqlDetailStore 15.3: changeOwner is one statement that touches only owner and revision", async () => {
  const { seen, client } = capture();
  assert.equal(
    await mod.sqlDetailStore(client).changeOwner({ studentId: 21, journeyId: "j-1", expectedRevision: 4, ownerId: 9 }, 3),
    null,
  );
  assert.equal(seen.length, 3, "guard (2) + one write statement");
  const sql = flat(seen[2]);
  assert.match(sql, /UPDATE student_journeys SET owner_id = \$::int, revision = revision \+ 1 WHERE/);
  assert.match(sql, /AND status = 'active' AND revision = \$ AND owner_id IS DISTINCT FROM \$::int/);
  assert.match(
    sql,
    /EXISTS \( SELECT 1 FROM users WHERE id = \$::int AND role IN \('admin', 'super_admin'\) AND "deactivatedAt" IS NULL FOR SHARE\)/,
  );
  assert.match(sql, /SELECT id, f, t, \$::owner_change_reason, \$::int FROM c WHERE f IS DISTINCT FROM t/);
  assert.deepEqual(seen[2].values.slice(-2), ["change_owner", 3]);
  assert.doesNotMatch(sql, /next_actor|custom_action|next_check/);
});

test("sqlDetailStore 15.3: Activity owner rows name from, to and by through LEFT JOINs; every branch pads the owner columns", async () => {
  const { seen, client } = capture();
  await mod.sqlDetailStore(client).find(13);
  const sql = flat(seen[0]);
  assert.match(
    sql,
    /SELECT 'owner_changed', oc\.changed_at, cb\.name::text, .* fu\.name::text, tu\.name::text, oc\.reason::text, oc\.id::text, NULL::text FROM student_owner_changes oc LEFT JOIN users cb ON cb\.id = oc\.changed_by LEFT JOIN users fu ON fu\.id = oc\.from_owner_id LEFT JOIN users tu ON tu\.id = oc\.to_owner_id WHERE oc\.journey_id = j\.id/,
  );
  // The first branch names the owner columns; the six other non-owner branches pad them.
  assert.equal(sql.match(/NULL::text AS "fromName", NULL::text AS "toName", NULL::text AS reason, u\.id::text AS key/g)?.length, 1);
  assert.equal(sql.match(/NULL::text, NULL::text, NULL::text, (b|o)\.id::text|NULL::text, NULL::text, NULL::text, sp\.journey_id/g)?.length, 6);
  assert.match(sql, /json_agg\(a ORDER BY a\.at DESC, a\.kind, a\.key DESC\)/);
});

test("sqlDetailStore 09.0b: a plan withdrawal is an Activity row with the withdrawer and the withdrawn version", async () => {
  const { seen, client } = capture();
  await mod.sqlDetailStore(client).find(13);
  assert.match(
    flat(seen[0]),
    /SELECT 'plan_withdrawn', pw\.withdrawn_at, wb\.name::text, NULL, .* pw\.withdrawn_version, NULL, NULL::text, NULL::text, NULL::text, pw\.id::text, NULL::text FROM plan_withdrawals pw LEFT JOIN users wb ON wb\.id = pw\.withdrawn_by WHERE pw\.journey_id = j\.id/,
  );
});

test("GET detail 09.0b: a plan_withdrawn row parses with its version and staff name", async () => {
  found = detailRow({
    activity: [{ ...activityNulls, kind: "plan_withdrawn", at: "2026-12-02T09:00:00+06:30", byName: "Hnin", version: 3 }],
  });
  const json = studentDetailSchema.parse(await (await get("21")).json());
  assert.deepEqual(
    json.activity.map((a) => [a.kind, a.version, a.byName]),
    [["plan_withdrawn", 3, "Hnin"]],
  );
});

test("GET detail 16.2: deactivation is null when active, self for the student's own delete, staff with the name", async () => {
  found = detailRow();
  assert.equal(studentDetailSchema.parse(await (await get("21")).json()).deactivation, null);
  found = detailRow({ deactivatedAt: new Date("2026-12-08T09:15:00Z"), deactivatedById: 21, deactivatedByName: null });
  assert.deepEqual(studentDetailSchema.parse(await (await get("21")).json()).deactivation, {
    at: "2026-12-08T09:15:00.000Z",
    kind: "self",
    byName: null,
  });
  found = detailRow({ deactivatedAt: new Date("2026-12-08T09:15:00Z"), deactivatedById: 200, deactivatedByName: "Ko Min" });
  assert.deepEqual(studentDetailSchema.parse(await (await get("21")).json()).deactivation, {
    at: "2026-12-08T09:15:00.000Z",
    kind: "staff",
    byName: "Ko Min",
  });
});

test("sqlDetailStore 16.2: reads the marker and the deactivating staff member's name (never the student's own)", async () => {
  let sql = "";
  const client = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      sql = strings.join("$").replace(/\s+/g, " ");
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlDetailStore>[0];
  await mod.sqlDetailStore(client).find(13);
  assert.match(sql, /u\."deactivatedAt", u\."deactivatedById"/);
  assert.match(sql, /\(SELECT d\.name::text FROM users d WHERE d\.id = u\."deactivatedById" AND d\.id <> u\.id\) AS "deactivatedByName"/);
});

test("sqlDetailStore 28.1: every skip event is an Activity row (skip or undo) with the task key and staff name", async () => {
  const { seen, client } = capture();
  await mod.sqlDetailStore(client).find(13);
  const sql = flat(seen[0]);
  assert.match(
    sql,
    /SELECT CASE WHEN e\.action = 'skip' THEN 'task_skipped' ELSE 'task_skip_undone' END, e\.acted_at, eb\.name::text, .* e\.id::text, e\.task_key FROM task_skip_events e JOIN users eb ON eb\.id = e\.acted_by WHERE e\.journey_id = j\.id/,
  );
  // The first branch names the task key column.
  assert.match(sql, /u\.id::text AS key, NULL::text AS "taskKey"/);
});

test("GET detail 28.1: skip and undo rows parse with the task key and staff name", async () => {
  found = detailRow({
    activity: [
      { ...activityNulls, kind: "task_skip_undone", at: "2026-12-15T10:00:00+06:30", byName: "Hnin", taskKey: "topik" },
      { ...activityNulls, kind: "task_skipped", at: "2026-12-15T09:00:00+06:30", byName: "May Zin", taskKey: "bank-balance" },
    ],
  });
  const json = studentDetailSchema.parse(await (await get("21")).json());
  assert.deepEqual(
    json.activity.map((a) => [a.kind, a.taskKey, a.byName]),
    [["task_skip_undone", "topik", "Hnin"], ["task_skipped", "bank-balance", "May Zin"]],
  );
});

test("GET detail 35.5: the journey's effective stage and the active checklist's stage order with staff titles", async () => {
  const builtIn = (key: string) => ({ key, title: null, icon: null });
  const lang = { key: "stage-lang", title: { en: "Language course", mm: "" }, icon: "book-open" };
  const stages = [builtIn("consultation"), builtIn("documents"), lang, builtIn("application"), builtIn("visa"), builtIn("study"), builtIn("arrival")];
  found = detailRow(journeyRow({ stage: "stage-lang", stages }));
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.journey?.stage, "stage-lang");
  assert.deepEqual(body.journey?.stages, stages);
});

test("GET detail 35.5 (review N6): only the visible stages, as the app shows them; an empty staff stage stays hidden", async () => {
  const builtIn = (key: string) => ({ key, title: null, icon: null });
  const lang = { key: "stage-lang", title: { en: "Language course", mm: "" }, icon: "book-open" };
  const empty = { key: "stage-empty", title: { en: "Nothing yet", mm: "" }, icon: "calendar" };
  const stages = [builtIn("consultation"), builtIn("documents"), lang, empty, builtIn("application"), builtIn("visa"), builtIn("arrival"), builtIn("study")];
  found = detailRow(journeyRow({ stage: "stage-lang", stageHost: "documents", stages, taskStages: ["stage-lang", "documents", "visa"] }));
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.journey?.stage, "stage-lang");
  assert.deepEqual(body.journey?.stages.map((s) => s.key), ["consultation", "documents", "stage-lang", "visa"]);
});

test("GET detail 35.5 (security N3): an invalid snapshot with a staff current_stage_key shows the stored host, no throw", async () => {
  found = detailRow(journeyRow({ stage: "stage-lang", stageHost: "documents", stages: [{ key: "documents" }] }));
  const response = await get("21");
  assert.equal(response.status, 200);
  const body = studentDetailSchema.parse(await response.json());
  assert.equal(body.journey?.stage, "documents");
  assert.equal(body.journey?.stages.length, 6);
});

test("GET detail 36.6: signedUp is an app sign-up or a claimed staff-created student", async () => {
  for (const [staffCreated, claimedAt, signedUp] of [
    [false, null, true],
    [true, new Date("2026-12-01T00:00:00Z"), true],
    [true, null, false],
  ] as const) {
    found = detailRow({ staffCreated, claimedAt });
    assert.equal(studentDetailSchema.parse(await (await get("21")).json()).signedUp, signedUp);
  }
});

test("GET detail 36.6: latest marks a staff snapshot; legacy blanks stay empty strings; no city is null", async () => {
  found = detailRow({ writtenByStaff: true, countryCode: null, graduationYear: null, grade: null, birthYear: null, english: "daily", snapshotPhone: "09 777", city: null, saved: [] });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.profile.city, null);
  const latest = body.onboarding?.latest;
  assert.equal(latest?.writtenByStaff, true);
  assert.equal(latest?.countryCode, null);
  assert.equal(latest?.highSchoolGraduationYear, null);
  assert.equal(latest?.answers.grade, "");
  assert.equal(latest?.answers.birth, "");
  assert.equal(latest?.answers.eng, "daily");
  assert.equal(latest?.contact.phone, "09 777");
  assert.deepEqual(latest?.savedUniversities, []);
  // Never the staff id or name.
  assert.ok(!JSON.stringify(body.onboarding).includes("writtenBy\""));
});

test("GET detail 36.6: a student with an intake phone and no snapshot gets no onboarding prefill at all", async () => {
  found = detailRow({ submittedAt: null, submissionId: null, writtenByStaff: null, phone: null, saved: [] });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.journey?.phone, "09 123 456");
  assert.equal(body.onboarding, null);
});

test("sqlDetailStore 36.6: city, written_by as a boolean only, dead pairs, and the picker pairs from checkSavedUniversities' rule", async () => {
  let sql = "";
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      sql = Prisma.sql(strings, ...values).sql.replace(/\s+/g, " ");
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlDetailStore>[0];
  await mod.sqlDetailStore(client).find(13);
  assert.match(sql, /s\.written_by IS NOT NULL AS "writtenByStaff"/);
  // Panel phone: her latest non-empty (the app's loadPhone); prefill: the latest snapshot's own.
  assert.match(sql, /\(SELECT ps\.phone::text FROM onboarding_submissions ps WHERE ps\.user_id = u\.id AND ps\.phone <> '' ORDER BY ps\.created_at DESC, ps\.id DESC LIMIT 1\) AS phone, s\.phone::text AS "snapshotPhone"/);
  assert.equal(sql.match(/written_by/g)?.length, 1, "no other written_by read");
  assert.match(sql, /CASE WHEN jsonb_typeof\(u\.profile -> 'city'\) = 'string' THEN u\.profile ->> 'city' END AS city/);
  const pairRule = "FROM university_programs p JOIN routes r ON r.id = p.route_id AND r.active WHERE p.retired_at IS NULL";
  assert.ok(sql.includes(`'valid', EXISTS (SELECT 1 ${pairRule} AND p.university_id = us.university_id AND p.route_id = us.route_id)`), sql);
  assert.ok(sql.includes(`JOIN universities un ON un.id = p.university_id WHERE p.retired_at IS NULL GROUP BY p.university_id`));
});
