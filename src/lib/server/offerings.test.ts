import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { RunSql } from "./catalog-history";
import type { OfferingSave } from "./offerings";
import type { Transact } from "./sql";

// The offering save (offerings.ts) with fake SQL runners; the real SQL runs in offerings.db.test.ts.

let offerings: typeof import("./offerings");

before(async () => {
  Object.assign(process.env, testEnv);
  offerings = await import("./offerings");
});

/** saveOffering bound to a runner; without a transact, statements run on the runner itself. */
const saver = (run: RunSql, transact: Transact = (fn) => fn(run)) => ({
  saveProgram: (input: OfferingSave) =>
    offerings.saveOffering(run, transact, input),
});

// Postgres errors as the Prisma Neon adapter reports them.
const pgError = (code: string, cause: Record<string, unknown> = {}) =>
  Object.assign(new Error("db"), {
    code: "P2010",
    meta: { driverAdapterError: { cause: { originalCode: code, ...cause } } },
  });

test("program ids: a slug of university, route and degree (26.4), with a suffix when taken", () => {
  assert.equal(
    offerings.programIdBase("Yonsei University", "d4", "language"),
    "yonsei-university-d4-language",
  );
  assert.equal(
    offerings.programIdBase("Ewha Womans Univ.", "gks_u", "bachelor"),
    "ewha-womans-univ-gks-u-bachelor",
  );
  assert.equal(
    offerings.programIdBase("Café Univ.", "d4", null),
    "cafe-univ-d4",
  );
  // Korean-only names drop out; nothing left falls back to "program".
  assert.equal(offerings.programIdBase("연세대학교", "d4", null), "d4");
  assert.equal(offerings.programIdBase("연세", "", null), "program");
  const long = offerings.programIdBase("a".repeat(90), "d4", "bachelor");
  assert.ok(long.length <= 80 && !long.endsWith("-"), long);

  assert.equal(offerings.freeProgramId("x-d4", []), "x-d4");
  assert.equal(offerings.freeProgramId("x-d4", ["x-d4"]), "x-d4-2");
  assert.equal(
    offerings.freeProgramId("x-d4", ["x-d4", "x-d4-2", "x-d4-3"]),
    "x-d4-4",
  );
});

// 26.3: removing a department whose link a plan or an employer uses refuses the whole save.

/** 26.4: the first statement of every program save: the offering lock plus the names. */
const lockRow = [{ name: "Yonsei University", routeName: "Root industry" }];
/** A writer whose save statement answers `save` (after the lock row). */
const replying = (save: unknown[]) =>
  saver(async (query) =>
    /pg_advisory_xact_lock/.test(query.text) ? lockRow : save,
  );

const editedProgram = (departments: string[]) => ({
  id: "p1",
  universityId: BigInt(7),
  expectedVersion: 1,
  program: {
    routeId: "d4",
    visaId: null,
    degree: null,
    departments,
    fields: [],
    topikRequirement: null,
    minTopik: null,
    bankProofKrw: null,
    tuitionKrw: null,
    applicationFeeKrw: null,
    deadline: null,
    rounds: null,
    selection: null,
    source: null,
    note: null,
    confirmed: false,
    checkedAt: null,
  },
  userId: 5,
});

test("a program save that would unlink an in-use department is DEPARTMENT_IN_USE with the names, in one statement", async () => {
  const statements: string[] = [];
  const writer = saver(async (query) => {
    statements.push(query.text);
    return statements.length === 1
      ? lockRow
      : [
          {
            id: null,
            version: null,
            valid: true,
            current: 1,
            duplicate: false,
            inUse: ["Global Care", "Law"],
          },
        ];
  });
  assert.deepEqual(await writer.saveProgram(editedProgram(["Korean"])), {
    departmentsInUse: ["Global Care", "Law"],
  });
  assert.equal(statements.length, 2);
  const text = statements[1];
  // The check runs in the same statement and gates the row update, so nothing is written.
  assert.match(text, /in_use AS \(/);
  assert.match(
    text,
    /UPDATE university_programs[\s\S]*AND NOT EXISTS \(SELECT 1 FROM in_use\)/,
  );
  // The silent keep is gone: the unlink deletes every link no longer listed.
  const unlink = text.match(/unlinked AS \(([\s\S]*?)RETURNING/)?.[1] ?? "";
  assert.doesNotMatch(unlink, /university_assignments|employer_departments/);
});

test("a stale save that would also unlink an in-use department is STALE_VERSION (the dialog refetches)", async () => {
  const writer = replying([
    {
      id: null,
      version: null,
      valid: true,
      current: 3,
      duplicate: false,
      inUse: ["Law"],
    },
  ]);
  assert.equal(await writer.saveProgram(editedProgram([])), "STALE_VERSION");
});

test("a program save with nothing in use returns the saved row", async () => {
  const writer = replying([
    {
      id: "p1",
      version: 2,
      valid: true,
      current: 1,
      duplicate: false,
      inUse: [],
    },
  ]);
  assert.deepEqual(await writer.saveProgram(editedProgram([])), {
    id: "p1",
    version: 2,
  });
});

test("a plan or employer link added after the statement's snapshot: the FK refusal is DEPARTMENT_IN_USE too", async () => {
  const statements: string[] = [];
  const inTransaction: boolean[] = [];
  let open = false;
  const writer = saver(
    async (query) => {
      statements.push(query.text);
      inTransaction.push(open);
      if (statements.length === 1) return lockRow;
      if (statements.length === 2)
        throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
      return [{ inUse: ["Global Care"] }];
    },
    async (fn) => {
      open = true;
      try {
        return await fn(async (query) => {
          statements.push(query.text);
          inTransaction.push(open);
          if (statements.length === 1) return lockRow;
          throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
        });
      } finally {
        open = false;
      }
    },
  );
  assert.deepEqual(await writer.saveProgram(editedProgram(["Korean"])), {
    departmentsInUse: ["Global Care"],
  });
  // The third statement only reads which removed links are in use, after the rollback.
  assert.deepEqual(inTransaction, [true, true, false]);
  assert.match(statements[2] ?? "", /in_use AS \(/);
  assert.doesNotMatch(statements[2] ?? "", /INSERT|UPDATE|DELETE/);
});

// ---- 26.4: the server names an offering; one live offering per university, route and degree ----

const newProgram = (degree: "associate" | "language" | null) => ({
  ...editedProgram([]),
  id: null,
  expectedVersion: null,
  program: { ...editedProgram([]).program, degree },
});
const movedProgram = (degree: "bachelor" | null) => ({
  ...editedProgram([]),
  program: { ...editedProgram([]).program, degree },
});
const saveRow = (row: Record<string, unknown>) => [
  {
    id: null,
    version: null,
    valid: true,
    current: null,
    duplicate: false,
    inUse: [],
    ...row,
  },
];

function recordingWriter(replies: unknown[][]) {
  const queries: { text: string; values: unknown[]; inTx: boolean }[] = [];
  let inTx = false;
  const run = async (query: { text: string; values: unknown[] }) => {
    queries.push({ text: query.text, values: query.values, inTx });
    return replies[queries.length - 1] ?? [];
  };
  const writer = saver(run, async (fn) => {
    inTx = true;
    try {
      return await fn(run);
    } finally {
      inTx = false;
    }
  });
  return { writer, queries };
}

test('programDisplayName: the route name, then " · " and the degree word; an unknown code as is', () => {
  const name = offerings.programDisplayName;
  assert.equal(
    name("D-4 Language Program", "bachelor"),
    "D-4 Language Program · Bachelor",
  );
  assert.equal(name("R", "language"), "R · Language");
  assert.equal(name("R", "associate"), "R · Associate");
  assert.equal(name("R", "master"), "R · Master");
  assert.equal(name("R", "phd"), "R · PhD");
  assert.equal(name("R", "diploma"), "R · diploma");
  assert.equal(name("Root industry", null), "Root industry");
});

test("programDisplayName fits programs.name (120 characters): the route part is shortened, the degree kept", () => {
  const long = "x".repeat(113) + " " + "y".repeat(6);
  const built = offerings.programDisplayName("r".repeat(120), "bachelor");
  assert.equal([...built].length, 120);
  assert.ok(built.endsWith("r · Bachelor"), built);
  // Trailing spaces left by the cut go.
  const spaced = offerings.programDisplayName(long, "phd");
  assert.ok([...spaced].length <= 120 && !spaced.includes("  "), spaced);
  assert.ok(spaced.endsWith("x · PhD"), spaced);
  // Characters, not UTF-16 units: a cut never splits an emoji.
  const emoji = offerings.programDisplayName("😀".repeat(120), "master");
  assert.equal([...emoji].length, 120);
  assert.ok(!emoji.includes("\uFFFD") && emoji.endsWith("😀 · Master"));
  assert.equal(
    offerings.programDisplayName("r".repeat(120), null),
    "r".repeat(120),
  );
});

test("a new offering: lock, names, ids and the save all run in one transaction; name = route · degree word; id suffixed when taken", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    [{ id: "yonsei-university-d4-associate" }],
    saveRow({ id: "yonsei-university-d4-associate-2", version: 1 }),
  ]);
  assert.deepEqual(await writer.saveProgram(newProgram("associate")), {
    id: "yonsei-university-d4-associate-2",
    version: 1,
  });
  assert.ok(queries.every((q) => q.inTx));
  // The lock is keyed on university, route and degree; the route's English name, else its id.
  assert.match(queries[0].text, /pg_advisory_xact_lock\(hashtextextended\(/);
  assert.ok(queries[0].values.includes("offering:7:d4:associate"));
  assert.match(
    queries[0].text,
    /COALESCE\(NULLIF\(btrim\(r\.name_en\), ''\), r\.id\)/,
  );
  assert.ok(queries[1].values.includes("yonsei-university-d4-associate%"));
  const save = queries[2];
  assert.match(save.text, /INSERT INTO programs \(id, name\)/);
  assert.ok(save.values.includes("Root industry · Associate"));
  assert.ok(save.values.includes("yonsei-university-d4-associate-2"));
  assert.match(save.text, /'name', \$\d+::text/);
});

test("a new offering without a degree is named after the route alone and locks on an empty degree", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    [],
    saveRow({ id: "yonsei-university-d4", version: 1 }),
  ]);
  assert.deepEqual(await writer.saveProgram(newProgram(null)), {
    id: "yonsei-university-d4",
    version: 1,
  });
  assert.ok(queries[0].values.includes("offering:7:d4:"));
  assert.ok(queries[2].values.includes("Root industry"));
  assert.ok(
    !queries[2].values.some((v) => typeof v === "string" && v.includes(" · ")),
  );
});

test("a new offering that duplicates a live one (same university, route, degree) is DUPLICATE_OFFERING; the insert is gated in the statement", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    [],
    saveRow({ duplicate: true }),
  ]);
  assert.equal(
    await writer.saveProgram(newProgram("language")),
    "DUPLICATE_OFFERING",
  );
  const text = queries[2].text;
  const dup = text.match(/dup AS \(([\s\S]*?)\), ok AS/)?.[1] ?? "";
  assert.match(dup, /x\.retired_at IS NULL/);
  assert.match(dup, /x\.degree IS NOT DISTINCT FROM \$\d+::text/);
  assert.match(dup, /x\.university_id = \$\d+::bigint/);
  assert.match(dup, /x\.id <> \$\d+/);
  // Nothing is written: the programs insert and so the offering insert need it false.
  assert.match(
    text,
    /INSERT INTO programs \(id, name\) SELECT [\s\S]*? FROM ok WHERE valid AND NOT \(SELECT taken FROM dup\)/,
  );
});

test("a new offering on an unknown route: the name falls back to the route id and the save is INVALID", async () => {
  const { writer, queries } = recordingWriter([
    [{ name: "Yonsei University", routeName: null }],
    [],
    saveRow({ valid: false }),
  ]);
  assert.equal(await writer.saveProgram(newProgram(null)), "INVALID");
  assert.ok(queries[2].values.includes("d4"));
});

test("a new offering at an unknown university is NOT_FOUND before anything is written", async () => {
  const { writer, queries } = recordingWriter([
    [{ name: null, routeName: "Root industry" }],
  ]);
  assert.equal(await writer.saveProgram(newProgram(null)), "NOT_FOUND");
  assert.equal(queries.length, 1);
});

test("an edit renames only when the route or degree changes; history records the name actually stored", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    saveRow({ id: "p1", version: 2, current: 1 }),
  ]);
  assert.deepEqual(await writer.saveProgram(movedProgram("bachelor")), {
    id: "p1",
    version: 2,
  });
  assert.ok(queries.every((q) => q.inTx));
  const { text, values } = queries[1];
  assert.doesNotMatch(text, /INSERT INTO programs/);
  // The rebuilt name, written only when the stored row's route or degree differs.
  assert.ok(values.includes("Root industry · Bachelor"));
  const named = text.match(/named AS \(([\s\S]*?)RETURNING/)?.[1] ?? "";
  assert.match(named, /UPDATE programs n SET name = \$\d+/);
  assert.match(named, /AND \(SELECT moved FROM moved\)/);
  assert.match(
    text,
    /moved[\s\S]*NOT EXISTS \(SELECT 1 FROM university_programs o WHERE o\.id = \$\d+\s+AND o\.route_id = \$\d+ AND o\.degree IS NOT DISTINCT FROM \$\d+::text\)/,
  );
  // After = the new name when renamed, else the stored one.
  assert.match(
    text,
    /'name', COALESCE\(\(SELECT name::text FROM named\), \(SELECT n\.name::text FROM programs n WHERE n\.id = s\.program_id\)\)/,
  );
});

test("an edit moving onto a live offering's university, route and degree is DUPLICATE_OFFERING; staying put is never refused", async () => {
  const { writer, queries } = recordingWriter([
    lockRow,
    saveRow({ current: 1, duplicate: true }),
  ]);
  assert.equal(
    await writer.saveProgram(movedProgram(null)),
    "DUPLICATE_OFFERING",
  );
  const text = queries[1].text;
  // Only a move is checked, so legacy duplicates stay editable; the update is gated on it.
  assert.match(text, /dup AS \([\s\S]*AND \(SELECT moved FROM moved\)/);
  assert.match(
    text,
    /UPDATE university_programs[\s\S]*AND NOT \(SELECT taken FROM dup\)/,
  );
  // A stale or unknown edit reports that first.
  const stale = recordingWriter([
    lockRow,
    saveRow({ current: 3, duplicate: true }),
  ]);
  assert.equal(
    await stale.writer.saveProgram(movedProgram(null)),
    "STALE_VERSION",
  );
  const gone = recordingWriter([
    lockRow,
    saveRow({ current: null, duplicate: true }),
  ]);
  assert.equal(await gone.writer.saveProgram(movedProgram(null)), "NOT_FOUND");
});

test("a unique-key race on create retries the whole transaction, at most three times", async () => {
  let saves = 0;
  const writer = saver(async (query) => {
    if (/pg_advisory_xact_lock/.test(query.text)) return lockRow;
    if (/SELECT id FROM programs WHERE id LIKE/.test(query.text)) return [];
    saves++;
    throw pgError("23505", { kind: "UniqueConstraintViolation" });
  });
  await assert.rejects(writer.saveProgram(newProgram(null)));
  assert.equal(saves, 3);
});

// N2: a rolled-back save is retried whole when the refusal was a race, not a real refusal.

/** A transact that counts attempts and runs each on the runner. */
function attempts(answer: (attempt: number, text: string) => unknown[]) {
  let attempt = 0;
  const texts: string[][] = [];
  const run: RunSql = async (query) => {
    texts[attempt - 1]?.push(query.text);
    return answer(attempt, query.text);
  };
  const transact: Transact = async (fn) => {
    attempt++;
    texts.push([]);
    return fn(run);
  };
  return { writer: saver(run, transact), texts, count: () => attempt };
}

test("an FK refusal with no in-use link removed retries the transaction; the retry's save wins", async () => {
  const { writer, count } = attempts((attempt, text) => {
    if (/pg_advisory_xact_lock/.test(text)) return lockRow;
    if (/in_use AS \(/.test(text) && !/saved AS/.test(text))
      return [{ inUse: [] }];
    if (attempt === 1)
      throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
    return saveRow({ id: "p1", version: 2, current: 1 });
  });
  assert.deepEqual(await writer.saveProgram(editedProgram(["Korean"])), {
    id: "p1",
    version: 2,
  });
  assert.equal(count(), 2);
});

test("an FK refusal with nothing in use on every attempt is thrown after three", async () => {
  const { writer, count } = attempts((_attempt, text) => {
    if (/pg_advisory_xact_lock/.test(text)) return lockRow;
    if (/in_use AS \(/.test(text) && !/saved AS/.test(text))
      return [{ inUse: [] }];
    throw pgError("23503", { kind: "ForeignKeyConstraintViolation" });
  });
  await assert.rejects(writer.saveProgram(editedProgram(["Korean"])), /db/);
  assert.equal(count(), 3);
});

test("a deadlock victim (40P01) retries the whole transaction; the retry's save wins", async () => {
  const { writer, count } = attempts((attempt, text) => {
    if (/pg_advisory_xact_lock/.test(text)) return lockRow;
    if (attempt === 1) throw pgError("40P01");
    return saveRow({ id: "p1", version: 2, current: 1 });
  });
  assert.deepEqual(await writer.saveProgram(editedProgram([])), {
    id: "p1",
    version: 2,
  });
  assert.equal(count(), 2);
});

test("a deadlock on every attempt is thrown after three", async () => {
  const { writer, count } = attempts((_attempt, text) => {
    if (/pg_advisory_xact_lock/.test(text)) return lockRow;
    throw pgError("40P01");
  });
  await assert.rejects(writer.saveProgram(editedProgram([])), /db/);
  assert.equal(count(), 3);
});
