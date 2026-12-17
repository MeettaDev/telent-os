// 36.6 Staff profile and onboarding on real Postgres: both actions through sqlProfileTx. Every test runs
// inside one transaction that always rolls back (nothing may stay); each action runs in a savepoint so its
// own throw rolls back only itself, as its real transaction would. Fixture students are inserted inside that
// transaction; UAT Student 2 (1286) is only read, and only locked (never written) by the held-lock tests,
// which run a second connection and roll both back. Table counts are compared before and after the file.
// Run: REVIEW_DB_TEST=1 (skipped by npm test).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { z } from "zod";

const enabled = process.env.REVIEW_DB_TEST === "1";
const opts = { skip: !enabled && "set REVIEW_DB_TEST=1", concurrency: false };
const UAT_STUDENT = 1286;
const UAT_ADMIN = 200;

type Mods = {
  db: typeof import("./db").db;
  sql: typeof import("./sql");
  p: typeof import("./student-profile");
  detail: typeof import("./student-detail");
  shared: typeof import("@/shared/onboarding/submission");
  Prisma: typeof import("./generated/prisma/client").Prisma;
};
let m: Mods;
type RunSql = import("./sql").RunSql;
class Rollback extends Error {}

/** Whole-table counts of every table these actions write or could write. */
async function snapshot(run: RunSql) {
  const [row] = await run(m.Prisma.sql`
    SELECT (SELECT count(*)::int FROM onboarding_submissions) AS submissions, (SELECT count(*)::int FROM field_submissions) AS fields,
      (SELECT count(*)::int FROM university_submissions) AS universities, (SELECT count(*)::int FROM student_journeys) AS journeys,
      (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM notifications) AS notifications,
      (SELECT md5(name::text || COALESCE(profile::text, '') || "updatedAt"::text) FROM users WHERE id = ${UAT_STUDENT}::int) AS uat_student`);
  return row;
}
let start: unknown;

before(async () => {
  if (!enabled) return;
  m = {
    db: (await import("./db")).db,
    sql: await import("./sql"),
    p: await import("./student-profile"),
    detail: await import("./student-detail"),
    shared: await import("@/shared/onboarding/submission"),
    Prisma: (await import("./generated/prisma/client")).Prisma,
  };
  start = await snapshot(m.sql.runDb);
  console.info("before", JSON.stringify(start));
});

after(async () => {
  if (!enabled) return;
  const end = await snapshot(m.sql.runDb);
  console.info("after", JSON.stringify(end));
  assert.deepEqual(end, start, "nothing stays");
});

async function rolledBack(body: (ctx: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  await assert.rejects(
    m.db.$transaction(
      async (t) => {
        await body(await setup((query) => t.$queryRaw<unknown[]>(query), t));
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 120_000 },
    ),
    Rollback,
  );
}

let sp = 0;
/** The action's transaction as a savepoint of the test's: a throw rolls back only the action's writes. */
const savepointStore = (run: RunSql): import("./student-profile").ProfileStore => ({
  async transact(fn) {
    const name = m.Prisma.raw(`a${++sp}`);
    await run(m.Prisma.sql`SAVEPOINT ${name}`);
    try {
      const out = await fn(m.p.sqlProfileTx(run));
      await run(m.Prisma.sql`RELEASE SAVEPOINT ${name}`);
      return out;
    } catch (error) {
      await run(m.Prisma.sql`ROLLBACK TO SAVEPOINT ${name}`);
      throw error;
    }
  },
});

async function setup(run: RunSql, client: Pick<typeof import("./db").db, "$queryRaw">) {
  const sql = m.Prisma.sql;
  const [otherRow] = await run(sql`
    SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND "deactivatedAt" IS NULL AND id <> ${UAT_ADMIN}::int
    ORDER BY id LIMIT 1`);
  const otherStaff = z.object({ id: z.number() }).parse(otherRow).id;
  // Three valid pairs (one route per university) and a dead one (a retired program or an inactive route).
  const pairs = z.array(z.object({ universityId: z.string(), routeId: z.string() })).parse(await run(sql`
    SELECT DISTINCT ON (p.university_id) p.university_id::text AS "universityId", p.route_id AS "routeId"
    FROM university_programs p JOIN routes r ON r.id = p.route_id AND r.active WHERE p.retired_at IS NULL
    ORDER BY p.university_id, p.route_id LIMIT 3`));
  assert.equal(pairs.length, 3, "three valid pairs");

  let n = 0;
  /** A fixture student inside the test transaction: signed up (default), unclaimed, or deactivated. */
  const student = async (kind: "signed_up" | "claimed" | "unclaimed" | "deactivated" = "signed_up") => {
    const email = `t366-${Date.now()}-${++n}@example.invalid`;
    const createdBy = kind === "claimed" || kind === "unclaimed" ? sql`${UAT_ADMIN}::int` : sql`NULL::int`;
    const [row] = await run(sql`
      INSERT INTO users (name, email, "emailVerified", role, "createdById", "claimedAt", "deactivatedAt", "deactivatedById", profile)
      VALUES (${`T366 ${n}`}, ${email}, true, 'student', ${createdBy},
        ${kind === "claimed" ? sql`now()` : sql`NULL::timestamptz`}, ${kind === "deactivated" ? sql`now()` : sql`NULL::timestamptz`},
        ${kind === "deactivated" ? sql`${UAT_ADMIN}::int` : sql`NULL::int`},
        '{"city":"Bago"}'::jsonb)
      RETURNING id`);
    return z.object({ id: z.number() }).parse(row).id;
  };
  const journey = async (sid: number, status = "active") => {
    await run(sql`INSERT INTO student_journeys (id, student_id, status) VALUES (gen_random_uuid()::text, ${sid}::int, ${status}) RETURNING id`);
  };
  /** Her own snapshot (written_by NULL), created now by the clock so it sorts after earlier rows. */
  const ownSnapshot = async (sid: number, phone: string) => {
    const [row] = await run(sql`
      INSERT INTO onboarding_submissions (user_id, goal, timing, contact_by, edu_code, korean_level, phone, passport, country_code, created_at)
      VALUES (${sid}::int, 'degree', 'asap', 'viber', 'hs_lower'::edu_code, '0', ${phone}, 'no'::passport, 'mm', clock_timestamp())
      RETURNING id::text AS id`);
    return z.object({ id: z.string() }).parse(row).id;
  };
  const counts = async (sid: number) => {
    const [row] = await run(sql`
      SELECT (SELECT count(*)::int FROM onboarding_submissions WHERE user_id = ${sid}::int) AS submissions,
        (SELECT count(*)::int FROM field_submissions fs JOIN onboarding_submissions s ON s.id = fs.submission_id WHERE s.user_id = ${sid}::int) AS fields,
        (SELECT count(*)::int FROM university_submissions us JOIN onboarding_submissions s ON s.id = us.submission_id WHERE s.user_id = ${sid}::int) AS universities,
        (SELECT count(*)::int FROM student_journeys WHERE student_id = ${sid}::int) AS journeys,
        (SELECT count(*)::int FROM student_journeys WHERE student_id = ${sid}::int AND status = 'active') AS active`);
    return z.object({ submissions: z.number(), fields: z.number(), universities: z.number(), journeys: z.number(), active: z.number() }).parse(row);
  };
  const store = savepointStore(run);
  const logs: string[] = [];
  const chats: number[] = [];
  const deps = (staffId = UAT_ADMIN) => ({
    getStaff: async () => ({ userId: staffId }),
    store,
    log: (line: string) => logs.push(line),
    refreshChat: async (id: number) => {
      chats.push(id);
    },
  });
  return { run, client, otherStaff, pairs, student, journey, ownSnapshot, counts, deps, logs, chats };
}

const body = (sid: number, base: string | null, over: Record<string, unknown> = {}) => ({
  studentId: sid,
  requestId: crypto.randomUUID(),
  baseSubmissionId: base,
  countryCode: "mm",
  highSchoolGraduationYear: 2023,
  answers: { edu: "hs_grad", goal: "degree", field: ["it", "biz"], birth: "2005", grade: "hs_450_499", topik: "2", eng: "", when: "asap" },
  contact: { phone: "", contactBy: "viber", passport: "pe" },
  savedUniversities: [],
  ...over,
});

test("a staff user's id, an unclaimed and a deactivated student: refused, zero rows in all four tables", opts, async () => {
  await rolledBack(async (c) => {
    const before = await c.counts(UAT_ADMIN);
    const save = (sid: number) => m.p.saveOnboardingForStudent(body(sid, null, { savedUniversities: c.pairs }), c.deps());
    const profile = (sid: number) => m.p.updateStudentProfile({ studentId: sid, name: "X", city: "Y" }, c.deps());
    assert.deepEqual(await save(UAT_ADMIN), { ok: false, code: "NOT_FOUND" });
    assert.deepEqual(await profile(UAT_ADMIN), { ok: false, code: "NOT_FOUND" });
    assert.deepEqual(await c.counts(UAT_ADMIN), before);
    for (const [kind, code] of [["unclaimed", "NOT_SIGNED_UP"], ["deactivated", "STUDENT_DEACTIVATED"]] as const) {
      const sid = await c.student(kind);
      assert.deepEqual(await save(sid), { ok: false, code }, kind);
      assert.deepEqual(await profile(sid), { ok: false, code }, kind);
      assert.deepEqual(await c.counts(sid), { submissions: 0, fields: 0, universities: 0, journeys: 0, active: 0 }, kind);
      const [u] = await c.run(m.Prisma.sql`SELECT name::text LIKE 'T366 %' AS kept, profile->>'city' AS city FROM users WHERE id = ${sid}::int`);
      assert.deepEqual(u, { kept: true, city: "Bago" }, `${kind}: name and city unchanged`);
    }
    assert.deepEqual(c.chats, []);
    assert.deepEqual(c.logs, []);
  });
});

test("the insert itself refuses a target that is not a signed-up active student (security B1)", opts, async () => {
  await rolledBack(async (c) => {
    const tx = m.p.sqlProfileTx(c.run);
    for (const sid of [UAT_ADMIN, await c.student("unclaimed"), await c.student("deactivated")]) {
      const row = {
        id: "-1366000000000001", studentId: sid, staffId: UAT_ADMIN, baseSubmissionId: null, fieldIds: [] as string[], saved: [],
        values: {
          countryCode: "mm", highSchoolGraduationYear: null, birthYear: null, goal: "degree", timing: "asap", contactBy: "", eduCode: "hs_lower",
          englishLevel: null, grade: null, koreanLevel: "0", phone: "", passport: "no",
        },
      };
      const [fid] = await c.run(m.Prisma.sql`SELECT id::text AS id FROM fields WHERE field = 'it'`);
      row.fieldIds = [z.object({ id: z.string() }).parse(fid).id];
      assert.equal(await tx.insertSubmission(row), false, String(sid));
      assert.equal(await tx.updateProfile(sid, "X", "Y"), null);
      assert.equal((await c.counts(sid)).submissions, 0);
    }
  });
});

test("a fresh save: written_by, field rows, three university rows, the journey created, the student's own read parses", opts, async () => {
  await rolledBack(async (c) => {
    const sid = await c.student("claimed");
    const input = body(sid, null, { savedUniversities: c.pairs, contact: { phone: " 09 123 4567 ", contactBy: "phone", passport: "pj" } });
    const out = await m.p.saveOnboardingForStudent(input, c.deps());
    assert.ok(out.ok && !out.replayed, JSON.stringify(out));
    assert.equal(out.submissionId, await m.p.submissionId(sid, input.requestId));
    assert.deepEqual(await c.counts(sid), { submissions: 1, fields: 2, universities: 3, journeys: 1, active: 1 });
    const [row] = await c.run(m.Prisma.sql`
      SELECT written_by AS "writtenBy", phone::text, privacy_consent_at IS NULL AND guardian_consent_at IS NULL AS "noConsent",
        created_at > now() AS "clockTime" FROM onboarding_submissions WHERE user_id = ${sid}::int`);
    assert.deepEqual(row, { writtenBy: UAT_ADMIN, phone: "09 123 4567", noConsent: true, clockTime: true });
    assert.deepEqual(c.logs, [`save_onboarding_for_student student=${sid} by=${UAT_ADMIN} submission=${out.submissionId}`]);

    // Her own latest read (meetta-v3 getLatestSubmission's mapping) parses with her schema; no written_by key.
    const latest = await studentRead(c.run, sid);
    const parsed = m.shared.savedSubmissionSchema.parse(latest);
    assert.equal(parsed.id, out.submissionId);
    assert.deepEqual(parsed.savedUniversities, c.pairs);
    assert.ok(!("writtenBy" in parsed) && !JSON.stringify(parsed).includes("written"));

    // The staff detail: latest marked as staff-written, the picker has the pairs.
    const detail = m.detail.rawDetail.parse(await m.detail.sqlDetailStore(c.client).find(sid));
    assert.equal(detail.onboarding?.latest.writtenByStaff, true);
    assert.equal(detail.onboarding?.latest.id, out.submissionId);
    assert.equal(detail.signedUp, true);
    assert.ok(detail.profile.name.startsWith("T366 "));
    assert.equal(detail.profile.city, "Bago");
    for (const pair of c.pairs)
      assert.ok(detail.savedUniversityOptions.some((o) => o.universityId === pair.universityId && o.routeIds.includes(pair.routeId)));
    assert.ok(detail.onboarding?.latest.savedUniversities.every((s) => s.valid));
  });
});

/** meetta-v3 server/onboarding/repository.ts getLatestSubmission, field for field (Prisma include → SQL). */
async function studentRead(run: RunSql, sid: number) {
  const [row] = await run(m.Prisma.sql`
    SELECT s.id::text AS id, s.country_code AS "countryCode", s.high_school_graduation_year::int AS "highSchoolGraduationYear",
      s.edu_code::text AS edu, s.goal, s.birth_year::int AS "birthYear", s.grade, s.korean_level AS topik, s.english_level AS eng,
      s.timing, s.phone, s.contact_by AS "contactBy", s.passport::text AS passport,
      ARRAY(SELECT f.field::text FROM field_submissions fs JOIN fields f ON f.id = fs.field_id WHERE fs.submission_id = s.id ORDER BY fs.id) AS field,
      COALESCE((SELECT json_agg(json_build_object('universityId', us.university_id::text, 'routeId', us.route_id) ORDER BY us.id)
        FROM university_submissions us WHERE us.submission_id = s.id AND us.route_id IS NOT NULL), '[]') AS saved
    FROM onboarding_submissions s WHERE s.user_id = ${sid}::int ORDER BY s.created_at DESC, s.id DESC LIMIT 1`);
  const r = z.looseObject({}).parse(row);
  const get = (key: string) => Reflect.get(r, key);
  return {
    id: get("id"),
    countryCode: get("countryCode"),
    highSchoolGraduationYear: get("highSchoolGraduationYear"),
    answers: {
      edu: get("edu"), goal: get("goal"), field: get("field"),
      birth: get("birthYear") === null ? "" : String(get("birthYear")),
      grade: get("grade") ?? "", topik: get("topik"), eng: get("eng") ?? "", when: get("timing"),
    },
    contact: { phone: get("phone"), contactBy: get("contactBy"), passport: get("passport") },
    savedUniversities: get("saved"),
  };
}

test("replay: the same requestId and content is one row; other content or another author is REQUEST_REUSED", opts, async () => {
  await rolledBack(async (c) => {
    const sid = await c.student();
    const input = body(sid, null, { savedUniversities: c.pairs.slice(0, 2) });
    const first = await m.p.saveOnboardingForStudent(input, c.deps());
    assert.ok(first.ok && !first.replayed);
    // The retry is built on the same (now old) base: still a replay, not ANSWERS_CHANGED.
    assert.deepEqual(await m.p.saveOnboardingForStudent(input, c.deps()), { ok: true, submissionId: first.submissionId, replayed: true });
    assert.deepEqual(await m.p.saveOnboardingForStudent({ ...input, answers: { ...input.answers, when: "slow" } }, c.deps()), { ok: false, code: "REQUEST_REUSED" });
    assert.deepEqual(await m.p.saveOnboardingForStudent(input, c.deps(c.otherStaff)), { ok: false, code: "REQUEST_REUSED" });
    assert.deepEqual(await c.counts(sid), { submissions: 1, fields: 2, universities: 2, journeys: 1, active: 1 });
    assert.equal(c.logs[1], `save_onboarding_for_student student=${sid} by=${UAT_ADMIN} replayed=${first.submissionId}`);
  });
});

test("ANSWERS_CHANGED: her snapshot saved after the dialog's base; no staff row", opts, async () => {
  await rolledBack(async (c) => {
    const sid = await c.student();
    await c.journey(sid);
    const base = await c.ownSnapshot(sid, "09 1");
    await c.ownSnapshot(sid, "09 2");
    const out = await m.p.saveOnboardingForStudent(body(sid, base), c.deps());
    assert.deepEqual(out, { ok: false, code: "ANSWERS_CHANGED" });
    // A dialog opened with no snapshot while she now has one: also changed.
    assert.deepEqual(await m.p.saveOnboardingForStudent(body(sid, null), c.deps()), { ok: false, code: "ANSWERS_CHANGED" });
    const [row] = await c.run(m.Prisma.sql`SELECT count(*)::int AS n FROM onboarding_submissions WHERE user_id = ${sid}::int AND written_by IS NOT NULL`);
    assert.deepEqual(row, { n: 0 });
    assert.equal((await c.counts(sid)).submissions, 2);
  });
});

test("an empty phone carries her latest non-empty phone forward; the staff row becomes her latest", opts, async () => {
  await rolledBack(async (c) => {
    const sid = await c.student();
    await c.journey(sid);
    await c.ownSnapshot(sid, "09 555 1234");
    const base = await c.ownSnapshot(sid, "");
    const out = await m.p.saveOnboardingForStudent(body(sid, base), c.deps());
    assert.ok(out.ok);
    const latest = await studentRead(c.run, sid);
    assert.equal(latest.id, out.submissionId);
    assert.equal(latest.contact.phone, "09 555 1234");
  });
});

test("journey: created for a student with none; a closed one is never reopened (and none is added)", opts, async () => {
  await rolledBack(async (c) => {
    const fresh = await c.student();
    assert.ok((await m.p.saveOnboardingForStudent(body(fresh, null), c.deps())).ok);
    assert.deepEqual(await c.counts(fresh), { submissions: 1, fields: 2, universities: 0, journeys: 1, active: 1 });
    const closed = await c.student();
    await c.journey(closed, "closed");
    assert.ok((await m.p.saveOnboardingForStudent(body(closed, null), c.deps())).ok);
    assert.deepEqual(await c.counts(closed), { submissions: 1, fields: 2, universities: 0, journeys: 1, active: 0 });
  });
});

test("saved pairs: a dead pair is SAVED_INVALID before the write; the copied limits apply", opts, async () => {
  await rolledBack(async (c) => {
    const sid = await c.student();
    const deadPair = { universityId: c.pairs[0].universityId, routeId: "no-such-route" };
    assert.deepEqual(await m.p.saveOnboardingForStudent(body(sid, null, { savedUniversities: [c.pairs[1], deadPair] }), c.deps()), { ok: false, code: "SAVED_INVALID" });
    const four = [...c.pairs, { universityId: "999999", routeId: "x" }];
    assert.deepEqual(await m.p.saveOnboardingForStudent(body(sid, null, { savedUniversities: four }), c.deps()), { ok: false, code: "SAVED_LIMIT" });
    assert.deepEqual(await c.counts(sid), { submissions: 0, fields: 0, universities: 0, journeys: 0, active: 0 });
  });
});

test("profile: name and city written (trimmed, profile merged), detail reads them back", opts, async () => {
  await rolledBack(async (c) => {
    const sid = await c.student("claimed");
    await c.run(m.Prisma.sql`UPDATE users SET profile = '{"email":"x@example.invalid","city":"Bago"}'::jsonb WHERE id = ${sid}::int RETURNING id`);
    const out = await m.p.updateStudentProfile({ studentId: sid, name: "  Aye Aye ", city: " Mandalay " }, c.deps());
    assert.deepEqual(out, { ok: true, name: "Aye Aye", city: "Mandalay" });
    const [u] = await c.run(m.Prisma.sql`SELECT name::text, profile FROM users WHERE id = ${sid}::int`);
    assert.deepEqual(u, { name: "Aye Aye", profile: { email: "x@example.invalid", city: "Mandalay" } });
    assert.deepEqual(c.chats, [sid]);
    const detail = m.detail.rawDetail.parse(await m.detail.sqlDetailStore(c.client).find(sid));
    assert.deepEqual(detail.profile, { name: "Aye Aye", city: "Mandalay" });
    // A null profile (never written) starts from {}.
    await c.run(m.Prisma.sql`UPDATE users SET profile = NULL WHERE id = ${sid}::int RETURNING id`);
    assert.ok((await m.p.updateStudentProfile({ studentId: sid, name: "B", city: "C" }, c.deps())).ok);
    const [v] = await c.run(m.Prisma.sql`SELECT profile FROM users WHERE id = ${sid}::int`);
    assert.deepEqual(v, { profile: { city: "C" } });
    // A non-object profile ([] or a string, review 7) also starts from {}; the detail read gives no city for it.
    for (const raw of ["[]", '"x"']) {
      await c.run(m.Prisma.sql`UPDATE users SET profile = ${raw}::jsonb WHERE id = ${sid}::int RETURNING id`);
      const before = m.detail.rawDetail.parse(await m.detail.sqlDetailStore(c.client).find(sid));
      assert.equal(before.profile.city, null, raw);
      assert.deepEqual(await m.p.updateStudentProfile({ studentId: sid, name: "D", city: "E" }, c.deps()), { ok: true, name: "D", city: "E" });
      const [w] = await c.run(m.Prisma.sql`SELECT profile FROM users WHERE id = ${sid}::int`);
      assert.deepEqual(w, { profile: { city: "E" } }, raw);
    }
  });
});

test("two staff saves on one base (no active journey): the second is ANSWERS_CHANGED, one staff row", opts, async () => {
  await rolledBack(async (c) => {
    const sid = await c.student();
    await c.journey(sid, "closed");
    const first = await m.p.saveOnboardingForStudent(body(sid, null), c.deps());
    assert.ok(first.ok);
    assert.deepEqual(await m.p.saveOnboardingForStudent(body(sid, null), c.deps(c.otherStaff)), { ok: false, code: "ANSWERS_CHANGED" });
    assert.deepEqual(await c.counts(sid), { submissions: 1, fields: 2, universities: 0, journeys: 1, active: 0 });
  });
});

/** A second connection holds `lock` on UAT Student 2 (a lock only, never a write) while `body` runs; both roll back. */
async function whileHeld(lock: (t: Pick<typeof import("./db").db, "$queryRaw">) => Promise<unknown>, body: () => Promise<void>) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const holder = m.db
    .$transaction(
      async (t) => {
        await lock(t);
        locked();
        await held;
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 60_000 },
    )
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  await isLocked;
  try {
    await body();
  } finally {
    release();
    await holder;
  }
}

test("edge-cases 1: a save takes the users row FOR NO KEY UPDATE: a held users lock alone (no journey lock) makes it BUSY", opts, async () => {
  // FOR SHARE on the users row only: what a save under the old lock strength held. Two saves now conflict on
  // the users row even for a student with no active journey to lock.
  await whileHeld(
    (t) => t.$queryRaw`SELECT id FROM users WHERE id = ${UAT_STUDENT}::int FOR SHARE`,
    async () => {
      await rolledBack(async (c) => {
        const before = await c.counts(UAT_STUDENT);
        assert.deepEqual(await m.p.saveOnboardingForStudent(body(UAT_STUDENT, null), c.deps()), { ok: false, code: "BUSY" });
        assert.deepEqual(await c.counts(UAT_STUDENT), before);
        assert.deepEqual(c.logs, []);
      });
    },
  );
});

test("a held journey lock is BUSY after 5 s for both actions; nothing written", opts, async () => {
  // A second connection locks UAT Student 2's active journey (a lock only, never a write) and holds it.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked!: () => void;
  const isLocked = new Promise<void>((resolve) => (locked = resolve));
  const holder = m.db
    .$transaction(
      async (t) => {
        await t.$queryRaw`SELECT id FROM student_journeys WHERE student_id = ${UAT_STUDENT}::int AND status = 'active' FOR UPDATE`;
        locked();
        await held;
        throw new Rollback();
      },
      { maxWait: 30_000, timeout: 60_000 },
    )
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  await isLocked;
  try {
    await rolledBack(async (c) => {
      const before = await c.counts(UAT_STUDENT);
      const t0 = Date.now();
      assert.deepEqual(await m.p.saveOnboardingForStudent(body(UAT_STUDENT, null), c.deps()), { ok: false, code: "BUSY" });
      assert.ok(Date.now() - t0 >= 4_500, "waited for the 5 s lock timeout");
      assert.deepEqual(await m.p.updateStudentProfile({ studentId: UAT_STUDENT, name: "X", city: "Y" }, c.deps()), { ok: false, code: "BUSY" });
      assert.deepEqual(await c.counts(UAT_STUDENT), before);
      assert.deepEqual(c.logs, []);
      assert.deepEqual(c.chats, []);
    });
  } finally {
    release();
    await holder;
  }
});

test("read only: UAT Student 2's detail parses with latest and options (no write)", opts, async () => {
  const detail = m.detail.rawDetail.parse(await m.detail.sqlDetailStore(m.db).find(UAT_STUDENT));
  assert.equal(detail.signedUp, true);
  assert.ok(detail.savedUniversityOptions.length > 0);
  if (detail.onboarding) {
    assert.equal(typeof detail.onboarding.latest.writtenByStaff, "boolean");
    // Never the intake phone: the dialog phone is her snapshot's.
    const latest = await studentRead(m.sql.runDb, UAT_STUDENT);
    assert.equal(detail.onboarding.latest.contact.phone, latest.contact.phone);
  }
});
