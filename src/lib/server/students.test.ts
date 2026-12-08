import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { studentsListSchema } from "@/features/students/types/list";
import { testEnv } from "./auth-test-utils";
import { Prisma } from "./generated/prisma/client";
import type { StudentReader } from "./students";

let studentsListResponse: typeof import("./students").studentsListResponse;
let like: typeof import("./students").like;
let NEEDS_ACTION: typeof import("./students").NEEDS_ACTION;
let OPEN_CHANGE_REQUEST: typeof import("./students").OPEN_CHANGE_REQUEST;
let WAITING_REVIEW: typeof import("./students").WAITING_REVIEW;
let studentsSummaryResponse: typeof import("./students").studentsSummaryResponse;
let sqlStudentReader: typeof import("./students").sqlStudentReader;
let reviewStepKeys: readonly string[];

before(async () => {
  Object.assign(process.env, testEnv);
  ({
    studentsListResponse,
    like,
    studentsSummaryResponse,
    NEEDS_ACTION,
    OPEN_CHANGE_REQUEST,
    WAITING_REVIEW,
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
  customAction: "Call about TOPIK",
  nextCheck: "2026-12-03",
  turn: "meetta",
  ownerId: 7,
  ownerName: "Hnin",
  onboardingDone: true,
  consultationDone: false,
  changePending: false,
  deactivated: false,
  ...overrides,
});

const reader: StudentReader = {
  async list(query) {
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
        }),
      ],
    };
  },
};

const get = (query: string) =>
  studentsListResponse(new URLSearchParams(query), {
    getStaff: async () => staff,
    reader,
  });

beforeEach(() => {
  calls = [];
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
    customAction: "Call about TOPIK",
    nextCheck: "2026-12-03",
    turn: "meetta",
    owner: { id: 7, name: "Hnin" },
    onboardingDone: true,
    consultationDone: false,
    changePending: false,
    deactivated: false,
  });
  assert.deepEqual(unclaimed.signUp, { state: "notSignedUp", at: null });
  assert.deepEqual(claimed.signUp, {
    state: "signedUp",
    at: "2026-11-25T01:00:00.000Z",
  });
  assert.equal(noJourney.stage, null);
  assert.equal(noJourney.turn, null);
  assert.equal(noJourney.owner, null);
});

test("extra reader columns never reach the response", async () => {
  const strict = await studentsListResponse(new URLSearchParams(), {
    getStaff: async () => staff,
    reader: {
      list: async () => ({ total: 1, rows: [raw({ phone: "09123" })] }),
    },
  });
  const body = (await strict.json()) as { rows: Record<string, unknown>[] };
  assert.equal("phone" in body.rows[0], false);
});

test("a page past the end returns the last page and its number", async () => {
  const pagedReader: StudentReader = {
    async list(range) {
      calls.push(range);
      const all = [raw({ id: 1 }), raw({ id: 2 }), raw({ id: 3 })];
      return {
        total: all.length,
        rows: all.slice(range.offset, range.offset + range.limit),
      };
    },
  };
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
      reader: { list: async () => ({ total: 0, rows: [] }) },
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
      reader: {
        list: async () => ({
          total: images.length,
          rows: images.map((image, id) => raw({ id, image })),
        }),
      },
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

const summary = () =>
  studentsSummaryResponse({ getStaff: async () => staff, reader });

test("summary: non-staff get 401 JSON without reading", async () => {
  staff = null;
  const response = await summary();
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls, []);
});

test("summary: noNextAction is the total of the attention=1 list", async () => {
  const response = await summary();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), {
    noNextAction: 12,
    changeRequests: 12,
    documentsToReview: 12,
  });
  // The same reader filters as the list links, so the tiles and the lists always agree.
  assert.deepEqual(calls, [
    {
      offset: 0,
      limit: 0,
      q: undefined,
      turn: undefined,
      attention: true,
      changes: false,
      review: false,
      owner: undefined,
    },
    {
      offset: 0,
      limit: 0,
      q: undefined,
      turn: undefined,
      attention: false,
      changes: true,
      review: false,
      owner: undefined,
    },
    {
      offset: 0,
      limit: 0,
      q: undefined,
      turn: undefined,
      attention: false,
      changes: false,
      review: true,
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

test("summary: the Change requests tile equals the total of /students?changes=1", async () => {
  // A reader whose totals depend on the filter, as the SQL's do.
  const byFilter: StudentReader = {
    async list({ attention, changes, review }) {
      return {
        rows: [],
        total: review ? 2 : changes ? 3 : attention ? 12 : 40,
      };
    },
  };
  const tile = await (
    await studentsSummaryResponse({
      getStaff: async () => staff,
      reader: byFilter,
    })
  ).json();
  const list = studentsListSchema.parse(
    await (
      await studentsListResponse(new URLSearchParams("changes=1"), {
        getStaff: async () => staff,
        reader: byFilter,
      })
    ).json(),
  );
  assert.equal(tile.changeRequests, list.total);
  assert.equal(tile.changeRequests, 3);
  assert.equal(tile.noNextAction, 12);
  assert.equal(tile.documentsToReview, 2);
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
  assert.deepEqual(WAITING_REVIEW.values, [...reviewStepKeys, "legalized-papers:stage-%"]);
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
    reader: { list: async () => ({ total: 1, rows: [raw({ deactivated: true })] }) },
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
