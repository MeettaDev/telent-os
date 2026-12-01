import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ConfirmResult } from "./plan-confirmation";

let mod: typeof import("./confirm-plan-endpoint");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./confirm-plan-endpoint");
});

// ---- POST /api/internal/consultation/confirm-plan ----

const TOKEN = "k".repeat(43);
let confirmed: unknown[];
let answer: () => Promise<ConfirmResult>;
let logLines: string[];
let infoLines: string[];

const post = (
  body: unknown,
  auth: string | null = `Bearer ${TOKEN}`,
  token: string | undefined = TOKEN,
) =>
  mod.confirmPlanResponse(
    new Request("http://admin.test/api/internal/consultation/confirm-plan", {
      method: "POST",
      headers: auth === null ? {} : { Authorization: auth },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    {
      token,
      confirm: async (i) => {
        confirmed.push(i);
        return answer();
      },
      log: (line) => void infoLines.push(line),
      logError: (line, error) => void logLines.push(`${line} ${String(error)}`),
    },
  );
const body = { journeyId: "journey-1", expectedPlanVersion: 2, studentId: 42 };
const read = async (res: Response) => ({
  status: res.status,
  cache: res.headers.get("Cache-Control"),
  body: await res.json(),
});

beforeEach(() => {
  confirmed = [];
  logLines = [];
  infoLines = [];
  answer = async () => ({
    ok: true,
    created: true,
    checklistId: "c-1",
    planVersion: 2,
    templateRevision: 6,
  });
});

test("confirm-plan route: confirms as the student and returns the checklist", async () => {
  assert.deepEqual(await read(await post(body)), {
    status: 200,
    cache: "no-store",
    body: { checklistId: "c-1", planVersion: 2, templateRevision: 6 },
  });
  assert.deepEqual(confirmed, [
    { ...body, method: "student_acceptance", confirmerId: 42 },
  ]);
});

test("confirm-plan route: a missing or wrong token is 401 before the body is read", async () => {
  for (const auth of [
    null,
    "",
    `Bearer ${TOKEN}x`,
    `Bearer ${"j".repeat(43)}`,
    "Bearer short",
    TOKEN,
    `Basic ${TOKEN}`,
    `bearer  ${TOKEN}`,
  ]) {
    assert.deepEqual(
      await read(await post("not json", auth)),
      { status: 401, cache: "no-store", body: { code: "UNAUTHORIZED" } },
      String(auth),
    );
  }
  assert.deepEqual(confirmed, []);
});

test("confirm-plan route: without a configured token every call is 503", async () => {
  assert.deepEqual(await read(await post(body, "Bearer ", "")), {
    status: 503,
    cache: "no-store",
    body: { code: "UNAVAILABLE" },
  });
  assert.deepEqual(confirmed, []);
});

test("confirm-plan route: a body that fails validation is 400 INVALID_REQUEST", async () => {
  for (const bad of [
    "{",
    "null",
    { ...body, studentId: "42" },
    { ...body, expectedPlanVersion: 0 },
    { ...body, journeyId: "" },
    { ...body, extra: 1 },
    { journeyId: "journey-1", studentId: 42 },
    { ...body, studentId: 2147483648 },
  ]) {
    assert.deepEqual(
      await read(await post(bad)),
      { status: 400, cache: "no-store", body: { code: "INVALID_REQUEST" } },
      JSON.stringify(bad),
    );
  }
  assert.deepEqual(confirmed, []);
});

test("confirm-plan route: refusal codes map to 404 and 409", async () => {
  const codes = {
    NOT_FOUND: 404,
    STALE_PLAN: 409,
    PLAN_NOT_SENT: 409,
    CHANGE_PENDING: 409,
    BOOKING_INCOMPLETE: 409,
    OFFERING_UNAVAILABLE: 409,
  } as const;
  for (const [code, status] of Object.entries(codes)) {
    answer = async () => ({ ok: false, code: code as keyof typeof codes });
    assert.deepEqual(await read(await post(body)), {
      status,
      cache: "no-store",
      body: { code },
    });
  }
});

test("confirm-plan route: a failure is a retryable 503 and the log has neither token nor body", async () => {
  answer = async () => {
    throw new Error("connection reset");
  };
  assert.deepEqual(await read(await post(body)), {
    status: 503,
    cache: "no-store",
    body: { code: "UNAVAILABLE" },
  });
  assert.equal(logLines.length, 1);
  assert.doesNotMatch(logLines[0], new RegExp(TOKEN));
  assert.match(logLines[0], /journey=journey-1 version=2/);
});

test("confirm-plan route: a new confirmation logs ids only, never the token, headers or body", async () => {
  await post({ ...body, journeyId: "journey-1" });
  assert.deepEqual(infoLines, [
    "plan.confirmed journey=journey-1 version=2 checklist=c-1 student=42 method=student_acceptance",
  ]);
  answer = async () => ({
    ok: true,
    created: false,
    checklistId: "c-1",
    planVersion: 2,
    templateRevision: 6,
  });
  await post(body);
  assert.equal(infoLines.length, 1, "a replay is not logged again");
  answer = async () => ({ ok: false, code: "STALE_PLAN" });
  await post(body);
  assert.equal(infoLines.length, 1);
  assert.doesNotMatch(
    infoLines.join("\n"),
    /Bearer|Authorization|expectedPlanVersion|kkkk/,
  );
});
