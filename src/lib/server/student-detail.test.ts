import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { studentDetailSchema } from "@/features/students/types/detail";
import { testEnv } from "./auth-test-utils";
import type { DetailStore, NextActionRow } from "./student-detail";

let mod: typeof import("./student-detail");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-detail");
});

let calls: unknown[][];
let staff: { userId: number } | null;
let found: unknown;
let updated: boolean;
let current: { revision: number } | null;
let logged: string[];

const journeyRow = (overrides: Record<string, unknown> = {}) => ({
  journeyId: "j-1",
  stage: "consultation",
  customAction: "Call about TOPIK",
  nextCheck: "2026-12-03",
  turn: "meetta",
  contactChannel: "viber",
  revision: 4,
  ownerId: 7,
  ownerName: "Hnin",
  ...overrides,
});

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
  phone: "",
  contactBy: "viber",
  saved: [{ universityId: "12", universityName: "Busan U", routeId: "d4" }],
  internalNote: "never shown",
  onboardingDone: true,
  consultationDone: true,
  planSent: false,
  openBookingDate: "2026-12-09",
  ...overrides,
});

const store: DetailStore = {
  async find(id) {
    calls.push(["find", id]);
    return found;
  },
  async setNextAction(row) {
    calls.push(["setNextAction", row]);
    return updated;
  },
  async journeyRevision(journeyId, studentId) {
    calls.push(["journeyRevision", journeyId, studentId]);
    return current;
  },
};

beforeEach(() => {
  calls = [];
  staff = { userId: 3 };
  found = detailRow();
  updated = true;
  current = { revision: 4 };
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
    onboardingDone: true,
    consultationDone: true,
    planSent: false,
    openBookingDate: "2026-12-09",
    journey: {
      id: "j-1",
      stage: "consultation",
      customAction: "Call about TOPIK",
      nextCheck: "2026-12-03",
      turn: "meetta",
      owner: { id: 7, name: "Hnin" },
      contactChannel: "viber",
      revision: 4,
    },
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
      phone: null,
      contactBy: "viber",
    },
    savedUniversities: [
      { universityId: "12", universityName: "Busan U", routeId: "d4" },
    ],
  });
  studentDetailSchema.parse(json);
});

test("GET detail: no journey and no submission are null; google image kept", async () => {
  found = detailRow({
    ...Object.fromEntries(Object.keys(journeyRow()).map((key) => [key, null])),
    openBookingDate: null,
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
    staffCreated: false,
    image: "https://lh3.googleusercontent.com/a/x",
  });
  const body = studentDetailSchema.parse(await (await get("21")).json());
  assert.equal(body.journey, null);
  assert.equal(body.onboarding, null);
  assert.equal(body.openBookingDate, null);
  assert.deepEqual(body.savedUniversities, []);
  assert.equal(body.image, "https://lh3.googleusercontent.com/a/x");
  assert.deepEqual(body.signUp, { state: "signedUp", at: "2026-11-20T08:15:00.000Z" });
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
  assert.deepEqual(calls, [["setNextAction", expected]]);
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
  current = { revision: 5 };
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "STALE" });
  assert.deepEqual(calls.at(-1), ["journeyRevision", "j-1", 21]);
  assert.deepEqual(logged, []);
});

test("setNextAction: journey missing or another student's is NOT_FOUND", async () => {
  updated = false;
  current = null;
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "NOT_FOUND" });
});

test("setNextAction: same revision but no row updated means the owner isn't staff: INVALID", async () => {
  updated = false;
  current = { revision: 4 };
  assert.deepEqual(await actions().setNextAction(input()), { ok: false, code: "INVALID" });
});
