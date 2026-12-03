import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatAccessError, createTokenProvider, loadChatToken, newMessageId, onAccessDenied } from "./stream-client";

const ok = { apiKey: "key", userId: "1", token: "jwt", expiresAt: "2026-12-03T10:00:00.000Z" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function run(responses: (Response | Error)[], isCurrent = () => true) {
  const waits: number[] = [];
  let calls = 0;
  const promise = loadChatToken({
    fetch: async () => {
      const next = responses[Math.min(calls++, responses.length - 1)];
      if (next instanceof Error) throw next;
      return next.clone();
    },
    sleep: async (ms) => void waits.push(ms),
    isCurrent,
  });
  return { promise, waits, calls: () => calls };
}

test("returns the parsed token", async () => {
  const { promise, waits } = run([json(200, ok)]);
  assert.deepEqual(await promise, ok);
  assert.deepEqual(waits, []);
});

for (const status of [401, 403]) {
  test(`${status} stops at once with a typed error, no retry`, async () => {
    const { promise, calls, waits } = run([json(status, { error: "x" })]);
    await assert.rejects(promise, (error) => error instanceof ChatAccessError && error.status === status);
    assert.equal(calls(), 1);
    assert.deepEqual(waits, []);
  });
}

test("503 and network errors back off and retry until a token arrives", async () => {
  const { promise, waits } = run([json(503, {}), new TypeError("offline"), json(503, {}), json(200, ok)]);
  assert.deepEqual(await promise, ok);
  assert.deepEqual(waits, [1000, 2000, 4000]);
});

test("the backoff is capped at 30 s", async () => {
  const { promise, waits } = run([...Array.from({ length: 8 }, () => json(503, {})), json(200, ok)]);
  await promise;
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
});

test("a 500 or a malformed body is not retried", async () => {
  await assert.rejects(run([json(500, {})]).promise);
  await assert.rejects(run([json(200, { token: 1 })]).promise);
});

test("stops retrying once signed out or switched (no longer current)", async () => {
  let current = true;
  const { promise, calls } = run([json(503, {})], () => {
    const was = current;
    current = false;
    return was;
  });
  await assert.rejects(promise, (error) => error instanceof ChatAccessError && error.status === 401);
  assert.equal(calls(), 1);
});

test("newMessageId is <userId>-<uuid> and unique", () => {
  const a = newMessageId("12");
  assert.match(a, /^12-[0-9a-f-]{36}$/);
  assert.notEqual(a, newMessageId("12"));
});

// The provider Stream calls for the first token and every refresh.
function provider(results: (string | ChatAccessError)[]) {
  let current = true;
  let loads = 0;
  const denied: ChatAccessError[] = [];
  const next = createTokenProvider({
    initial: "first",
    userId: "1",
    isCurrent: () => current,
    load: async () => {
      loads += 1;
      const result = results.shift();
      if (result instanceof ChatAccessError) throw result;
      return { ...ok, token: result ?? "x" };
    },
    onDenied: (error) => {
      denied.push(error);
      current = false; // what disconnectStaffChat does
    },
  });
  return { next, denied, loads: () => loads };
}

test("provider: hands out the first token, then fetches a fresh one per refresh", async () => {
  const p = provider(["second"]);
  assert.equal(await p.next(), "first");
  assert.equal(await p.next(), "second");
  assert.equal(p.loads(), 1);
});

for (const status of [401, 403] as const) {
  test(`provider: a ${status} on refresh reports access denied once and makes no further token calls`, async () => {
    const p = provider([new ChatAccessError(status)]);
    await p.next();
    await assert.rejects(p.next(), (error) => error instanceof ChatAccessError && error.status === status);
    assert.deepEqual(p.denied.map((error) => error.status), [status]);
    await assert.rejects(p.next(), ChatAccessError);
    await assert.rejects(p.next(), ChatAccessError);
    assert.equal(p.loads(), 1);
    assert.equal(p.denied.length, 1);
  });
}

test("provider: a token for another account is refused like a 401", async () => {
  const p = createTokenProvider({
    initial: "first",
    userId: "1",
    isCurrent: () => true,
    load: async () => ({ ...ok, userId: "2" }),
    onDenied: () => {},
  });
  await p();
  await assert.rejects(p(), (error) => error instanceof ChatAccessError && error.status === 401);
});

test("onAccessDenied returns an unsubscribe", () => {
  const seen: number[] = [];
  const off = onAccessDenied((error) => void seen.push(error.status));
  assert.equal(typeof off, "function");
  off();
});
