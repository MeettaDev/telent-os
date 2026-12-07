import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  consultationDaySchema,
  consultationMonthSchema,
} from "@/features/consultations/types";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";
import type { ConsultationReader } from "./consultations";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let getStaff: () => Promise<{ userId: number } | null>;
let consultations: typeof import("./consultations");
let calls: Array<[string, unknown]>;

const booking = (overrides: Record<string, unknown> = {}) => ({
  id: "b1",
  time: "14:00",
  studentId: 13,
  studentName: "Aung",
  mode: "online",
  purpose: "consultation",
  status: "scheduled",
  meetingLink: null,
  completedAt: null,
  completedByName: null,
  ...overrides,
});

// As the reader's SQL returns rows: Yangon dates and times already computed.
const reader: ConsultationReader = {
  async monthBookings(query) {
    calls.push(["monthBookings", query]);
    return [
      { date: "2026-12-10", count: 2 },
      { date: "2026-12-03", count: 1 },
    ];
  },
  async monthBlocked(month) {
    calls.push(["monthBlocked", month]);
    return [
      { date: "2026-12-10", blocked: 3 },
      { date: "2026-12-24", blocked: 12 },
    ];
  },
  async dayBookings(query) {
    calls.push(["dayBookings", query]);
    return [
      booking(),
      booking({
        id: "b2",
        time: "09:00",
        mode: "office",
        purpose: "interview_practice",
        status: "completed",
        completedAt: new Date("2026-12-03T03:20:00.000Z"),
        completedByName: "May",
      }),
      booking({
        id: "b3",
        status: "cancelled",
        studentId: 14,
        studentName: "Hla",
      }),
    ];
  },
  async dayBlocks(date) {
    calls.push(["dayBlocks", date]);
    return [
      {
        id: "k1",
        kind: "slot",
        startsAt: new Date("2026-12-03T10:30:00.000Z"),
        endsAt: new Date("2026-12-03T11:30:00.000Z"),
        note: "Team meeting",
      },
    ];
  },
};

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  consultations = await import("./consultations");
  const { createStaffGuards } = await import("./staff");
  ({ getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers: requestHeaders }),
  ));
  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
});

async function signInAs(email: string) {
  requestHeaders = await signIn(t.auth, email, "correct-horse");
}

const month = (query: string) =>
  consultations.consultationMonthResponse(new URLSearchParams(query), {
    getStaff,
    reader,
  });
const day = (query: string) =>
  consultations.consultationDayResponse(new URLSearchParams(query), {
    getStaff,
    reader,
  });

test("signed out, or a session whose user is now a student: 401 JSON from both routes before any read, no-store", async () => {
  for (const demote of [false, true]) {
    if (demote) {
      await signInAs("admin@meetta.test");
      const row = t.store.user.find(
        (user) => user.email === "admin@meetta.test",
      );
      assert.ok(row);
      row.role = "student";
    }
    for (const response of [
      await month("month=2026-12"),
      await day("date=2026-12-03"),
    ]) {
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "unauthorized" });
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
  }
  assert.deepEqual(calls, []);
});

test("bad query params: 400 invalid, no read", async () => {
  await signInAs("admin@meetta.test");
  for (const query of [
    "",
    "month=2026-13",
    "month=2026-1",
    "month=26-12",
    "month=0000-01",
    "month=1999-12",
    "month=2101-01",
    "month=2026-12&cancelled=yes",
    "month=2026-12&cancelled=2",
  ]) {
    const response = await month(query);
    assert.equal(response.status, 400, query);
    assert.deepEqual(await response.json(), { error: "invalid" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  for (const query of [
    "",
    "date=2026-02-30",
    "date=0000-01-01",
    "date=1999-12-31",
    "date=2101-01-01",
    "date=2026-12",
    "date=2026-12-03T00:00",
    "date=2026-12-03&cancelled=true",
  ]) {
    assert.equal((await day(query)).status, 400, query);
  }
  assert.deepEqual(calls, []);
});

test("month: days with bookings or blocks, by date; 12 blocked hours = full, fewer = part", async () => {
  await signInAs("admin@meetta.test");
  const response = await month("month=2026-12");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = consultationMonthSchema.parse(await response.json());
  assert.deepEqual(body, {
    month: "2026-12",
    days: [
      { date: "2026-12-03", count: 1, blocked: "none" },
      { date: "2026-12-10", count: 2, blocked: "part" },
      { date: "2026-12-24", count: 0, blocked: "full" },
    ],
  });
  assert.deepEqual(calls, [
    ["monthBookings", { month: "2026-12", cancelled: false }],
    ["monthBlocked", "2026-12"],
  ]);
});

test("cancelled=1 reaches the booking reads", async () => {
  await signInAs("admin@meetta.test");
  await month("month=2026-12&cancelled=1");
  await day("date=2026-12-03&cancelled=1");
  assert.deepEqual(calls[0], [
    "monthBookings",
    { month: "2026-12", cancelled: true },
  ]);
  assert.deepEqual(calls[2], [
    "dayBookings",
    { date: "2026-12-03", cancelled: true },
  ]);
});

test("day: the 12 Yangon hours with their bookings and the block covering each hour", async () => {
  await signInAs("admin@meetta.test");
  const response = await day("date=2026-12-03");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = consultationDaySchema.parse(await response.json());
  assert.equal(body.date, "2026-12-03");
  assert.deepEqual(
    body.slots.map((slot) => [slot.time, slot.startsAt]),
    [
      ["09:00", "2026-12-03T02:30:00.000Z"],
      ["10:00", "2026-12-03T03:30:00.000Z"],
      ["11:00", "2026-12-03T04:30:00.000Z"],
      ["12:00", "2026-12-03T05:30:00.000Z"],
      ["13:00", "2026-12-03T06:30:00.000Z"],
      ["14:00", "2026-12-03T07:30:00.000Z"],
      ["15:00", "2026-12-03T08:30:00.000Z"],
      ["16:00", "2026-12-03T09:30:00.000Z"],
      ["17:00", "2026-12-03T10:30:00.000Z"],
      ["18:00", "2026-12-03T11:30:00.000Z"],
      ["19:00", "2026-12-03T12:30:00.000Z"],
      ["20:00", "2026-12-03T13:30:00.000Z"],
    ],
  );
  const slot = (time: string) =>
    body.slots.find((candidate) => candidate.time === time);
  assert.deepEqual(slot("09:00")?.bookings, [
    {
      id: "b2",
      studentId: 13,
      studentName: "Aung",
      mode: "office",
      purpose: "interview_practice",
      status: "completed",
      meetingLink: null,
      completedAt: "2026-12-03T03:20:00.000Z",
      completedByName: "May",
    },
  ]);
  assert.deepEqual(
    slot("14:00")?.bookings.map((entry) => entry.id),
    ["b1", "b3"],
  );
  assert.deepEqual(slot("17:00")?.block, {
    id: "k1",
    kind: "slot",
    startsAt: "2026-12-03T10:30:00.000Z",
    endsAt: "2026-12-03T11:30:00.000Z",
    note: "Team meeting",
  });
  assert.equal(slot("16:00")?.block, null);
  assert.equal(slot("18:00")?.block, null);
  assert.equal(
    body.slots.filter((entry) => entry.bookings.length === 0 && !entry.block)
      .length,
    9,
  );
});

test("years 2000 and 2100 are accepted", async () => {
  await signInAs("admin@meetta.test");
  for (const query of ["month=2000-01", "month=2100-12"])
    assert.equal((await month(query)).status, 200, query);
  for (const query of ["date=2000-01-01", "date=2100-12-31"])
    assert.equal((await day(query)).status, 200, query);
});

test("the month SQL's grid hours are the day sheet's first and last slot", () => {
  assert.deepEqual(consultations.gridHours, { first: 9, last: 20 });
});

test("day: a meeting link that is not https:// is returned as null", async () => {
  await signInAs("admin@meetta.test");
  const links: Record<string, string | null> = {
    b1: "https://meet.example.com/abc",
    b2: "http://x",
    b3: "javascript:alert(1)",
  };
  const linkReader: ConsultationReader = {
    ...reader,
    async dayBookings() {
      return Object.entries(links).map(([id, meetingLink]) =>
        booking({ id, meetingLink }),
      );
    },
  };
  const response = await consultations.consultationDayResponse(
    new URLSearchParams("date=2026-12-03"),
    {
      getStaff,
      reader: linkReader,
    },
  );
  const body = consultationDaySchema.parse(await response.json());
  const slot = body.slots.find((entry) => entry.time === "14:00");
  assert.deepEqual(
    slot?.bookings.map((entry) => [entry.id, entry.meetingLink]),
    [
      ["b1", "https://meet.example.com/abc"],
      ["b2", null],
      ["b3", null],
    ],
  );
});
