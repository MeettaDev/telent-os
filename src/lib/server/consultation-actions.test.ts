import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { consultationTodaySchema } from "@/features/consultations/types";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";
import type { ChatEvent } from "@/features/inbox/lib/chat-events";
import type { BookingAction, BookingStore } from "./consultation-actions";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let getStaff: () => Promise<{ userId: number } | null>;
let mod: typeof import("./consultation-actions");
let calls: unknown[][];
let updated: unknown;
let current: unknown;
let todayCount: unknown;

const ID = "6f1c2d3e-4a5b-4c6d-8e7f-8091a2b3c4d5";

// As the store's SQL returns rows (day-sheet columns, plus `started` on a state read).
const row = (overrides: Record<string, unknown> = {}) => ({
  id: ID,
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
// A written row as the store returns it, with starts_at (13.3 chat event).
const written = (overrides: Record<string, unknown> = {}) => ({ ...row(overrides), startsAt: new Date("2026-10-05T03:30:00.000Z") });

/** 16.1: the booking's student carries the deactivated marker (the store's guard throws). */
let closed = false;

const store: BookingStore = {
  async update(action, bookingId, userId, link, notify) {
    calls.push(["update", action, bookingId, userId, link]);
    notifies.push(notify);
    if (closed && (action === "delayed" || action === "link")) {
      const { StudentDeactivatedError } = await import("./student-deactivated");
      throw new StudentDeactivatedError();
    }
    return updated;
  },
  async find(bookingId) {
    calls.push(["find", bookingId]);
    return current;
  },
  async todayOpen() {
    calls.push(["todayOpen"]);
    return todayCount;
  },
  async completePractice(bookingId, userId) {
    calls.push(["completePractice", bookingId, userId]);
    return practiceDone;
  },
  async notification(bookingId, event) {
    calls.push(["notification", bookingId, event]);
    return storedRow;
  },
};
/** 19.3: the booking's stored completed / no-show row (id, actor and notified), or null. */
let storedRow: { id: string; actorId: number; notified: boolean } | null = null;
let practiceDone: unknown = null;
let posted: [number, ChatEvent][] = [];
/** 19.1: the notify flag each update got; 27.1: the pushes scheduled after the write. */
let notifies: (boolean | undefined)[] = [];
let pushed: { studentId: number; notificationId: string; actorId: number }[] = [];
let postResult: "sent" | "failed" = "sent";

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  calls = [];
  updated = null;
  current = null;
  todayCount = 0;
  practiceDone = null;
  posted = [];
  notifies = [];
  pushed = [];
  postResult = "sent";
  closed = false;
  storedRow = null;
  mod = await import("./consultation-actions");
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

// The admin refuses student sign-ins, so a student session is a staff session whose user is now a student.
async function signInAsStudent() {
  await signInAs("admin@meetta.test");
  const user = t.store.user.find((row) => row.email === "admin@meetta.test");
  assert.ok(user);
  user.role = "student";
}

const actions = () =>
  mod.createBookingActions({
    getStaff,
    store,
    postEvent: async (studentId, event) => {
      posted.push([studentId, event]);
      return postResult;
    },
    push: (p) => void pushed.push(p),
  });
const myId = () => Number(t.store.user.find((r) => r.email === "admin@meetta.test")?.id);

const byAction: Array<
  [
    BookingAction,
    (a: ReturnType<typeof actions>) => (input: unknown) => Promise<unknown>,
  ]
> = [
  ["complete", (a) => a.completeBooking],
  ["no_show", (a) => a.markNoShow],
  ["delayed", (a) => a.markDelayed],
];

test("signed out, or a student session: FORBIDDEN from every action, before any read or write", async () => {
  for (const student of [false, true]) {
    if (student) await signInAsStudent();
    const a = actions();
    for (const [, pick] of byAction)
      assert.deepEqual(await pick(a)({ bookingId: ID }), {
        ok: false,
        code: "FORBIDDEN",
      });
    assert.deepEqual(await a.setMeetingLink({ bookingId: ID, link: null }), {
      ok: false,
      code: "FORBIDDEN",
    });
  }
  assert.deepEqual(calls, []);
});

test("bad input: INVALID, no read or write", async () => {
  await signInAs("admin@meetta.test");
  const a = actions();
  for (const input of [
    undefined,
    {},
    { bookingId: "b1" },
    { bookingId: ID, extra: 1 },
  ])
    assert.deepEqual(await a.completeBooking(input), {
      ok: false,
      code: "INVALID",
    });
  for (const link of [
    "http://meet.example.com/x",
    "javascript:alert(1)",
    "HTTPS://a.com",
    "https:a.com",
    "https://",
    `https://a.com/${"x".repeat(490)}`,
    5,
  ])
    assert.deepEqual(await a.setMeetingLink({ bookingId: ID, link }), {
      ok: false,
      code: "INVALID",
    });
  assert.deepEqual(calls, []);
});

test("complete: one conditional update as the session staff, returns the day-sheet booking", async () => {
  await signInAs("admin@meetta.test");
  const staff = await getStaff();
  updated = row({
    status: "completed",
    completedAt: new Date("2026-12-01T08:00:00.000Z"),
    completedByName: "Admin",
  });
  const result = await actions().completeBooking({ bookingId: ID });
  assert.deepEqual(result, {
    ok: true,
    booking: row({
      status: "completed",
      completedAt: "2026-12-01T08:00:00.000Z",
      completedByName: "Admin",
    }),
  });
  assert.deepEqual(calls, [
    ["update", "complete", ID, staff?.userId, undefined],
  ]);
});

test("each action passes its own name to the single update", async () => {
  await signInAs("admin@meetta.test");
  updated = row();
  for (const [action, pick] of byAction) {
    calls = [];
    await pick(actions())({ bookingId: ID });
    assert.equal(calls.length, 1);
    assert.equal((calls[0] as unknown[])[1], action);
  }
});

test("retry after the state is already reached: returns the booking, no error (double-click)", async () => {
  await signInAs("admin@meetta.test");
  const reached: Record<BookingAction, string> = {
    complete: "completed",
    no_show: "no_show",
    delayed: "delayed",
  };
  for (const [action, pick] of byAction) {
    current = row({ status: reached[action], started: true });
    const result = await pick(actions())({ bookingId: ID });
    assert.deepEqual(result, {
      ok: true,
      booking: row({ status: reached[action] }),
    });
  }
});

test("no row updated: the current state picks the code", async () => {
  await signInAs("admin@meetta.test");
  const a = actions();
  const cases: Array<[unknown, (input: unknown) => Promise<unknown>, string]> =
    [
      [null, a.completeBooking, "NOT_FOUND"],
      [null, a.setMeetingLink, "NOT_FOUND"],
      [
        row({ status: "cancelled", started: true }),
        a.completeBooking,
        "BOOKING_CLOSED",
      ],
      [
        row({ status: "no_show", started: true }),
        a.completeBooking,
        "BOOKING_CLOSED",
      ],
      [
        row({ status: "completed", started: true }),
        a.markNoShow,
        "BOOKING_CLOSED",
      ],
      [
        row({ status: "completed", started: true }),
        a.markDelayed,
        "BOOKING_CLOSED",
      ],
      [
        row({ status: "cancelled", started: false }),
        a.markDelayed,
        "BOOKING_CLOSED",
      ],
      [
        row({ status: "scheduled", started: false }),
        a.completeBooking,
        "NOT_STARTED",
      ],
      [row({ status: "delayed", started: false }), a.markNoShow, "NOT_STARTED"],
      [
        row({ status: "completed", started: true }),
        a.setMeetingLink,
        "BOOKING_CLOSED",
      ],
      [
        row({ status: "scheduled", mode: "office", started: true }),
        a.setMeetingLink,
        "NOT_ONLINE",
      ],
    ];
  for (const [state, run, code] of cases) {
    current = state;
    const input =
      run === a.setMeetingLink
        ? { bookingId: ID, link: "https://meet.example.com/x" }
        : { bookingId: ID };
    assert.deepEqual(
      await run(input),
      { ok: false, code },
      `${JSON.stringify(state)} -> ${code}`,
    );
  }
});

test("meeting link: trimmed, empty clears it (null)", async () => {
  await signInAs("admin@meetta.test");
  updated = row({ meetingLink: "https://meet.example.com/x" });
  const result = await actions().setMeetingLink({
    bookingId: ID,
    link: "  https://meet.example.com/x  ",
  });
  assert.deepEqual(result, {
    ok: true,
    booking: row({ meetingLink: "https://meet.example.com/x" }),
  });
  assert.deepEqual(
    (calls[0] as unknown[]).slice(1, 3).concat((calls[0] as unknown[])[4]),
    ["link", ID, "https://meet.example.com/x"],
  );
  calls = [];
  await actions().setMeetingLink({ bookingId: ID, link: "  " });
  assert.equal((calls[0] as unknown[])[4], null);
});

test("today: 401 for non-staff before any read; staff get { count }, no-store", async () => {
  let response = await mod.consultationTodayResponse({ getStaff, store });
  assert.equal(response.status, 401);
  await signInAsStudent();
  response = await mod.consultationTodayResponse({ getStaff, store });
  assert.equal(response.status, 401);
  assert.deepEqual(calls, []);
  const user = t.store.user.find((row) => row.email === "admin@meetta.test");
  assert.ok(user);
  user.role = "admin";
  todayCount = 3;
  response = await mod.consultationTodayResponse({ getStaff, store });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(consultationTodaySchema.parse(await response.json()), {
    count: 3,
  });
});

// ---------- 09.0 interview practice ----------

test("complete on a practice: the consultation update misses, completePractice completes it", async () => {
  await signInAs("admin@meetta.test");
  const user = t.store.user.find((r) => r.email === "admin@meetta.test");
  current = { ...row({ purpose: "interview_practice" }), started: true };
  practiceDone = row({ purpose: "interview_practice", status: "completed", completedAt: new Date("2026-12-03T03:00:00Z"), completedByName: "Admin" });
  const result = await actions().completeBooking({ bookingId: ID });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.map((c) => c[0]), ["update", "find", "completePractice"]);
  assert.deepEqual(calls[2], ["completePractice", ID, Number(user?.id)]);
  // Not started yet (or closed): completePractice matches nothing, the state picks the code.
  calls = [];
  practiceDone = null;
  current = { ...row({ purpose: "interview_practice" }), started: false };
  assert.deepEqual(await actions().completeBooking({ bookingId: ID }), { ok: false, code: "NOT_STARTED" });
  // no_show on a practice is the plain update (no practice branch).
  calls = [];
  await actions().markNoShow({ bookingId: ID });
  assert.ok(!calls.some((c) => c[0] === "completePractice"));
});

test("practiceCounts: current step, no practice yet, booked within the current application", () => {
  const ok = { stepStatus: "current", hasPractice: false, bookedAt: "2026-12-02T00:00:00.000Z", applicationStartedAt: "2026-12-01T00:00:00.000Z" };
  assert.equal(mod.practiceCounts(ok), true);
  assert.equal(mod.practiceCounts({ ...ok, stepStatus: "completed" }), false);
  assert.equal(mod.practiceCounts({ ...ok, stepStatus: "locked" }), false);
  assert.equal(mod.practiceCounts({ ...ok, hasPractice: true }), false);
  assert.equal(mod.practiceCounts({ ...ok, bookedAt: "2026-11-30T00:00:00.000Z" }), false);
  assert.equal(mod.practiceCounts({ ...ok, applicationStartedAt: null }), false);
});

// --- 13.3 chat events ---

test("13.3 Complete and No-show post their line once, with the journey's student and the staff id", async () => {
  await signInAs("admin@meetta.test");
  const user = t.store.user.find((r) => r.email === "admin@meetta.test");
  updated = written({ status: "completed" });
  await actions().completeBooking({ bookingId: ID });
  updated = written({ status: "no_show" });
  await actions().markNoShow({ bookingId: ID });
  const base = { bookingId: ID, startsAt: "2026-10-05T03:30:00.000Z", mode: "online" as const, actorId: Number(user?.id) };
  assert.deepEqual(posted, [
    [13, { kind: "consultation_completed", ...base }],
    [13, { kind: "consultation_no_show", ...base }],
  ]);
});

test("13.3 Delayed, the meeting link, a practice and a refused or already-done action post nothing", async () => {
  await signInAs("admin@meetta.test");
  updated = written({ status: "delayed" });
  await actions().markDelayed({ bookingId: ID });
  updated = written({ meetingLink: "https://meet.example.com/x" });
  await actions().setMeetingLink({ bookingId: ID, link: "https://meet.example.com/x" });
  updated = written({ purpose: "interview_practice", status: "no_show" });
  await actions().markNoShow({ bookingId: ID });
  updated = null;
  current = { ...row({ status: "completed" }), started: true };
  await actions().completeBooking({ bookingId: ID }); // already done: no write
  current = { ...row(), started: false };
  await actions().markNoShow({ bookingId: ID }); // NOT_STARTED
  current = { ...row({ purpose: "interview_practice" }), started: true };
  practiceDone = written({ purpose: "interview_practice", status: "completed" });
  await actions().completeBooking({ bookingId: ID }); // practice completes, no line
  assert.deepEqual(posted, []);
});

test("13.3 a chat failure never changes the result", async () => {
  await signInAs("admin@meetta.test");
  updated = written({ status: "completed" });
  postResult = "failed";
  const result = await actions().completeBooking({ bookingId: ID });
  assert.equal((result as { ok: boolean }).ok, true);
  assert.equal(posted.length, 1);
});

// 16.1 (review fix): Delayed and the meeting link are for a call still to come, so a deactivated
// student's booking refuses them; Complete and No-show on a past booking still record.
test("16.1 Delayed and the meeting link on a deactivated student: STUDENT_DEACTIVATED, no state read, nothing posted", async () => {
  await signInAs("admin@meetta.test");
  closed = true;
  const refused = { ok: false, code: "STUDENT_DEACTIVATED" };
  assert.deepEqual(await actions().markDelayed({ bookingId: ID }), refused);
  assert.deepEqual(await actions().setMeetingLink({ bookingId: ID, link: "https://meet.google.com/abc-defg-hij" }), refused);
  assert.deepEqual(calls.map((c) => c[0]), ["update", "update"]);
  assert.deepEqual(posted, []);
  updated = written({ status: "completed" });
  assert.equal(((await actions().completeBooking({ bookingId: ID })) as { ok: boolean }).ok, true);
});

test("16.1 sqlStore: Delayed and the link lock the student (journeys, then users) before the booking UPDATE; Complete doesn't", async () => {
  const seen: string[] = [];
  let deactivated = true;
  const client = {
    $queryRaw: async (query: TemplateStringsArray | { sql: string }) => {
      const text = ("sql" in query ? query.sql : query.join("$")).replace(/\s+/g, " ");
      seen.push(text);
      if (/AS "studentId"/.test(text)) return [{ studentId: 21 }];
      if (/FROM users WHERE id/.test(text)) return [{ deactivated }];
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlStore>[0];
  const { StudentDeactivatedError } = await import("./student-deactivated");
  for (const action of ["delayed", "link"] as const) {
    seen.length = 0;
    await assert.rejects(mod.sqlStore(client).update(action, ID, 7, null), StudentDeactivatedError);
    assert.match(seen[1], /FROM student_journeys/);
    assert.match(seen[2], /FROM users WHERE id/);
    assert.ok(!seen.some((q) => /UPDATE booking/.test(q)), "no booking row changes");
  }
  deactivated = false;
  seen.length = 0;
  await mod.sqlStore(client).update("delayed", ID, 7, null);
  assert.ok(seen.some((q) => /UPDATE booking/.test(q)));
  seen.length = 0;
  await mod.sqlStore(client).update("complete", ID, 7, null);
  assert.equal(seen.length, 1, "Complete on a past booking takes no student guard");
});

test("sqlStore: Complete on a consultation doesn't wait for the start time; No-show does (2026-12-09)", async () => {
  const seen: string[] = [];
  const client = {
    // Nested Prisma.sql fragments arrive as values; keep their text too.
    $queryRaw: async (query: TemplateStringsArray, ...values: unknown[]) => {
      const parts = values.map((v) => (v && typeof v === "object" && "sql" in v ? String(v.sql) : "$"));
      seen.push([query.join("$"), ...parts].join(" ").replace(/\s+/g, " "));
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlStore>[0];
  await mod.sqlStore(client).update("complete", ID, 7, null);
  const complete = seen.find((q) => /UPDATE booking/.test(q)) ?? "";
  assert.match(complete, /status = 'completed'/);
  assert.doesNotMatch(complete, /starts_at <= now\(\) AND/);
  seen.length = 0;
  await mod.sqlStore(client).update("no_show", ID, 7, null);
  assert.match(seen.find((q) => /UPDATE booking/.test(q)) ?? "", /b\.starts_at <= now\(\) AND/);
});

test("19.1 Complete and No-show: the tickbox reaches the write (its row's notified); 27.1: each inserted row goes to the sender", async () => {
  await signInAs("admin@meetta.test");
  updated = written({ status: "completed", notificationId: "n-1" });
  await actions().completeBooking({ bookingId: ID, notifyStudent: true });
  updated = written({ status: "no_show", notificationId: "n-2" });
  await actions().markNoShow({ bookingId: ID });
  assert.deepEqual(notifies, [true, false]);
  assert.equal(posted.length, 2);
  // The sender pushes only the notified one (its read checks n.notified).
  assert.deepEqual(pushed, [
    { studentId: 13, notificationId: "n-1", actorId: myId() },
    { studentId: 13, notificationId: "n-2", actorId: myId() },
  ]);
  assert.deepEqual(await actions().completeBooking({ bookingId: ID, notifyStudent: "yes" }), { ok: false, code: "INVALID" });
});

test("19.1 a replay (state already reached) writes nothing; with no stored row it posts nothing", async () => {
  await signInAs("admin@meetta.test");
  current = { ...written({ status: "completed" }), started: true };
  assert.equal(((await actions().completeBooking({ bookingId: ID, notifyStudent: true })) as { ok: boolean }).ok, true);
  assert.deepEqual(posted, []);
  assert.deepEqual(pushed, []);
});

test("27.1 a ticked write whose row was already there (no inserted id) pushes nothing", async () => {
  await signInAs("admin@meetta.test");
  updated = written({ status: "completed", notificationId: null });
  await actions().completeBooking({ bookingId: ID, notifyStudent: true });
  assert.equal(posted.length, 1);
  assert.deepEqual(pushed, []);
});

// 19.3: the same staff member's Complete / No-show already committed re-posts its line (fixed id)
// with the notified its row stored; someone else's earlier action posts nothing.
test("19.3 a replayed Complete / No-show re-posts its line once with the stored tick, not the retry's", async () => {
  await signInAs("admin@meetta.test");
  const me = Number(t.store.user.find((r) => r.email === "admin@meetta.test")?.id);
  const base = { bookingId: ID, startsAt: "2026-10-05T03:30:00.000Z", mode: "online" as const, actorId: me };
  current = { ...written({ status: "completed" }), started: true };
  storedRow = { id: "s-1", actorId: me, notified: true };
  assert.equal(((await actions().completeBooking({ bookingId: ID, notifyStudent: false })) as { ok: boolean }).ok, true);
  current = { ...written({ status: "no_show" }), started: true };
  storedRow = { id: "s-2", actorId: me, notified: false };
  await actions().markNoShow({ bookingId: ID, notifyStudent: true });
  assert.deepEqual(posted, [
    [13, { kind: "consultation_completed", ...base }],
    [13, { kind: "consultation_no_show", ...base }],
  ]);
  // 27.1: an own replay hands its stored row to the sender (which skips the unnotified s-2).
  assert.deepEqual(pushed, [
    { studentId: 13, notificationId: "s-1", actorId: me },
    { studentId: 13, notificationId: "s-2", actorId: me },
  ]);
  assert.ok(calls.some((c) => c[0] === "notification" && c[2] === "booking_no_show"));
});

test("19.3 another staff member's earlier action, a practice, Delayed or a refusal re-posts nothing", async () => {
  await signInAs("admin@meetta.test");
  current = { ...written({ status: "completed" }), started: true };
  storedRow = { id: "s-1", actorId: 99999, notified: true };
  await actions().completeBooking({ bookingId: ID });
  current = { ...written({ status: "delayed" }), started: true };
  await actions().markDelayed({ bookingId: ID });
  current = { ...written({ status: "cancelled" }), started: true };
  await actions().completeBooking({ bookingId: ID });
  current = { ...written({ status: "no_show", purpose: "interview_practice" }), started: true };
  storedRow = { id: "s-2", actorId: 1, notified: true };
  await actions().markNoShow({ bookingId: ID });
  assert.deepEqual(posted, []);
  assert.deepEqual(pushed, []);
});

test("19.1 sqlStore: Complete and No-show write the student row in the same statement (consultation, active student only); Delayed and the link don't", async () => {
  const seen: string[] = [];
  const client = {
    $queryRaw: async (query: TemplateStringsArray | { sql: string }, ...values: unknown[]) => {
      if ("sql" in query) {
        seen.push(query.sql);
        return query.sql.includes('AS "studentId"') ? [{ studentId: 21 }] : [{ deactivated: false }];
      }
      // Bound values too: the event code is one.
      const parts = values.map((v) =>
        v && typeof v === "object" && "sql" in v && "values" in v ? `${String(v.sql)} ${(v.values as unknown[]).join(" ")}` : "$",
      );
      seen.push([query.join("$"), ...parts].join(" ").replace(/\s+/g, " "));
      if (seen.at(-1)?.includes('AS "studentId"')) return [{ studentId: 21 }];
      if (seen.at(-1)?.includes("FROM users WHERE id")) return [{ deactivated: false }];
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlStore>[0];
  for (const [action, code] of [["complete", "booking_completed"], ["no_show", "booking_no_show"]] as const) {
    seen.length = 0;
    await mod.sqlStore(client).update(action, ID, 7, null, true);
    assert.equal(seen.length, 1);
    assert.match(seen[0], /INSERT INTO notifications/);
    assert.ok(seen[0].includes(code), code);
    assert.match(seen[0], /purpose = 'consultation'/);
    assert.match(seen[0], /"deactivatedAt" IS NULL/);
    assert.match(seen[0], /ON CONFLICT DO NOTHING RETURNING id/);
    // 27.1: the inserted row's id comes back with the booking row.
    assert.match(seen[0], /SELECT id::text FROM note\) AS "notificationId"/);
  }
  for (const action of ["delayed", "link"] as const) {
    seen.length = 0;
    await mod.sqlStore(client).update(action, ID, 7, null);
    assert.ok(!seen.some((q) => /INSERT INTO notifications/.test(q)), action);
  }
});

test("27.1 a failing stored-row lookup on a replay keeps the replay ok and skips the push", async () => {
  await signInAs("admin@meetta.test");
  current = { ...written({ status: "completed" }), started: true };
  const failing: BookingStore = { ...store, notification: async () => Promise.reject(Object.assign(new Error("db down"), { code: "P1001" })) };
  const result = await mod
    .createBookingActions({
      getStaff,
      store: failing,
      postEvent: async () => "sent" as const,
      push: (p) => void pushed.push(p),
    })
    .completeBooking({ bookingId: ID });
  assert.equal((result as { ok: boolean }).ok, true);
  assert.deepEqual(pushed, []);
});
