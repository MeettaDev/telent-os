import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { DuplicateMatch } from "@/features/students/types/create";
import type { IntakeStore } from "./student-intake-actions";

let mod: typeof import("./student-intake-actions");
let active: typeof import("./student-active");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-intake-actions");
  active = await import("./student-active");
});

let calls: unknown[][];
let staff: { userId: number } | null;
let created: number | null | Error;
let logged: string[];
let updated: boolean | Error;
let byEmail: { role: string; signedUp: boolean; match: DuplicateMatch | null } | null;
let byName: DuplicateMatch | null;
let student: { claimed: boolean } | null;
let intakeUpdated: boolean | Error;
let revision: { revision: number } | null;
let contact: { name: string; inserted: boolean } | null | Error;

const uniqueViolation = () => Object.assign(new Error("duplicate"), { code: "23505" });

const store: IntakeStore = {
  async create(row) {
    calls.push(["create", row]);
    if (created instanceof Error) throw created;
    return created;
  },
  async matchByEmail(email) {
    calls.push(["matchByEmail", email]);
    return byEmail;
  },
  async matchByName(name) {
    calls.push(["matchByName", name]);
    return byName;
  },
  async updateIntake(row) {
    calls.push(["updateIntake", row]);
    if (intakeUpdated instanceof Error) throw intakeUpdated;
    return intakeUpdated;
  },
  async journeyRevision(journeyId, studentId) {
    calls.push(["journeyRevision", journeyId, studentId]);
    return revision;
  },
  async recordContact(row) {
    calls.push(["recordContact", row]);
    if (contact instanceof Error) throw contact;
    return contact;
  },
  async updateUnclaimed(row) {
    calls.push(["updateUnclaimed", row]);
    if (updated instanceof Error) throw updated;
    return updated;
  },
  async findStudent(id) {
    calls.push(["findStudent", id]);
    return student;
  },
  async staffOptions(q) {
    calls.push(["staffOptions", q]);
    return [{ id: 7, name: "Hnin" }];
  },
};

// 13.1: the student's Stream channel; the real one (chat.studentCreated) logs its own failures.
let ensured: number[];
let chatError: Error | null;
const studentCreated = async (studentId: number) => {
  ensured.push(studentId);
  if (chatError) throw chatError;
};

const actions = () =>
  mod.createIntakeActions({ getStaff: async () => staff, store, studentCreated, log: (line) => void logged.push(line) });

beforeEach(() => {
  calls = [];
  staff = { userId: 3 };
  created = 41;
  updated = true;
  byEmail = null;
  byName = null;
  student = null;
  intakeUpdated = true;
  revision = { revision: 4 };
  contact = { name: "Aye Aye", inserted: true };
  logged = [];
  ensured = [];
  chatError = null;
});

const input = (overrides: Record<string, unknown> = {}) => ({
  name: "  Aye Aye ",
  email: " Aye.Aye@Gmail.com ",
  emailConfirm: "aye.aye@gmail.com",
  phone: " 09 123 456 ",
  contactChannel: "viber",
  contactPerson: "guardian",
  cameInBy: "office",
  heardFrom: "tiktok",
  ownerId: 7,
  ...overrides,
});

const match: DuplicateMatch = {
  id: 13,
  name: "Aye  aye",
  firstContactAt: "2026-11-20T08:15:00.000Z",
  channel: "viber",
  phone: "09 777",
};

const saved = (overrides: Record<string, unknown> = {}) => ({
  name: "Aye Aye",
  email: "aye.aye@gmail.com",
  createdById: 3,
  ownerId: 7,
  phone: "09 123 456",
  contactChannel: "viber",
  contactPerson: "guardian",
  cameInBy: "office",
  heardFrom: "tiktok",
  firstNote: null,
  nextActor: "meetta",
  ...overrides,
});

test("createStudent: no staff session is FORBIDDEN before anything is read", async () => {
  staff = null;
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("createStudent: checks Gmail then name, then saves with createdById from the session", async () => {
  assert.deepEqual(await actions().createStudent(input({ createdById: 99 })), {
    ok: true,
    studentId: 41,
  });
  assert.deepEqual(calls, [
    ["matchByEmail", "aye.aye@gmail.com"],
    ["matchByName", "Aye Aye"],
    ["create", saved()],
  ]);
});

test("createStudent: only the required fields; blank optionals are null and nobody's turn", async () => {
  await actions().createStudent(
    input({ ownerId: undefined, phone: "   ", heardFrom: undefined }),
  );
  assert.deepEqual(calls.at(-1), [
    "create",
    saved({ ownerId: null, phone: null, heardFrom: null, nextActor: "noOne" }),
  ]);
});

test("createStudent: invalid input is INVALID and nothing is read or written", async () => {
  const bad = [
    input({ name: " " }),
    input({ name: "x".repeat(121) }),
    input({ email: "not-an-email", emailConfirm: "not-an-email" }),
    input({ emailConfirm: "other@gmail.com" }),
    input({ email: `${"a".repeat(250)}@g.co`, emailConfirm: `${"a".repeat(250)}@g.co` }),
    input({ contactChannel: undefined }),
    input({ contactChannel: "other" }),
    input({ contactPerson: undefined }),
    input({ contactPerson: "friend" }),
    input({ cameInBy: undefined }),
    input({ cameInBy: "website" }),
    input({ heardFrom: "radio" }),
    input({ phone: "1".repeat(41) }),
    input({ overrideReason: "   " }),
    input({ overrideReason: "x".repeat(501) }),
    input({ ownerId: "7" }),
    null,
  ];
  for (const value of bad) {
    assert.deepEqual(await actions().createStudent(value), { ok: false, code: "INVALID" });
  }
  assert.deepEqual(calls, []);
});

test("createStudent: an owner who is deactivated or not staff (checked in the insert) is OWNER_UNAVAILABLE", async () => {
  created = null;
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "OWNER_UNAVAILABLE" });
  assert.equal(calls.at(-1)?.[0], "create");
});

test("createStudent: a same-name student is NAME_MATCH with the match only, nothing saved", async () => {
  byName = match;
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "NAME_MATCH", match });
  assert.ok(!calls.some(([name]) => name === "create"));
});

test("createStudent: an override reason saves past a name match with the server's name in the note", async () => {
  byName = match;
  const result = await actions().createStudent(
    input({ overrideReason: "  Different birthday  ", matchName: "Spoofed" }),
  );
  assert.deepEqual(result, { ok: true, studentId: 41 });
  assert.deepEqual(calls.at(-1), ["create", saved({ firstNote: "Not Aye  aye: Different birthday" })]);
});

test("createStudent: an override reason without a name match leaves no note", async () => {
  await actions().createStudent(input({ overrideReason: "just in case" }));
  assert.deepEqual(calls.at(-1), ["create", saved()]);
});

test("createStudent: a student's Gmail is STUDENT_EXISTS with the match, even with an override", async () => {
  byEmail = { role: "student", signedUp: true, match };
  for (const value of [input(), input({ overrideReason: "different person" })]) {
    assert.deepEqual(await actions().createStudent(value), {
      ok: false,
      code: "STUDENT_EXISTS",
      studentId: 13,
      signedUp: true,
      match,
    });
  }
  assert.ok(!calls.some(([name]) => name === "create" || name === "matchByName"));
});

test("createStudent: a staff Gmail is EMAIL_IN_USE without an id or name", async () => {
  byEmail = { role: "admin", signedUp: true, match: null };
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "EMAIL_IN_USE" });
});

test("createStudent: a Gmail taken between the check and the insert still resolves", async () => {
  created = uniqueViolation();
  const answers = [null, { role: "student", signedUp: false, match: { ...match, id: 41 } }];
  const racing: IntakeStore = {
    ...store,
    async matchByEmail(email) {
      calls.push(["matchByEmail", email]);
      return answers.shift() ?? null;
    },
  };
  const result = await mod
    .createIntakeActions({ getStaff: async () => staff, store: racing, studentCreated })
    .createStudent(input());
  assert.deepEqual(result, {
    ok: false,
    code: "STUDENT_EXISTS",
    studentId: 41,
    signedUp: false,
    match: { ...match, id: 41 },
  });
});

test("createStudent: a staff Gmail taken during the insert is EMAIL_IN_USE", async () => {
  created = uniqueViolation();
  const answers = [null, { role: "admin", signedUp: true, match: null }];
  const racing: IntakeStore = {
    ...store,
    async matchByEmail() {
      return answers.shift() ?? null;
    },
  };
  const result = await mod
    .createIntakeActions({ getStaff: async () => staff, store: racing, studentCreated })
    .createStudent(input());
  assert.deepEqual(result, { ok: false, code: "EMAIL_IN_USE" });
});

test("createStudent: other database errors are not swallowed", async () => {
  created = new Error("connection lost");
  await assert.rejects(actions().createStudent(input()), /connection lost/);
});

const edit = (overrides: Record<string, unknown> = {}) => ({
  studentId: 41,
  name: " Aye Aye Win ",
  email: "AYE@gmail.com",
  emailConfirm: " aye@gmail.com",
  ...overrides,
});

test("updateUnclaimedStudent: no staff session is FORBIDDEN", async () => {
  staff = null;
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("updateUnclaimedStudent: saves the normalised name and email", async () => {
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: true });
  assert.deepEqual(calls, [
    ["updateUnclaimed", { studentId: 41, name: "Aye Aye Win", email: "aye@gmail.com" }],
  ]);
  // The Gmail decides who can claim the row, so it never reaches the log.
  assert.deepEqual(logged, ["student.unclaimed_updated student=41 by=3"]);
});

test("updateUnclaimedStudent: invalid input is INVALID", async () => {
  for (const value of [edit({ studentId: 0 }), edit({ emailConfirm: "x@gmail.com" }), edit({ name: "" })]) {
    assert.deepEqual(await actions().updateUnclaimedStudent(value), { ok: false, code: "INVALID" });
  }
  assert.deepEqual(calls, []);
});

test("updateUnclaimedStudent: a claimed or self-signed-up student is CLAIMED", async () => {
  updated = false;
  student = { claimed: true };
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: false, code: "CLAIMED" });
  assert.deepEqual(calls.at(-1), ["findStudent", 41]);
  assert.deepEqual(logged, []);
});

test("updateUnclaimedStudent: no such student (or not a student) is NOT_FOUND", async () => {
  updated = false;
  student = null;
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), { ok: false, code: "NOT_FOUND" });
});

test("updateUnclaimedStudent: a taken email is EMAIL_IN_USE", async () => {
  updated = uniqueViolation();
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), {
    ok: false,
    code: "EMAIL_IN_USE",
  });
});

const intake = (overrides: Record<string, unknown> = {}) => ({
  studentId: 41,
  journeyId: "j-1",
  expectedRevision: 4,
  phone: " 09 555 ",
  contactChannel: "other",
  contactPerson: "student",
  cameInBy: "referral",
  heardFrom: "event",
  ...overrides,
});

test("updateIntake: no staff session is FORBIDDEN", async () => {
  staff = null;
  assert.deepEqual(await actions().updateIntake(intake()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("updateIntake: saves trimmed values at the expected revision and logs no phone", async () => {
  assert.deepEqual(await actions().updateIntake(intake()), { ok: true });
  assert.deepEqual(calls, [
    [
      "updateIntake",
      {
        studentId: 41,
        journeyId: "j-1",
        expectedRevision: 4,
        phone: "09 555",
        contactChannel: "other",
        contactPerson: "student",
        cameInBy: "referral",
        heardFrom: "event",
      },
    ],
  ]);
  assert.deepEqual(logged, ["student.intake_updated student=41 journey=j-1 by=3"]);
});

test("updateIntake: every field may be cleared (a self-signed-up student has none)", async () => {
  await actions().updateIntake(
    intake({ phone: "", contactChannel: null, contactPerson: undefined, cameInBy: null, heardFrom: null }),
  );
  assert.deepEqual(calls[0], [
    "updateIntake",
    {
      studentId: 41,
      journeyId: "j-1",
      expectedRevision: 4,
      phone: null,
      contactChannel: null,
      contactPerson: null,
      cameInBy: null,
      heardFrom: null,
    },
  ]);
});

test("updateIntake: invalid input is INVALID", async () => {
  for (const value of [
    intake({ studentId: 0 }),
    intake({ journeyId: "" }),
    intake({ expectedRevision: -1 }),
    intake({ phone: "1".repeat(41) }),
    intake({ contactPerson: "friend" }),
    intake({ cameInBy: "website" }),
    intake({ heardFrom: "radio" }),
    null,
  ]) {
    assert.deepEqual(await actions().updateIntake(value), { ok: false, code: "INVALID" });
  }
  assert.deepEqual(calls, []);
});

test("updateIntake: a stale revision is STALE; another student's or no journey is NOT_FOUND", async () => {
  intakeUpdated = false;
  revision = { revision: 5 };
  assert.deepEqual(await actions().updateIntake(intake()), { ok: false, code: "STALE" });
  assert.deepEqual(calls.at(-1), ["journeyRevision", "j-1", 41]);
  revision = null;
  assert.deepEqual(await actions().updateIntake(intake()), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(logged, []);
});

const contactInput = (overrides: Record<string, unknown> = {}) => ({
  studentId: 41,
  channel: "facebook",
  note: "  Asked about fees  ",
  requestId: "6f1c1c3e-8f5a-4b0e-9d8e-2f3a1b2c3d4e",
  ...overrides,
});

test("recordContact: no staff session is FORBIDDEN", async () => {
  staff = null;
  assert.deepEqual(await actions().recordContact(contactInput()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(calls, []);
});

test("recordContact: saves with recordedBy from the session; toast name from the server", async () => {
  assert.deepEqual(await actions().recordContact(contactInput({ recordedBy: 99, studentName: "X" })), {
    ok: true,
    studentName: "Aye Aye",
  });
  assert.deepEqual(calls, [
    [
      "recordContact",
      {
        studentId: 41,
        channel: "facebook",
        note: "Asked about fees",
        recordedBy: 3,
        requestId: "6f1c1c3e-8f5a-4b0e-9d8e-2f3a1b2c3d4e",
      },
    ],
  ]);
  // No note, no phone in the log.
  assert.deepEqual(logged, ["student.contact_recorded student=41 by=3"]);
});

test("recordContact: a retried requestId is ok and logs nothing new", async () => {
  contact = { name: "Aye Aye", inserted: false };
  assert.deepEqual(await actions().recordContact(contactInput()), { ok: true, studentName: "Aye Aye" });
  assert.deepEqual(logged, []);
});

test("recordContact: a blank note is null", async () => {
  await actions().recordContact(contactInput({ note: "   " }));
  assert.equal((calls[0][1] as { note: unknown }).note, null);
});

test("recordContact: no such student (or a staff id) is NOT_FOUND", async () => {
  contact = null;
  assert.deepEqual(await actions().recordContact(contactInput({ studentId: 2 })), {
    ok: false,
    code: "NOT_FOUND",
  });
  assert.deepEqual(logged, []);
});

test("recordContact: invalid input is INVALID", async () => {
  for (const value of [
    contactInput({ channel: "app_signup" }),
    contactInput({ channel: undefined }),
    contactInput({ note: "x".repeat(1001) }),
    contactInput({ requestId: "not-a-uuid" }),
    contactInput({ requestId: undefined }),
    contactInput({ studentId: 2147483648 }),
    null,
  ]) {
    assert.deepEqual(await actions().recordContact(value), { ok: false, code: "INVALID" });
  }
  assert.deepEqual(calls, []);
});

// The guards live in the SQL itself; keep them from being dropped in an edit.
test("sqlStore: the SQL keeps its guards", async () => {
  const sql: string[] = [];
  // 16.1 guard statements come as prebuilt Prisma.Sql; the writes as tagged templates.
  const guards: string[] = [];
  const client = {
    $queryRaw: async (strings: TemplateStringsArray | { sql: string }) => {
      if ("sql" in strings) guards.push(strings.sql.replace(/\s+/g, " "));
      else sql.push(strings.join("$").replace(/\s+/g, " "));
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlStore>[0];
  const sqlStore = mod.sqlStore(client);
  await sqlStore.create({
    name: "A",
    email: "a@gmail.com",
    createdById: 3,
    ownerId: null,
    phone: null,
    contactChannel: "viber",
    contactPerson: "student",
    cameInBy: "office",
    heardFrom: null,
    firstNote: null,
    nextActor: "noOne",
  });
  await sqlStore.recordContact({
    studentId: 41,
    channel: "phone",
    note: null,
    recordedBy: 3,
    requestId: "6f1c1c3e-8f5a-4b0e-9d8e-2f3a1b2c3d4e",
  });
  await sqlStore.updateIntake({
    studentId: 41,
    journeyId: "j-1",
    expectedRevision: 4,
    phone: null,
    contactChannel: null,
    contactPerson: null,
    cameInBy: null,
    heardFrom: null,
  });
  await sqlStore.staffOptions("");
  const [create, record, intake, options] = sql;
  // recordContact and updateIntake each lock the student's journeys, then read the users row.
  assert.equal(guards.length, 4);
  assert.match(guards[0], /FROM student_journeys .* ORDER BY id FOR UPDATE/);
  assert.match(guards[1], /FROM users WHERE id = \?::int FOR SHARE/);
  // 16.1 review: updateUnclaimed then updates the users row, so it locks it FOR NO KEY UPDATE up
  // front (no FOR SHARE -> update upgrade when the student has no journey to serialize on).
  guards.length = 0;
  await sqlStore.updateUnclaimed({ studentId: 41, name: "A", email: "a@gmail.com" });
  assert.match(guards[0], /FROM student_journeys .* ORDER BY id FOR UPDATE/);
  assert.match(guards[1], /FROM users WHERE id = \?::int FOR NO KEY UPDATE/);
  // An active staff owner, locked so a racing deactivation waits for this insert (or wins first).
  assert.match(
    create,
    /EXISTS \( SELECT 1 FROM users WHERE id = \$::int AND role IN \('admin', 'super_admin'\) AND "deactivatedAt" IS NULL FOR SHARE\)/,
  );
  assert.match(options, /WHERE role IN \('admin', 'super_admin'\) AND "deactivatedAt" IS NULL/);
  assert.equal(create.match(/INSERT INTO/g)?.length, 4);
  assert.match(
    create,
    /INSERT INTO users .* INSERT INTO student_journeys .* INSERT INTO student_owner_changes .* INSERT INTO student_contacts/,
  );
  // 15.3: the intake owner's history row, by the creator, only when an owner was picked.
  assert.match(create, /SELECT j\.id, NULL, j\.owner_id, 'intake', \$::int FROM j WHERE j\.owner_id IS NOT NULL/);
  assert.match(create, /gen_random_uuid\(\) FROM j/);
  assert.match(record, /FROM users WHERE id = \$ AND role = 'student'/);
  assert.match(record, /ON CONFLICT \(student_id, request_id\) DO NOTHING/);
  assert.match(
    intake,
    /WHERE id = \$ AND student_id = \$ AND status = 'active' AND revision = \$/,
  );
});

test("sqlStore: a duplicate match shows app_signup and the sign-up time for a self-signed-up student", async () => {
  let sql = "";
  const client = {
    // The shared match SELECT arrives as a nested Prisma.sql value.
    $queryRaw: async (_strings: TemplateStringsArray, select: { strings: string[] }) => {
      sql = select.strings.join("$").replace(/\s+/g, " ");
      return [];
    },
  } as unknown as Parameters<typeof mod.sqlStore>[0];
  await mod.sqlStore(client).matchByName("Aye Aye");
  assert.match(sql, /CASE WHEN u."createdById" IS NULL THEN \$ ELSE fc.channel END AS channel/);
  assert.match(
    sql,
    /CASE WHEN u."createdById" IS NULL THEN u."createdAt" ELSE COALESCE\(fc.recorded_at, u."createdAt"\) END AS "firstContactAt"/,
  );
});

test("staff options: 401 without staff, trimmed search, no-store", async () => {
  staff = null;
  const denied = await mod.staffOptionsResponse(new URLSearchParams("q=h"), {
    getStaff: async () => staff,
    store,
  });
  assert.equal(denied.status, 401);
  assert.deepEqual(calls, []);

  staff = { userId: 3 };
  const ok = await mod.staffOptionsResponse(new URLSearchParams("q=%20Hn%20"), {
    getStaff: async () => staff,
    store,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await ok.json(), [{ id: 7, name: "Hnin" }]);
  assert.deepEqual(calls, [["staffOptions", "Hn"]]);
});

test("staff options: an over-long search is a 400", async () => {
  const response = await mod.staffOptionsResponse(new URLSearchParams({ q: "x".repeat(101) }), {
    getStaff: async () => staff,
    store,
  });
  assert.equal(response.status, 400);
});

test("13.1 createStudent: the student's chat channel is ensured after the row exists", async () => {
  assert.deepEqual(await actions().createStudent(input()), { ok: true, studentId: 41 });
  assert.deepEqual(ensured, [41]);
});

test("13.1 createStudent: a chat failure never fails Add student; logged with ids only", async () => {
  chatError = new Error("stream down");
  assert.deepEqual(await actions().createStudent(input()), { ok: true, studentId: 41 });
  assert.deepEqual(logged, ["student.create_chat_failed student=41"]);
});

test("13.1 createStudent: no channel when nothing was created", async () => {
  created = null;
  assert.deepEqual(await actions().createStudent(input()), { ok: false, code: "OWNER_UNAVAILABLE" });
  byName = match;
  await actions().createStudent(input());
  assert.deepEqual(ensured, []);
});

// 16.1: the stores check the student under the journey lock and throw; the actions answer the code.
test("16.1: intake edit, contact and unclaimed edit on a deactivated student are STUDENT_DEACTIVATED, nothing logged", async () => {
  intakeUpdated = new active.StudentDeactivatedError();
  contact = new active.StudentDeactivatedError();
  updated = new active.StudentDeactivatedError();
  const refused = { ok: false, code: "STUDENT_DEACTIVATED" };
  assert.deepEqual(await actions().updateIntake(intake()), refused);
  assert.deepEqual(await actions().recordContact(contactInput()), refused);
  assert.deepEqual(await actions().updateUnclaimedStudent(edit()), refused);
  assert.deepEqual(calls.map(([name]) => name), ["updateIntake", "recordContact", "updateUnclaimed"]);
  assert.deepEqual(logged, []);
});
