import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";

let t: Awaited<ReturnType<typeof createTestAuth>>;
beforeEach(async () => {
  t = await createTestAuth();
});

async function signInStatus(email: string, password: string) {
  const response = await t.auth.api.signInEmail({ body: { email, password }, asResponse: true });
  return { status: response.status, body: await response.json() };
}

test("staff sign in and get an admin-prefixed session cookie", async () => {
  await insertUser(t.auth, { email: "boss@meetta.test", role: "super_admin", password: "correct-horse" });
  const response = await t.auth.api.signInEmail({
    body: { email: "boss@meetta.test", password: "correct-horse" },
    asResponse: true,
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie") ?? "", /meetta-admin\.session_token=/);
  assert.equal(t.store.session.length, 1);
});

test("a student with valid credentials is refused like a wrong password, and no session is created", async () => {
  await insertUser(t.auth, { email: "student@meetta.test", role: "student", password: "correct-horse" });
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });

  const student = await signInStatus("student@meetta.test", "correct-horse");
  const wrongPassword = await signInStatus("admin@meetta.test", "wrong-password");
  const unknown = await signInStatus("nobody@meetta.test", "correct-horse");

  assert.equal(student.status, 401);
  assert.deepEqual(student, wrongPassword);
  assert.deepEqual(unknown, wrongPassword);
  assert.equal(t.store.session.length, 0);
});

test("a deactivated staff member with the right password is refused like a wrong password, and no session is created", async () => {
  await insertUser(t.auth, { email: "gone@meetta.test", role: "admin", password: "correct-horse", deactivatedAt: new Date() });
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });
  const gone = await signInStatus("gone@meetta.test", "correct-horse");
  assert.equal(gone.status, 401);
  assert.deepEqual(gone, await signInStatus("admin@meetta.test", "wrong-password"));
  assert.equal(t.store.session.length, 0);
});

// Over HTTP, as the browser calls it. Each request gets its own client IP so the (enabled)
// rate limiter doesn't pool test requests into one bucket.
let nextIp = 1;
function request(path: string, init: { method?: string; cookie?: string; body?: unknown } = {}) {
  return t.auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: {
        cookie: init.cookie ?? "",
        origin: "http://localhost:3000",
        "content-type": "application/json",
        "x-forwarded-for": `10.0.${Math.floor(nextIp / 250)}.${nextIp++ % 250}`,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
}

test("every session read re-reads the role (no cookie cache), so a demotion applies on the next request", async () => {
  const boss = await insertUser(t.auth, { email: "boss@meetta.test", role: "super_admin", password: "correct-horse" });
  const headers = await signIn(t.auth, "boss@meetta.test", "correct-horse");
  assert.equal((await t.auth.api.getSession({ headers }))?.user.role, "super_admin");
  const row = t.store.user.find((candidate) => candidate.id === boss.id);
  assert.ok(row);
  row.role = "admin";
  assert.equal((await t.auth.api.getSession({ headers }))?.user.role, "admin");
});

test("only the endpoints the admin uses are served; everything else is 404", async () => {
  await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "correct-horse" });
  const signInResponse = await request("/sign-in/email", { body: { email: "admin@meetta.test", password: "correct-horse" } });
  assert.equal(signInResponse.status, 200);
  const cookie = signInResponse.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");

  assert.equal((await request("/sign-up/email", { body: { name: "X", email: "new@meetta.test", password: "correct-horse" } })).status, 404);
  assert.equal((await request("/update-user", { cookie, body: { name: "Renamed" } })).status, 404);
  assert.equal((await request("/list-sessions", { cookie })).status, 404);
  assert.equal((await request("/revoke-sessions", { cookie, body: {} })).status, 404);
  assert.equal(t.store.user.length, 1);
  assert.equal(t.store.user[0].name, "Test User");

  const session = await request("/get-session", { cookie });
  assert.equal(session.status, 200);
  assert.equal((await session.json())?.user.email, "admin@meetta.test");
  assert.equal((await request("/sign-out", { cookie, body: {} })).status, 200);
  assert.equal(t.store.session.length, 0);
});

describe("change own password", () => {
  let logged: string[];
  let audited: number[];
  let auditError: Error | null;
  let firstTab: Headers;
  let secondTab: Headers;
  let userId: string;

  beforeEach(async () => {
    logged = [];
    audited = [];
    auditError = null;
    t = await createTestAuth({
      log: (line) => void logged.push(line),
      recordPasswordChange: async (actorId) => {
        if (auditError) throw auditError;
        audited.push(actorId);
      },
    });
    userId = (await insertUser(t.auth, { email: "admin@meetta.test", role: "admin", password: "old-password" })).id;
    firstTab = await signIn(t.auth, "admin@meetta.test", "old-password");
    secondTab = await signIn(t.auth, "admin@meetta.test", "old-password");
  });

  function change(
    headers: Headers,
    currentPassword: string,
    newPassword: string,
    options: { revokeOtherSessions?: boolean } = { revokeOtherSessions: true },
  ) {
    return request("/change-password", {
      cookie: headers.get("cookie") ?? "",
      body: { currentPassword, newPassword, ...options },
    });
  }

  test("a wrong current password is refused with 400 INVALID_PASSWORD and changes nothing", async () => {
    const response = await change(firstTab, "wrong-password", "new-password");
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "INVALID_PASSWORD");
    assert.equal((await signInStatus("admin@meetta.test", "old-password")).status, 200);
    assert.deepEqual(logged, []);
    assert.deepEqual(audited, []);
  });

  test("a valid change replaces the hash, ends other sessions, re-issues the caller's cookie, and logs", async () => {
    const response = await change(firstTab, "old-password", "new-password");
    assert.equal(response.status, 200);

    assert.equal(await t.auth.api.getSession({ headers: secondTab }), null);
    assert.equal(await t.auth.api.getSession({ headers: firstTab }), null);
    const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    assert.match(cookie, /meetta-admin\.session_token=/);
    const session = await t.auth.api.getSession({ headers: new Headers({ cookie }) });
    assert.equal(session?.user.id, userId);
    assert.equal(t.store.session.length, 1);

    assert.equal((await signInStatus("admin@meetta.test", "old-password")).status, 401);
    assert.equal((await signInStatus("admin@meetta.test", "new-password")).status, 200);
    assert.deepEqual(logged, [`staff.password_change actor=${userId}`]);
    assert.deepEqual(audited, [Number(userId)]);
  });

  test("a failed audit insert doesn't fail the change; it logs the actor and error code, never the message", async () => {
    auditError = Object.assign(new Error("insert failed for admin@meetta.test"), { code: "P2010" });
    const response = await change(firstTab, "old-password", "new-password");
    assert.equal(response.status, 200);
    assert.equal((await signInStatus("admin@meetta.test", "new-password")).status, 200);
    assert.deepEqual(logged, [
      `staff.password_change actor=${userId}`,
      `staff.password_change audit_failed actor=${userId} code=P2010`,
    ]);
    auditError = new TypeError("no code here");
    assert.equal((await change(await signIn(t.auth, "admin@meetta.test", "new-password"), "new-password", "third-password")).status, 200);
    assert.equal(logged.at(-1), `staff.password_change audit_failed actor=${userId} code=TypeError`);
  });

  test("a new password breaking the shared rules is refused with 400 INVALID_NEW_PASSWORD", async () => {
    for (const [newPassword, message] of [
      ["short", "passwordLength"],
      ["x".repeat(129), "passwordLength"],
      ["new-pass\u0004word", "invalidCharacters"],
    ]) {
      const response = await change(firstTab, "old-password", newPassword);
      assert.equal(response.status, 400, message);
      assert.deepEqual(await response.json(), { code: "INVALID_NEW_PASSWORD", message });
    }
    assert.equal((await signInStatus("admin@meetta.test", "old-password")).status, 200);
    assert.deepEqual(logged, []);
  });

  test("a change that keeps other sessions alive is refused with 400 REVOKE_OTHER_SESSIONS_REQUIRED", async () => {
    for (const options of [{ revokeOtherSessions: false }, {}]) {
      const response = await change(firstTab, "old-password", "new-password", options);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, "REVOKE_OTHER_SESSIONS_REQUIRED");
    }
    assert.equal((await signInStatus("admin@meetta.test", "old-password")).status, 200);
    assert.notEqual(await t.auth.api.getSession({ headers: secondTab }), null);
    assert.deepEqual(logged, []);
  });

  test("a session whose user is no longer staff cannot change the password", async () => {
    const row = t.store.user.find((candidate) => candidate.id === userId);
    assert.ok(row);
    row.role = "student";
    // false skips the replacement session (whose create hook would also refuse), so only the
    // request hook stands between a non-staff session and the password change.
    for (const revokeOtherSessions of [true, false]) {
      const response = await change(firstTab, "old-password", "new-password", { revokeOtherSessions });
      assert.equal(response.status, 401);
    }
    row.role = "admin";
    assert.equal((await signInStatus("admin@meetta.test", "old-password")).status, 200);
    assert.deepEqual(logged, []);
  });

  test("a deactivated staff member's session cannot change the password (401, hash not written)", async () => {
    const row = t.store.user.find((candidate) => candidate.id === userId);
    assert.ok(row);
    row.deactivatedAt = new Date();
    for (const revokeOtherSessions of [true, false]) {
      const response = await change(firstTab, "old-password", "new-password", { revokeOtherSessions });
      assert.equal(response.status, 401);
    }
    row.deactivatedAt = null;
    assert.equal((await signInStatus("admin@meetta.test", "old-password")).status, 200);
    assert.deepEqual(logged, []);
    assert.deepEqual(audited, []);
  });
});
