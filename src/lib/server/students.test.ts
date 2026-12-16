import assert from "node:assert/strict";
import { PROTECTED_KEYS } from "@/shared/steps/protected-keys";
import { before, beforeEach, test } from "node:test";
import {
  studentsBoardSchema,
  studentsListSchema,
  type StudentCounts,
} from "@/features/students/types/list";
import { testEnv } from "./auth-test-utils";
import { Prisma } from "./generated/prisma/client";
import type { StudentFilter, StudentsReader } from "./students";

let studentsListResponse: typeof import("./students").studentsListResponse;
let studentsBoardResponse: typeof import("./students").studentsBoardResponse;
let studentsWhere: typeof import("./students").studentsWhere;
let like: typeof import("./students").like;
let NEEDS_ACTION: typeof import("./students").NEEDS_ACTION;
let OPEN_CHANGE_REQUEST: typeof import("./students").OPEN_CHANGE_REQUEST;
let WAITING_REVIEW: typeof import("./students").WAITING_REVIEW;
let PLAN_TO_WRITE: typeof import("./students").PLAN_TO_WRITE;
let ACTIVE_STUDENT: typeof import("./students").ACTIVE_STUDENT;
let sqlStudentReader: typeof import("./students").sqlStudentReader;
let reviewStepKeys: readonly string[];

before(async () => {
  Object.assign(process.env, testEnv);
  ({
    studentsListResponse,
    studentsBoardResponse,
    studentsWhere,
    like,
    NEEDS_ACTION,
    OPEN_CHANGE_REQUEST,
    WAITING_REVIEW,
    PLAN_TO_WRITE,
    ACTIVE_STUDENT,
    sqlStudentReader,
  } = await import("./students"));
  ({ reviewStepKeys } = await import("./evidence-review"));
});

let calls: unknown[];
let staff: { userId: number } | null;

// As the reader's SQL returns rows: dates already "YYYY-MM-DD", timestamps as Date.
const raw = (overrides: Record<string, unknown> = {}) => ({
  id: 13,
  name: "Aung",
  email: "aung@gmail.com",
  image: null,
  staffCreated: false,
  claimedAt: null,
  createdAt: new Date("2026-11-20T08:15:00.000Z"),
  stage: "consultation",
  stages: null,
  customAction: "Call about TOPIK",
  nextCheck: "2026-12-03",
  turn: "meetta",
  ownerId: 7,
  ownerName: "Hnin",
  onboardingDone: true,
  consultationDone: false,
  changePending: false,
  deactivated: false,
  routeId: "e7m",
  routeCode: "e7m",
  school: "Kyungpook National University",
  planStatus: "sent",
  startDate: "2027-03-01",
  contactChannel: "viber",
  ...overrides,
});

// The flat row the counts SQL returns ("group.key" aliases).
const rawCounts = {
  all: 12,
  "stage.consultation": 4, "stage.documents": 3, "stage.application": 1,
  "stage.visa": 1, "stage.arrival": 0, "stage.study": 1,
  "turn.all": 12, "turn.meetta": 5, "turn.student": 3, "turn.office": 1, "turn.noOne": 1, "turn.attention": 6,
  "route.e7m": 2, "route.root": 1, "route.caregiver": 3, "route.other": 6,
  plansToConfirm: 2,
  deadlineThisWeek: 4,
};
const counts: StudentCounts = {
  all: 12,
  stage: { consultation: 4, documents: 3, application: 1, visa: 1, arrival: 0, study: 1 },
  turn: { all: 12, meetta: 5, student: 3, office: 1, noOne: 1, attention: 6 },
  route: { e7m: 2, root: 1, caregiver: 3, other: 6 },
  plansToConfirm: 2,
  deadlineThisWeek: 4,
};
let countCalls: StudentFilter[];
let countKeys: (readonly string[])[];
let staffStageRows: unknown[];
let boardCalls: { filter: StudentFilter; limit: number }[];
/** A reader with the given list; counts and board answer the fixtures above. */
const readerWith = (list: StudentsReader["list"]): StudentsReader => ({
  list,
  async counts(filter, stageKeys) {
    countCalls.push(filter);
    countKeys.push(stageKeys);
    return { ...rawCounts, ...Object.fromEntries(stageKeys.filter((k) => k.startsWith("stage-")).map((k) => [`stage.${k}`, 2])) };
  },
  async staffStages() {
    return staffStageRows;
  },
  async board(filter, limit) {
    boardCalls.push({ filter, limit });
    return { rows: [raw()], total: 1, withoutJourney: 2 };
  },
});

const reader: StudentsReader = readerWith(
  async (query) => {
    calls.push(query);
    return {
      total: 12,
      rows: [
        raw(),
        raw({ id: 14, staffCreated: true }),
        raw({
          id: 15,
          staffCreated: true,
          claimedAt: new Date("2026-11-25T01:00:00.000Z"),
        }),
        raw({
          id: 16,
          stage: null,
          customAction: null,
          nextCheck: null,
          turn: null,
          ownerId: null,
          ownerName: null,
          routeId: null,
          routeCode: null,
          school: null,
          planStatus: null,
          startDate: null,
          contactChannel: null,
        }),
      ],
    };
  },
);

const get = (query: string) =>
  studentsListResponse(new URLSearchParams(query), {
    getStaff: async () => staff,
    reader,
  });

beforeEach(() => {
  calls = [];
  countCalls = [];
  countKeys = [];
  staffStageRows = [];
  boardCalls = [];
  staff = { userId: 1 };
});

test("non-staff get 401 JSON without reading students", async () => {
  staff = null;
  const response = await get("page=1");
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, []);
});

test("bad params are a 400 code without reading", async () => {
  for (const query of [
    "pageSize=7",
    "page=0",
    "page=abc",
    "turn=all",
    "turn=admin",
    `q=${"a".repeat(101)}`,
    "q=a%00b",
    "q=a%0Ab",
    "q=a%7Fb",
    "attention=0",
    "attention=true",
    "changes=0",
    "changes=true",
    "review=1",
    "review=submitted",
    "deactivated=0",
    "deactivated=true",
    "plans=0",
    "plans=true",
  ]) {
    const response = await get(query);
    assert.equal(response.status, 400, query);
    assert.deepEqual(await response.json(), { error: "invalid" });
  }
  assert.deepEqual(calls, []);
});

test("defaults to page 1 of 5 with no search or turn", async () => {
  const response = await get("");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, [
    {
      offset: 0,
      limit: 5,
      q: undefined,
      turn: undefined,
      attention: false,
      changes: false,
      review: false,
      owner: undefined,
    },
  ]);
  const body = studentsListSchema.parse(await response.json());
  assert.equal(body.page, 1);
  assert.equal(body.pageSize, 5);
  assert.equal(body.total, 12);
});

test("passes trimmed search, turn and page offset to the reader", async () => {
  await get("page=3&pageSize=5&q=%20%20Aung%20&turn=noOne");
  assert.deepEqual(calls, [
    {
      offset: 10,
      limit: 5,
      q: "Aung",
      turn: "noOne",
      attention: false,
      changes: false,
      review: false,
      owner: undefined,
    },
  ]);
  await get("q=%20%20");
  assert.equal((calls[1] as { q: unknown }).q, undefined);
});

test("rows carry sign-up state, journey fields and owner, nothing else", async () => {
  const body = studentsListSchema.parse(await (await get("")).json());
  const [app, unclaimed, claimed, noJourney] = body.rows;
  assert.deepEqual(app, {
    id: 13,
    name: "Aung",
    email: "aung@gmail.com",
    image: null,
    signUp: { state: "signedUp", at: "2026-11-20T08:15:00.000Z" },
    stage: "consultation",
    stageOrder: null,
    customAction: "Call about TOPIK",
    nextCheck: "2026-12-03",
    turn: "meetta",
    owner: { id: 7, name: "Hnin" },
    onboardingDone: true,
    consultationDone: false,
    changePending: false,
    deactivated: false,
    route: { id: "e7m", code: "e7m" },
    school: "Kyungpook National University",
    planStatus: "sent",
    startDate: "2027-03-01",
    contactChannel: "viber",
  });
  assert.deepEqual(unclaimed.signUp, { state: "notSignedUp", at: null });
  assert.deepEqual(claimed.signUp, {
    state: "signedUp",
    at: "2026-11-25T01:00:00.000Z",
  });
  assert.equal(noJourney.stage, null);
  assert.equal(noJourney.turn, null);
  assert.equal(noJourney.owner, null);
  assert.deepEqual(
    [noJourney.route, noJourney.school, noJourney.planStatus, noJourney.startDate, noJourney.contactChannel],
    [null, null, null, null, null],
  );
});

test("extra reader columns never reach the response", async () => {
  const strict = await studentsListResponse(new URLSearchParams(), {
    getStaff: async () => staff,
    reader: readerWith(async () => ({ total: 1, rows: [raw({ phone: "09123" })] })),
  });
  const body = (await strict.json()) as { rows: Record<string, unknown>[] };
  assert.equal("phone" in body.rows[0], false);
});

test("a page past the end returns the last page and its number", async () => {
  const pagedReader = readerWith(async (range) => {
    calls.push(range);
    const all = [raw({ id: 1 }), raw({ id: 2 }), raw({ id: 3 })];
    return {
      total: all.length,
      rows: all.slice(range.offset, range.offset + range.limit),
    };
  });
  const read = async (query: string) =>
    studentsListSchema.parse(
      await (
        await studentsListResponse(new URLSearchParams(query), {
          getStaff: async () => staff,
          reader: pagedReader,
        })
      ).json(),
    );
  const body = await read("page=9&pageSize=5");
  assert.equal(body.page, 1);
  assert.deepEqual(
    body.rows.map((row) => row.id),
    [1, 2, 3],
  );
  assert.equal((await read("page=9&pageSize=10")).page, 1);
  calls = [];
  const second = await read("page=2&pageSize=5");
  assert.equal(second.page, 1);
  assert.equal(calls.length, 2);
});

test("no matches stay on page 1 with empty rows", async () => {
  const empty = await studentsListResponse(
    new URLSearchParams("page=4&q=zzz"),
    {
      getStaff: async () => staff,
      reader: readerWith(async () => ({ total: 0, rows: [] })),
    },
  );
  const body = studentsListSchema.parse(await empty.json());
  assert.deepEqual([body.page, body.total, body.rows], [1, 0, []]);
});

test("only https Google profile images reach the response", async () => {
  const google = "https://lh3.googleusercontent.com/a/photo=s96-c";
  const images = [
    "https://evil.example/x.png",
    "http://lh3.googleusercontent.com/a/photo",
    "https://googleusercontent.com.evil.example/x.png",
    "not a url",
    google,
  ];
  const response = await studentsListResponse(
    new URLSearchParams("pageSize=10"),
    {
      getStaff: async () => staff,
      reader: readerWith(async () => ({
        total: images.length,
        rows: images.map((image, id) => raw({ id, image })),
      })),
    },
  );
  const body = studentsListSchema.parse(await response.json());
  assert.deepEqual(
    body.rows.map((row) => row.image),
    [null, null, null, null, google],
  );
});

test("search text matches literally: LIKE wildcards and backslash are escaped", () => {
  assert.equal(like("50%_a\\b"), "%50\\%\\_a\\\\b%");
});

test("attention=1 asks the reader for students needing a next action", async () => {
  await get("attention=1&turn=meetta");
  assert.deepEqual(calls, [
    {
      offset: 0,
      limit: 5,
      q: undefined,
      turn: "meetta",
      attention: true,
      changes: false,
      review: false,
      owner: undefined,
    },
  ]);
});

test("changes=1 asks the reader for students with a pending change request", async () => {
  await get("changes=1");
  assert.deepEqual(calls, [
    {
      offset: 0,
      limit: 5,
      q: undefined,
      turn: undefined,
      attention: false,
      changes: true,
      review: false,
      owner: undefined,
    },
  ]);
});

test("review=waiting asks the reader for students with a document to review", async () => {
  await get("review=waiting");
  assert.deepEqual(calls, [
    {
      offset: 0,
      limit: 5,
      q: undefined,
      turn: undefined,
      attention: false,
      changes: false,
      review: true,
      owner: undefined,
    },
  ]);
});

test("review SQL: a step of the active checklist whose latest attempt is submitted; any submitted attempt on a Legalized stage (08.4)", () => {
  const text = WAITING_REVIEW.sql.replace(/\s+/g, " ");
  assert.match(text, /ct\.checklist_id = j\.active_checklist_id/);
  // Only steps staff can open on a review page count.
  assert.match(text, /s\.step_key IN \(\?(,\?)*\)/);
  // 35.4: or a staff-added upload step (key outside PROTECTED_KEYS).
  assert.match(text, /OR \(s\.kind = 'upload' AND s\.step_key <> ALL\(\?::text\[\]\)\)/);
  assert.deepEqual(WAITING_REVIEW.values, [...reviewStepKeys, Object.keys(PROTECTED_KEYS), "legalized-papers:stage-%"]);
  assert.match(text, /a\.status = 'submitted'/);
  assert.match(
    text,
    /\(s\.step_key LIKE \? OR a\.attempt = \(SELECT max\(b\.attempt\) FROM submission b WHERE b\.task_step_id = s\.id\)\)/,
  );
});

test("changes SQL is a pending request on the active journey", () => {
  assert.match(
    OPEN_CHANGE_REQUEST.sql,
    /route_change_requests rc WHERE rc\.journey_id = j\.id AND rc\.status = 'pending'/,
  );
});

test("attention SQL treats a blank or whitespace-only action as missing", () => {
  assert.match(
    NEEDS_ACTION.sql,
    /NULLIF\(btrim\(j\.custom_action\), ''\) IS NULL/,
  );
});

// 15.3 Mine and Unassigned.
test("owner=me filters on the session's id, never a client id (super admins too)", async () => {
  staff = { userId: 42 };
  await get("owner=me&ownerId=7");
  // The guard passes the same { userId } for a super admin; nothing widens Mine for them.
  staff = { userId: 1 };
  await get("owner=me&page=2");
  assert.deepEqual(
    calls.map((call) => (call as { owner: unknown }).owner),
    [42, 1],
  );
});

test("owner=none asks for unassigned; no owner param is everyone", async () => {
  await get("owner=none&turn=noOne&q=kim");
  await get("");
  assert.deepEqual(
    calls.map((call) => (call as { owner: unknown }).owner),
    ["none", undefined],
  );
  assert.equal((calls[0] as { turn: unknown }).turn, "noOne");
});

test("any other owner value is a 400 without reading", async () => {
  for (const query of ["owner=all", "owner=ME", "owner=", "owner=7", "owner=mine"]) {
    const response = await get(query);
    assert.equal(response.status, 400, query);
  }
  assert.deepEqual(calls, []);
});

// 16.2 Deactivated filter: only deactivated students (both kinds), each flagged for the badge.
test("deactivated=1 asks the reader for deactivated students only; without it the range has no flag", async () => {
  await get("deactivated=1&q=kim");
  await get("");
  assert.equal((calls[0] as { deactivated?: unknown }).deactivated, true);
  assert.equal((calls[0] as { q: unknown }).q, "kim");
  assert.equal("deactivated" in (calls[1] as object), false);
});

test("rows carry the deactivated flag from the reader", async () => {
  const response = await studentsListResponse(new URLSearchParams("deactivated=1"), {
    getStaff: async () => staff,
    reader: readerWith(async () => ({ total: 1, rows: [raw({ deactivated: true })] })),
  });
  const body = studentsListSchema.parse(await response.json());
  assert.equal(body.rows[0].deactivated, true);
  assert.equal(body.total, 1);
});

test("list SQL: the default keeps deactivated students out; the filter keeps only them", async () => {
  const texts: string[] = [];
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      texts.push(Prisma.sql(strings, ...values).sql.replace(/\s+/g, " "));
      return texts.length % 2 === 0 ? [{ total: 0 }] : [];
    },
  } as unknown as Parameters<typeof sqlStudentReader>[0];
  const range = { offset: 0, limit: 5, q: undefined, turn: undefined, attention: false, changes: false, review: false, owner: undefined };
  await sqlStudentReader(client).list(range);
  await sqlStudentReader(client).list({ ...range, deactivated: true });
  const [listDefault, countDefault, listOff, countOff] = texts;
  for (const text of [listDefault, countDefault]) assert.match(text, /u\."deactivatedAt" IS NULL/);
  for (const text of [listOff, countOff]) {
    assert.match(text, /u\."deactivatedAt" IS NOT NULL/);
    assert.doesNotMatch(text, /u\."deactivatedAt" IS NULL/);
  }
  assert.match(listDefault, /u\."deactivatedAt" IS NOT NULL AS deactivated/);
});

// 20.1 Plans tile: plans to write or open change requests.
test("plans=1 asks the reader for plans to write or open change requests; without it the range has no flag", async () => {
  await get("plans=1&owner=me");
  await get("");
  assert.equal((calls[0] as { plans?: unknown }).plans, true);
  assert.equal((calls[0] as { owner: unknown }).owner, 1);
  assert.equal("plans" in (calls[1] as object), false);
});

test("plan-to-write SQL: an active journey with a completed consultation and no plan row", () => {
  const text = PLAN_TO_WRITE.sql.replace(/\s+/g, " ");
  assert.match(text, /j\.id IS NOT NULL/);
  assert.match(text, /EXISTS \(SELECT 1 FROM booking b WHERE b\.journey_id = j\.id AND b\.status = 'completed' AND b\.purpose = 'consultation'\)/);
  assert.match(text, /NOT EXISTS \(SELECT 1 FROM student_plans sp WHERE sp\.journey_id = j\.id\)/);
});

test("ACTIVE_STUDENT is 16's deactivated filter", () => {
  assert.equal(ACTIVE_STUDENT.sql, 'u."deactivatedAt" IS NULL');
});

test("list SQL with plans: plan to write OR a pending change request, active students only", async () => {
  const texts: string[] = [];
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      texts.push(Prisma.sql(strings, ...values).sql.replace(/\s+/g, " "));
      return texts.length % 2 === 0 ? [{ total: 0 }] : [];
    },
  } as unknown as Parameters<typeof sqlStudentReader>[0];
  await sqlStudentReader(client).list({
    offset: 0, limit: 5, q: undefined, turn: undefined, attention: false, changes: false, review: false, owner: undefined, plans: true,
  });
  const plan = PLAN_TO_WRITE.sql.replace(/\s+/g, " ");
  for (const text of texts) {
    assert.ok(text.includes(`AND (${plan} OR EXISTS (SELECT 1 FROM route_change_requests rc WHERE rc.journey_id = j.id AND rc.status = 'pending'))`), text);
    assert.match(text, /u\."deactivatedAt" IS NULL/);
  }
});

// 23.1 Board and List: route, confirm and deadline filters, counts, the board read, wider search.
const sqlClient = () => {
  const texts: string[] = [];
  const values: unknown[][] = [];
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...args: unknown[]) => {
      const query = Prisma.sql(strings, ...args);
      texts.push(query.sql.replace(/\s+/g, " "));
      values.push(query.values);
      return [{ total: 0, withoutJourney: 0 }];
    },
  } as unknown as Parameters<typeof sqlStudentReader>[0];
  return { client, texts, values };
};
const flat = (sql: Prisma.Sql) => sql.sql.replace(/\s+/g, " ").trim();

test("23.1 bad route, confirm or deadline values are a 400 without reading (list and board)", async () => {
  for (const query of [
    "route=E7M", "route=care", "route=care_ba", "route=", "route=all",
    "confirm=0", "confirm=true", "deadline=1", "deadline=today", "deadline=",
  ]) {
    const list = await get(query);
    assert.equal(list.status, 400, query);
    const board = await studentsBoardResponse(new URLSearchParams(query), {
      getStaff: async () => staff,
      reader,
    });
    assert.equal(board.status, 400, query);
  }
  assert.deepEqual([calls, countCalls, boardCalls], [[], [], []]);
});

test("23.1 route, confirm and deadline reach the reader; without them the range has no such keys", async () => {
  await get("route=caregiver&confirm=1&deadline=week&turn=student");
  const [range] = calls as Record<string, unknown>[];
  assert.deepEqual(
    [range.route, range.confirm, range.deadline, range.turn],
    ["caregiver", true, true, "student"],
  );
  calls = [];
  await get("");
  for (const key of ["route", "confirm", "deadline"]) {
    assert.equal(key in (calls[0] as object), false, key);
  }
});

test("23.1 the list response carries counts, read with the list's own filter (owner=me is the session)", async () => {
  staff = { userId: 42 };
  const response = await get("page=2&q=kim&route=root&owner=me&attention=1");
  const body = studentsListSchema.parse(await response.json());
  assert.deepEqual(body.counts, counts);
  assert.equal(countCalls.length, 1);
  const { offset, limit, ...filter } = calls[0] as Record<string, unknown>;
  assert.deepEqual([offset, limit], [5, 5]);
  assert.deepEqual(countCalls[0], filter);
  assert.equal(countCalls[0].owner, 42);
});

test("23.1 board: non-staff get 401 JSON without reading", async () => {
  staff = null;
  const response = await studentsBoardResponse(new URLSearchParams(), {
    getStaff: async () => staff,
    reader,
  });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.deepEqual([calls, countCalls, boardCalls], [[], [], []]);
});

test("23.1 board: rows, total, withoutJourney and counts; page and pageSize ignored; asks for one row over the cap", async () => {
  staff = { userId: 42 };
  const response = await studentsBoardResponse(
    new URLSearchParams("page=3&pageSize=25&q=kim&owner=me&deadline=week"),
    { getStaff: async () => staff, reader },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = studentsBoardSchema.parse(await response.json());
  assert.deepEqual(
    [body.rows.map((row) => row.id), body.total, body.truncated, body.withoutJourney],
    [[13], 1, false, 2],
  );
  assert.deepEqual(body.counts, counts);
  assert.equal(calls.length, 0);
  assert.equal(boardCalls.length, 1);
  assert.equal(boardCalls[0].limit, 501);
  assert.deepEqual(boardCalls[0].filter, countCalls[0]);
  assert.deepEqual(
    [boardCalls[0].filter.q, boardCalls[0].filter.owner, boardCalls[0].filter.deadline],
    ["kim", 42, true],
  );
  assert.equal("offset" in boardCalls[0].filter, false);
});

test("23.1 board: over 500 matching students returns the first 500 and truncated", async () => {
  const response = await studentsBoardResponse(new URLSearchParams(), {
    getStaff: async () => staff,
    reader: {
      ...reader,
      board: async () => ({
        rows: Array.from({ length: 501 }, (_, id) => raw({ id })),
        total: 730,
        withoutJourney: 0,
      }),
    },
  });
  const body = studentsBoardSchema.parse(await response.json());
  assert.deepEqual([body.rows.length, body.rows.at(-1)?.id, body.total, body.truncated], [500, 499, 730, true]);
});

test("23.1 search also matches the active journey's phone and NRC, escaped like name and email", () => {
  const where = studentsWhere({ q: "09_5%" });
  assert.match(
    flat(where),
    /AND \(u\.name ILIKE \? OR u\.email ILIKE \? OR j\.phone ILIKE \? OR j\.nrc ILIKE \?\)/,
  );
  assert.deepEqual(where.values, Array(4).fill("%09\\_5\\%%"));
});

test("23.1 route SQL: plan route ids; caregiver is care and care_ba; other is any other route or none", () => {
  const routeOf = (route: StudentFilter["route"]) => studentsWhere({ route });
  assert.match(flat(routeOf("e7m")), /AND p\.route_id IN \(\?\)/);
  assert.deepEqual(routeOf("e7m").values, ["e7m"]);
  assert.deepEqual(routeOf("root").values, ["root"]);
  assert.deepEqual(routeOf("caregiver").values, ["care", "care_ba"]);
  assert.match(flat(routeOf("other")), /AND \(p\.route_id IS NULL OR p\.route_id NOT IN \(\?,\?,\?,\?\)\)/);
  assert.deepEqual(routeOf("other").values, ["e7m", "root", "care", "care_ba"]);
});

test("23.1 confirm SQL is a sent plan; deadline SQL is next check from the Yangon today through today + 6", () => {
  assert.match(flat(studentsWhere({ confirm: true })), /AND p\.status = 'sent'/);
  assert.match(
    flat(studentsWhere({ deadline: true })),
    /AND j\.next_check BETWEEN \(now\(\) AT TIME ZONE 'Asia\/Yangon'\)::date AND \(now\(\) AT TIME ZONE 'Asia\/Yangon'\)::date \+ 6/,
  );
});

test("23.1 the FROM joins the active journey's plan and its route", async () => {
  const { client, texts } = sqlClient();
  await sqlStudentReader(client).list({ offset: 0, limit: 5, q: undefined, turn: undefined, attention: false, changes: false, review: false, owner: undefined });
  for (const text of texts) {
    assert.match(text, /LEFT JOIN student_plans p ON p\.journey_id = j\.id LEFT JOIN routes r ON r\.id = p\.route_id/);
  }
  assert.match(texts[0], /r\.id AS "routeId", r\.code AS "routeCode"/);
  assert.match(texts[0], /NULLIF\(btrim\(p\.university\), ''\) AS school/);
  assert.match(texts[0], /p\.status::text AS "planStatus"/);
  assert.match(texts[0], /to_char\(j\.start_date, 'YYYY-MM-DD'\) AS "startDate"/);
  assert.match(texts[0], /NULLIF\(btrim\(j\.contact_channel\), ''\) AS "contactChannel"/);
});

test("23.1 board SQL: active-journey students only, newest first, limited; totals split by journey", async () => {
  const { client, texts } = sqlClient();
  const filter: StudentFilter = { q: "kim", route: "root" };
  await sqlStudentReader(client).board(filter, 501);
  const [rows, totals] = texts;
  const where = flat(studentsWhere(filter));
  assert.ok(rows.includes(`WHERE ${where} AND j.id IS NOT NULL ORDER BY u."createdAt" DESC, u.id DESC LIMIT ?`), rows);
  assert.ok(totals.includes(`count(*) FILTER (WHERE j.id IS NOT NULL)::int AS total`), totals);
  assert.ok(totals.includes(`count(*) FILTER (WHERE j.id IS NULL)::int AS "withoutJourney"`), totals);
  assert.ok(totals.includes(`WHERE ${where}`), totals);
});

// The counts rule: each number is the list's WHERE with only its own group replaced.
test("23.1 counts SQL: every count is the list filter with its own group swapped, nothing else", async () => {
  const filter: StudentFilter = {
    q: "kim", turn: "meetta", attention: true, changes: true, review: true, plans: true,
    owner: 7, route: "root", confirm: true, deadline: true,
  };
  const { client, texts } = sqlClient();
  await sqlStudentReader(client).counts(filter, ["consultation", "documents", "application", "visa", "arrival", "study"]);
  assert.equal(texts.length, 1);
  const text = texts[0];
  const expect = (alias: string, where: Prisma.Sql) =>
    assert.ok(text.includes(`count(*) FILTER (WHERE ${flat(where)})::int AS "${alias}"`), alias);
  const status = { turn: undefined, attention: false };
  expect("all", studentsWhere({ ...filter, route: undefined }));
  expect("turn.all", studentsWhere({ ...filter, ...status }));
  for (const turn of ["meetta", "student", "office", "noOne"] as const) {
    expect(`turn.${turn}`, studentsWhere({ ...filter, ...status, turn }));
  }
  expect("turn.attention", studentsWhere({ ...filter, ...status, attention: true }));
  for (const route of ["e7m", "root", "caregiver", "other"] as const) {
    expect(`route.${route}`, studentsWhere({ ...filter, route }));
  }
  expect("plansToConfirm", studentsWhere({ ...filter, confirm: true }));
  expect("deadlineThisWeek", studentsWhere({ ...filter, deadline: true }));
  // Board columns: the full filter, per active-journey stage.
  for (const stage of ["consultation", "documents", "application", "visa", "arrival", "study"]) {
    assert.ok(
      text.includes(`count(*) FILTER (WHERE ${flat(studentsWhere(filter))} AND COALESCE(j.current_stage_key, j.current_stage::text) = ?)::int AS "stage.${stage}"`),
      stage,
    );
  }
  assert.equal(text.match(/ AS "/g)?.length, 19);
});

test("23.1 a toggled-off group is really off: confirm, deadline and route absent leave no clause", () => {
  const text = flat(studentsWhere({}));
  assert.doesNotMatch(text, /p\.route_id|p\.status|next_check BETWEEN/);
});

test("35.5 list and board: effective stage and the student's stage order; response stages add every staff stage after its host; counts per staff stage", async () => {
  const builtIn = (key: string) => ({ key, title: null, icon: null });
  const lang = { key: "stage-lang", title: { en: "Language course", mm: "" }, icon: "book-open" };
  const order = [builtIn("consultation"), builtIn("documents"), lang, builtIn("application"), builtIn("visa"), builtIn("study"), builtIn("arrival")];
  staffStageRows = [
    { key: "stage-lang", stages: order },
    // A key missing from its (newest) checklist's valid list is dropped.
    { key: "stage-gone", stages: null },
  ];
  const row = raw({ stage: "stage-lang", stages: order });
  const staffReader = {
    ...readerWith(async () => ({ total: 1, rows: [row] })),
    board: async () => ({ rows: [row], total: 1, withoutJourney: 0 }),
  };
  for (const read of [studentsListResponse, studentsBoardResponse]) {
    countKeys = [];
    const body = await (await read(new URLSearchParams(), { getStaff: async () => staff, reader: staffReader })).json();
    const parsed = (read === studentsListResponse ? studentsListSchema : studentsBoardSchema).parse(body);
    assert.equal(parsed.rows[0].stage, "stage-lang");
    assert.deepEqual(parsed.rows[0].stageOrder, order.map((s) => s.key));
    assert.deepEqual(parsed.stages, [builtIn("consultation"), builtIn("documents"), lang, builtIn("application"), builtIn("visa"), builtIn("arrival"), builtIn("study")]);
    assert.deepEqual(countKeys, [["consultation", "documents", "stage-lang", "application", "visa", "arrival", "study"]]);
    assert.equal(parsed.counts.stage["stage-lang"], 2);
  }
});

test("35.5 counts SQL: a staff stage key is a bound value and never an identifier; its column maps back to stage.<key>", async () => {
  const key = `stage-${"a".repeat(54)}`;
  const texts: string[] = [];
  const values: unknown[][] = [];
  const client = {
    $queryRaw: async (strings: TemplateStringsArray, ...args: unknown[]) => {
      const query = Prisma.sql(strings, ...args);
      texts.push(query.sql);
      values.push(query.values);
      return [{ all: 1, "stage.consultation": 1, "stage.#1": 3 }];
    },
  } as unknown as Parameters<typeof sqlStudentReader>[0];
  const row = await sqlStudentReader(client).counts({}, ["consultation", key]);
  assert.deepEqual(row, { all: 1, "stage.consultation": 1, [`stage.${key}`]: 3 });
  assert.equal(texts[0].includes(key), false);
  assert.ok(values[0].includes(key));
  assert.ok(texts[0].includes('AS "stage.#1"'));
});
