import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

// The Stream error predicates every chat path shares. The node-sdk calls themselves are checked live.
let mod: typeof import("./stream-gateway");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./stream-gateway");
});

const err = (fields: Record<string, unknown>, message = "x") => Object.assign(new Error(message), fields);

test("isNotFound: Stream's HTTP 404 (metadata.responseCode) or its code 16; anything else is a real failure", () => {
  assert.equal(mod.isNotFound(err({ metadata: { responseCode: 404 } })), true);
  assert.equal(mod.isNotFound(err({ code: 16, metadata: { responseCode: 400 } })), true);
  assert.equal(mod.isNotFound(err({ code: 4, metadata: { responseCode: 400 } })), false);
  assert.equal(mod.isNotFound(err({ metadata: { responseCode: 500 } })), false);
  // node-sdk errors carry no `status`.
  assert.equal(mod.isNotFound(err({ status: 404 })), false);
  assert.equal(mod.isNotFound(new Error("network")), false);
  assert.equal(mod.isNotFound(null), false);
});

test("isFrozen: a Stream error (numeric code) naming the frozen channel; same rule as meetta-v3", () => {
  assert.equal(mod.isFrozen(err({ code: 17 }, "SendMessage failed: channel is frozen")), true);
  assert.equal(mod.isFrozen(err({ code: 17 }, "not allowed")), false);
  assert.equal(mod.isFrozen(new Error("frozen")), false);
  assert.equal(mod.isFrozen(null), false);
});

test("isDuplicateId: code 4 with 'already exists' only", () => {
  assert.equal(mod.isDuplicateId(err({ code: 4 }, "message with id abc already exists")), true);
  assert.equal(mod.isDuplicateId(err({ code: 4 }, "bad input")), false);
  assert.equal(mod.isDuplicateId(err({ code: 5 }, "already exists")), false);
});

test("errorTag: name and code as before, plus the HTTP status and the cause's code when node-sdk hides them; never the message", () => {
  assert.equal(mod.errorTag(err({ code: 99 }, "stream down")), "error=Error code=99");
  // node-sdk wraps a network failure: no code, a generic message, the reason in `cause`.
  const network = err({ metadata: { responseCode: undefined }, cause: Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }) }, "The request failed due to an unexpected error");
  assert.equal(mod.errorTag(network), "error=Error code=none cause=ECONNRESET");
  const timeout = err({ metadata: {}, cause: Object.assign(new Error("aborted"), { name: "AbortError" }) }, "The request was aborted due to to the 3000ms timeout");
  assert.equal(mod.errorTag(timeout), "error=Error code=none cause=AbortError");
  assert.equal(mod.errorTag(err({ code: 9, metadata: { responseCode: 429 } }, "Too many requests for user Nang Mya")), "error=Error code=9 status=429");
  assert.equal(mod.errorTag(null), "error=unknown code=none");
});

// 27.1: a system line never pushes (staff-action pushes come from our own FCM sender): always
// skip_push and no mentioned_users; `silent` passes through (the introduction counts as unread).
test("systemMessageRequest: every system line has skip_push and no mentioned_users", () => {
  const custom = { meetta_event: { kind: "plan_sent" as const, journeyId: "j1", version: 1, actorId: 1 } };
  for (const silent of [true, false])
    assert.deepEqual(mod.systemMessageRequest({ id: "a", text: "t", silent, custom }), {
      message: { id: "a", text: "t", silent, user_id: "meetta", custom },
      skip_push: true,
    });
});

test("removeDevices: deletes every Stream device of the user, by id and user; none is a no-op", async () => {
  const deleted: { id: string; user_id?: string }[] = [];
  const api = {
    listDevices: async ({ user_id }: { user_id?: string }) => ({
      devices: user_id === "7" ? [{ id: "tok-a" }, { id: "tok-b" }] : [],
    }),
    deleteDevice: async (request: { id: string; user_id?: string }) => void deleted.push(request),
  };
  await mod.removeDevices(api, 7);
  await mod.removeDevices(api, 8);
  assert.deepEqual(deleted, [{ id: "tok-a", user_id: "7" }, { id: "tok-b", user_id: "7" }]);
});

// 13.6: read states arrive in epoch ns, one per returned member; the rule compares in ms.
test("readsOf: every member's last_read as user id → epoch ms; none is empty", () => {
  const read = (id: string, ns: number) => ({ user: { id } as never, last_read: ns as never });
  assert.deepEqual(mod.readsOf([read("13", 1_796_623_131_345_000_000), read("7", 1_796_617_065_631_000_000)]), {
    "13": 1_796_623_131_345,
    "7": 1_796_617_065_631,
  });
  assert.deepEqual(mod.readsOf(undefined), {});
});
