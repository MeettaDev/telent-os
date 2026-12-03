import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";
import type { MintedToken } from "./chat";

// GET /api/chat/token (13.1): active staff only, with the real session read.
let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let minted: { userId: number; name: string }[];
let mintError: Error | null;
let logged: string[];
let getToken: () => Promise<Response>;

const token: MintedToken = { apiKey: "key", userId: "1", token: "jwt", expiresAt: "2026-12-03T10:00:00.000Z" };

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  minted = [];
  mintError = null;
  logged = [];
  const { chatTokenResponse } = await import("./chat-token");
  getToken = () =>
    chatTokenResponse({
      getSession: () => t.auth.api.getSession({ headers: requestHeaders }),
      mint: async (staff) => {
        minted.push(staff);
        if (mintError) throw mintError;
        return { ...token, userId: String(staff.userId) };
      },
      log: (line) => void logged.push(line),
    });
});

async function signInAs(role: string) {
  const user = await insertUser(t.auth, { email: `${role}@meetta.test`, role, password: "correct-horse" });
  requestHeaders = await signIn(t.auth, `${role}@meetta.test`, "correct-horse");
  return user.id;
}

test("signed out: 401 JSON, no token, never cached", async () => {
  const response = await getToken();
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(minted, []);
});

test("a deactivated staff member with a live session gets 403 and no token", async () => {
  await signInAs("admin");
  const row = t.store.user.find((user) => user.email === "admin@meetta.test");
  assert.ok(row);
  row.deactivatedAt = new Date();
  const response = await getToken();
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "forbidden" });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(minted, []);
});

test("a session whose user is not staff gets 403", async () => {
  await signInAs("admin");
  const row = t.store.user.find((user) => user.email === "admin@meetta.test");
  assert.ok(row);
  row.role = "student";
  assert.equal((await getToken()).status, 403);
  assert.deepEqual(minted, []);
});

for (const role of ["admin", "super_admin"]) {
  test(`active ${role}: their own token, no-store`, async () => {
    const id = await signInAs(role);
    const response = await getToken();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { ...token, userId: String(id) });
    assert.deepEqual(minted, [{ userId: Number(id), name: "Test User" }]);
  });
}

test("Stream unreachable: 503 JSON, logged with the user id only", async () => {
  const id = await signInAs("admin");
  mintError = Object.assign(new Error("secret details"), { code: 5 });
  const response = await getToken();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "chat_unavailable" });
  assert.deepEqual(logged, [`chat.token_failed user=${id} error=Error code=5`]);
});
