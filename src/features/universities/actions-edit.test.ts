import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  createTestAuth,
  insertUser,
  signIn,
} from "@/lib/server/auth-test-utils";
import type {
  CatalogEditActions,
  CatalogEditWriter,
} from "@/lib/server/catalog";
import type {
  OfferingInput,
  SaveProgramInput,
  UniversityFields,
} from "./catalog-schemas";

// The 17.3 action logic from src/lib/server/catalog.ts, bound to a real Better Auth session and
// an in-memory catalog whose writer keeps the database's rules (version check, case-insensitive
// names, route/visa/field codes, new ids never reused, departments linked by name in any case).
// The SQL itself ran against a local Postgres (see docs/history.md, 17.3).

type University = UniversityFields & {
  id: string;
  version: number;
  updatedBy: number | null;
};
type Program = OfferingInput & {
  id: string;
  /** programs.name, as the writer stores it (26.4). */
  name: string;
  universityId: string;
  departmentIds: string[];
  version: number;
  updatedBy: number | null;
  retiredAt: string | null;
  retiredBy: number | null;
};

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let universities: Map<string, University>;
let programs: Map<string, Program>;
let departments: Map<string, string>; // id → name
/** 26.3: department ids a student plan or an employer uses, per program id. */
let inUse: Map<string, Set<string>>;
let logged: string[];
let actions: CatalogEditActions;
let catalog: typeof import("@/lib/server/catalog");
let offerings: typeof import("@/lib/server/offerings");

const ROUTES = new Set(["d4", "d2", "gks_u"]);
const ROUTE_NAMES: Record<string, string> = { d4: "D-4 Language Program" };
const VISAS = new Set(["D-4-1", "D-2-2"]);
const FIELDS = new Set(["it", "care", "kor", "biz"]);

const facts: UniversityFields = {
  name: "Sogang University",
  nameKo: "서강대학교",
  city: "Seoul",
  region: "capital",
  ownership: "private",
  regionalVisa: false,
  intakeLabel: null,
  applicationOpens: null,
  applicationCloses: null,
  interviewNote: null,
  resultNote: null,
  tuitionDeadlineNote: null,
  admissionCertificateNote: null,
  orientationNote: null,
  documents: null,
  legalization: null,
  contactOffice: null,
  contactChannel: null,
  contactLast: null,
  guidelineUrl: null,
};
const program: OfferingInput = {
  routeId: "d4",
  visaId: "D-4-1",
  degree: "language",
  departments: ["Korean"],
  fields: ["kor"],
  topikRequirement: null,
  minTopik: null,
  bankProofKrw: 10000000,
  tuitionKrw: 1800000,
  applicationFeeKrw: 60000,
  deadline: "2027-01-15",
  rounds: "Spring, Summer, Fall, Winter",
  selection: null,
  source: "https://example.test/klec",
  note: null,
  confirmed: true,
  checkedAt: "2026-11-30",
};

function departmentIdFor(name: string) {
  for (const [id, existing] of departments)
    if (existing.toLowerCase() === name.toLowerCase()) return id;
  const id = `dep-${departments.size + 1}`;
  departments.set(id, name);
  return id;
}

const writer: CatalogEditWriter = {
  async saveUniversity({ id, expectedVersion, fields, userId }) {
    const key = id === null ? null : String(id);
    const current = key === null ? undefined : universities.get(key);
    if (key !== null && !current) return "NOT_FOUND";
    if (current && current.version !== expectedVersion) return "STALE_VERSION";
    for (const other of universities.values())
      if (
        other.id !== key &&
        other.name.toLowerCase() === fields.name.toLowerCase()
      )
        return "DUPLICATE_NAME";
    const saved: University = {
      ...fields,
      id: key ?? String(universities.size + 100),
      version: current ? current.version + 1 : 1,
      updatedBy: userId,
    };
    universities.set(saved.id, saved);
    return { id: saved.id, version: saved.version };
  },
  async saveProgram({ id, universityId, expectedVersion, program: p, userId }) {
    const university = universities.get(String(universityId));
    if (!university) return "NOT_FOUND";
    const current = id === null ? undefined : programs.get(id);
    if (id !== null && current?.universityId !== university.id)
      return "NOT_FOUND";
    if (
      !ROUTES.has(p.routeId) ||
      (p.visaId !== null && !VISAS.has(p.visaId)) ||
      p.fields.some((field) => !FIELDS.has(field))
    )
      return "INVALID";
    if (current && current.version !== expectedVersion) return "STALE_VERSION";
    // 26.4: a create or a move onto a live offering's university, route and degree is refused.
    const moved =
      !current || current.routeId !== p.routeId || current.degree !== p.degree;
    if (
      moved &&
      [...programs.values()].some(
        (other) =>
          other.id !== id &&
          other.retiredAt === null &&
          other.universityId === university.id &&
          other.routeId === p.routeId &&
          other.degree === p.degree,
      )
    )
      return "DUPLICATE_OFFERING";
    // 26.3: unlinking a department a plan or an employer uses refuses the whole save.
    const keep = new Set(p.departments.map((name) => name.toLowerCase()));
    const blocked = (current?.departmentIds ?? [])
      .filter((dep) => inUse.get(current?.id ?? "")?.has(dep))
      .map((dep) => departments.get(dep) ?? dep)
      .filter((name) => !keep.has(name.toLowerCase()))
      .sort();
    if (blocked.length > 0) return { departmentsInUse: blocked };
    const newId =
      id ??
      offerings.freeProgramId(
        offerings.programIdBase(university.name, p.routeId, p.degree),
        programs.keys(),
      );
    const saved: Program = {
      ...p,
      id: newId,
      name: moved
        ? offerings.programDisplayName(
            ROUTE_NAMES[p.routeId] ?? p.routeId,
            p.degree,
          )
        : current.name,
      universityId: university.id,
      departmentIds: p.departments.map(departmentIdFor),
      version: current ? current.version + 1 : 1,
      updatedBy: userId,
      retiredAt: current?.retiredAt ?? null,
      retiredBy: current?.retiredBy ?? null,
    };
    programs.set(newId, saved);
    return { id: newId, version: saved.version };
  },
  async setProgramRetired({ id, expectedVersion, retired, userId }) {
    const current = programs.get(id);
    if (!current) return "NOT_FOUND";
    if (current.version !== expectedVersion) return "STALE_VERSION";
    const version = current.version + 1;
    programs.set(id, {
      ...current,
      version,
      updatedBy: userId,
      retiredAt: retired ? "2026-11-30T08:00:00.000Z" : null,
      retiredBy: retired ? userId : null,
    });
    return { version };
  },
};

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  catalog = await import("@/lib/server/catalog");
  offerings = await import("@/lib/server/offerings");
  universities = new Map([
    [
      "7",
      {
        ...facts,
        id: "7",
        name: "Yonsei University",
        version: 1,
        updatedBy: null,
      },
    ],
  ]);
  programs = new Map();
  departments = new Map([["dep-1", "Korean Language"]]);
  inUse = new Map();
  logged = [];
  const { createStaffGuards } = await import("@/lib/server/staff");
  actions = catalog.createCatalogEditActions({
    requireStaff: createStaffGuards(() =>
      t.auth.api.getSession({ headers: requestHeaders }),
    ).requireStaff,
    writer,
    log: (line) => void logged.push(line),
  });
});

async function signInAs(role: string) {
  const user = await insertUser(t.auth, {
    email: `${role}@meetta.test`,
    role,
    password: "correct-horse",
  });
  requestHeaders = await signIn(t.auth, `${role}@meetta.test`, "correct-horse");
  return Number(user.id);
}

async function redirectTarget(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const digest =
      error instanceof Error ? Reflect.get(error, "digest") : undefined;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT"))
      return digest.split(";")[2];
    throw error;
  }
  return null;
}

const addProgram = (p: Partial<OfferingInput> = {}) =>
  actions.saveProgram({ universityId: "7", program: { ...program, ...p } });

test("signed-out and student callers are sent to /login and nothing is written", async () => {
  for (const role of [null, "student"]) {
    if (role) {
      await signInAs("admin");
      const row = t.store.user.find((u) => u.email === "admin@meetta.test");
      assert.ok(row);
      row.role = role;
    }
    for (const run of [
      () => actions.saveUniversity({ fields: facts }),
      () => addProgram(),
      () => actions.retireProgram({ id: "x", expectedVersion: 1 }),
      () => actions.restoreProgram({ id: "x", expectedVersion: 1 }),
    ])
      assert.equal(await redirectTarget(run), "/login", String(role));
  }
  assert.equal(universities.size, 1);
  assert.equal(programs.size, 0);
  assert.deepEqual(logged, []);
});

test("a new university gets version 1 and the session user; the name is trimmed", async () => {
  const userId = await signInAs("admin");
  const result = await actions.saveUniversity({
    fields: { ...facts, name: "  Sogang University " },
    // Never trusted: the author comes from the session.
    updatedBy: 999,
  } as never);
  assert.ok(result.ok);
  assert.equal(result.version, 1);
  const saved = universities.get(result.id);
  assert.equal(saved?.name, "Sogang University");
  assert.equal(saved?.updatedBy, userId);
  assert.deepEqual(logged, [
    `catalog.university_save actor=${userId} university=${result.id} version=1`,
  ]);
});

test("a university name already in use, in any case, is DUPLICATE_NAME", async () => {
  await signInAs("admin");
  for (const name of [
    "Yonsei University",
    "YONSEI university",
    " yonsei university ",
  ])
    assert.deepEqual(
      await actions.saveUniversity({ fields: { ...facts, name } }),
      { ok: false, error: "DUPLICATE_NAME" },
      name,
    );
  // Renaming a university to its own name in another case is fine.
  assert.deepEqual(
    await actions.saveUniversity({
      id: "7",
      expectedVersion: 1,
      fields: { ...facts, name: "YONSEI University" },
    }),
    { ok: true, id: "7", version: 2 },
  );
  assert.equal(universities.size, 1);
});

test("two edits of the same university version: the second is STALE_VERSION and nothing is overwritten", async () => {
  await signInAs("super_admin");
  const edit = (city: string) =>
    actions.saveUniversity({
      id: "7",
      expectedVersion: 1,
      fields: { ...facts, name: "Yonsei University", city },
    });
  assert.deepEqual(await edit("Seoul"), { ok: true, id: "7", version: 2 });
  assert.deepEqual(await edit("Wonju"), { ok: false, error: "STALE_VERSION" });
  assert.equal(universities.get("7")?.city, "Seoul");
  assert.equal(logged.length, 1);
});

test("editing an unknown university is NOT_FOUND", async () => {
  await signInAs("admin");
  assert.deepEqual(
    await actions.saveUniversity({
      id: "999",
      expectedVersion: 1,
      fields: facts,
    }),
    { ok: false, error: "NOT_FOUND" },
  );
});

test("invalid university input is INVALID and nothing is written", async () => {
  await signInAs("admin");
  const invalid: unknown[] = [
    { fields: { ...facts, name: "" } },
    { fields: { ...facts, name: "   " } },
    { fields: { ...facts, name: "x".repeat(201) } },
    { fields: { ...facts, nameKo: " " } },
    { fields: { ...facts, region: "metro" } },
    { fields: { ...facts, ownership: "state" } },
    { fields: { ...facts, regionalVisa: null } },
    { id: "7", fields: facts },
    { id: "abc", expectedVersion: 1, fields: facts },
    { id: "0", expectedVersion: 1, fields: facts },
    { id: "99999999999999999999", expectedVersion: 1, fields: facts },
    { id: "7", expectedVersion: 0, fields: facts },
    null,
  ];
  for (const input of invalid)
    assert.deepEqual(
      await actions.saveUniversity(input as never),
      { ok: false, error: "INVALID" },
      JSON.stringify(input),
    );
  assert.equal(universities.size, 1);
  assert.equal(universities.get("7")?.version, 1);
});

test("a new program gets a slug id from university, route and degree, version 1, and a suffix on collision", async () => {
  const userId = await signInAs("admin");
  const first = await addProgram();
  assert.deepEqual(first, {
    ok: true,
    id: "yonsei-university-d4-language",
    version: 1,
  });
  assert.equal(
    programs.get(first.ok ? first.id : "")?.name,
    "D-4 Language Program · Language",
  );
  // Once retired, the same offering can be added again, and never reuses the id.
  assert.ok(first.ok);
  assert.ok(
    (await actions.retireProgram({ id: first.id, expectedVersion: 1 })).ok,
  );
  logged = logged.filter((line) => !line.includes("program_retire"));
  const second = await addProgram();
  assert.ok(second.ok);
  assert.equal(second.id, "yonsei-university-d4-language-2");
  // No degree: university and route only.
  const third = await addProgram({ degree: null });
  assert.ok(third.ok);
  assert.equal(third.id, "yonsei-university-d4");
  assert.equal(programs.get(second.id)?.updatedBy, userId);
  assert.deepEqual(logged, [
    `catalog.program_save actor=${userId} program=${first.ok && first.id} version=1`,
    `catalog.program_save actor=${userId} program=${second.id} version=1`,
    `catalog.program_save actor=${userId} program=${third.id} version=1`,
  ]);
});

test("26.4: a second live offering with the same university, route and degree is DUPLICATE_OFFERING; nothing written or logged", async () => {
  await signInAs("admin");
  const first = await addProgram();
  assert.ok(first.ok);
  logged = [];
  assert.deepEqual(await addProgram({ note: "again" }), {
    ok: false,
    error: "DUPLICATE_OFFERING",
  });
  // No degree equals no degree.
  assert.ok((await addProgram({ degree: null })).ok);
  assert.deepEqual(await addProgram({ degree: null }), {
    ok: false,
    error: "DUPLICATE_OFFERING",
  });
  // Another route or another university is fine.
  assert.ok((await addProgram({ routeId: "d2" })).ok);
  assert.equal(programs.size, 3);
  assert.equal(logged.length, 2);
});

test("26.4: an edit moving onto a live offering is DUPLICATE_OFFERING; an edit that stays put is never refused", async () => {
  await signInAs("admin");
  const a = await addProgram();
  const b = await addProgram({ degree: "bachelor" });
  assert.ok(a.ok && b.ok);
  const edit = (id: string, patch: Partial<OfferingInput>) =>
    actions.saveProgram({
      id,
      universityId: "7",
      expectedVersion: programs.get(id)?.version ?? 0,
      program: { ...program, ...patch },
    });
  assert.deepEqual(await edit(b.id, { degree: "language" }), {
    ok: false,
    error: "DUPLICATE_OFFERING",
  });
  assert.equal(programs.get(b.id)?.degree, "bachelor");
  assert.equal((await edit(b.id, { degree: "bachelor", note: "x" })).ok, true);
});

test("26.4: an edit rebuilds the name when the route or degree changes and keeps it otherwise", async () => {
  await signInAs("admin");
  const added = await addProgram();
  assert.ok(added.ok);
  const edit = (patch: Partial<OfferingInput>) =>
    actions.saveProgram({
      id: added.id,
      universityId: "7",
      expectedVersion: programs.get(added.id)?.version ?? 0,
      program: { ...program, ...patch },
    });
  const stored = programs.get(added.id);
  assert.ok(stored);
  programs.set(added.id, { ...stored, name: "Legacy sheet name" });
  assert.ok((await edit({ note: "same route and degree" })).ok);
  assert.equal(programs.get(added.id)?.name, "Legacy sheet name");
  assert.ok((await edit({ degree: "master" })).ok);
  assert.equal(programs.get(added.id)?.name, "D-4 Language Program · Master");
  assert.ok((await edit({ degree: "master", routeId: "d2" })).ok);
  assert.equal(programs.get(added.id)?.name, "d2 · Master");
});

test("26.4: an old client's program name is ignored, on add and on edit; the writer never sees it", async () => {
  await signInAs("admin");
  const seen: unknown[] = [];
  const spy = catalog.createCatalogEditActions({
    requireStaff: async () => ({ userId: 1 }),
    writer: {
      ...writer,
      saveProgram: async (input) => {
        seen.push(input.program);
        return writer.saveProgram(input);
      },
    },
    log: () => {},
  });
  // Any name, even one the old schema refused, is stripped, not INVALID.
  const names = ["Old typed name", "", null, "x".repeat(500)];
  const degrees = ["associate", "bachelor", "master", "phd"] as const;
  for (const [i, name] of names.entries()) {
    const added = await spy.saveProgram({
      universityId: "7",
      program: { ...program, degree: degrees[i], name },
    } as never);
    assert.equal(added.ok, true, String(name));
  }
  const added = await spy.saveProgram({ universityId: "7", program });
  assert.ok(added.ok);
  const edited = await spy.saveProgram({
    id: added.id,
    universityId: "7",
    expectedVersion: 1,
    program: { ...program, name: "Renamed" },
  } as never);
  assert.deepEqual(edited, { ok: true, id: added.id, version: 2 });
  assert.ok(
    seen.length === 6 && seen.every((p) => !Object.hasOwn(Object(p), "name")),
  );
});

test("a program at an unknown university is NOT_FOUND", async () => {
  await signInAs("admin");
  assert.deepEqual(
    await actions.saveProgram({ universityId: "999", program }),
    { ok: false, error: "NOT_FOUND" },
  );
});

test("departments link to existing names in any case, new names create a department, and duplicates collapse", async () => {
  await signInAs("admin");
  const result = await addProgram({
    departments: ["korean language", "Nursing", " nursing ", "NURSING"],
  });
  assert.ok(result.ok);
  assert.deepEqual(programs.get(result.id)?.departmentIds, ["dep-1", "dep-2"]);
  assert.deepEqual([...departments.values()], ["Korean Language", "Nursing"]);
});

test("an edit replaces departments and fields and bumps the version", async () => {
  await signInAs("admin");
  const added = await addProgram({
    departments: ["Korean", "IT"],
    fields: ["kor", "it"],
  });
  assert.ok(added.ok);
  const edited = await actions.saveProgram({
    id: added.id,
    universityId: "7",
    expectedVersion: 1,
    program: { ...program, departments: ["IT"], fields: [] },
  });
  assert.deepEqual(edited, { ok: true, id: added.id, version: 2 });
  const saved = programs.get(added.id);
  assert.deepEqual([saved?.departments, saved?.fields], [["IT"], []]);
});

test("removing a department a plan or an employer uses is DEPARTMENT_IN_USE with its names; nothing written or logged (26.3)", async () => {
  await signInAs("admin");
  const added = await addProgram({ departments: ["Global Care", "Law", "IT"] });
  assert.ok(added.ok);
  const saved = programs.get(added.id);
  inUse.set(added.id, new Set(saved?.departmentIds.slice(0, 2)));
  logged = [];
  const edit = (departments: string[]) =>
    actions.saveProgram({
      id: added.id,
      universityId: "7",
      expectedVersion: 1,
      program: { ...program, note: "edited", departments },
    });
  assert.deepEqual(await edit(["IT"]), {
    ok: false,
    error: "DEPARTMENT_IN_USE",
    departments: ["Global Care", "Law"],
  });
  assert.deepEqual(logged, []);
  assert.deepEqual(programs.get(added.id), saved);
  // A case-only change keeps it; removing only the unused one saves.
  assert.deepEqual(await edit(["global care", "Law"]), {
    ok: true,
    id: added.id,
    version: 2,
  });
});

test("two edits of the same program version: the second is STALE_VERSION and nothing is overwritten", async () => {
  await signInAs("admin");
  const added = await addProgram();
  assert.ok(added.ok);
  const edit = (note: string) =>
    actions.saveProgram({
      id: added.id,
      universityId: "7",
      expectedVersion: 1,
      program: { ...program, note },
    });
  assert.equal((await edit("first")).ok, true);
  assert.deepEqual(await edit("second"), { ok: false, error: "STALE_VERSION" });
  assert.equal(programs.get(added.id)?.note, "first");
});

test("editing a program under another university or an unknown id is NOT_FOUND", async () => {
  await signInAs("admin");
  const added = await addProgram();
  assert.ok(added.ok);
  universities.set("8", { ...facts, id: "8", version: 1, updatedBy: null });
  for (const [id, universityId] of [
    [added.id, "8"],
    ["nope", "7"],
  ] as const)
    assert.deepEqual(
      await actions.saveProgram({
        id,
        universityId,
        expectedVersion: 1,
        program,
      }),
      { ok: false, error: "NOT_FOUND" },
    );
});

test("invalid program input is INVALID and nothing is written", async () => {
  await signInAs("admin");
  const invalid: Partial<Record<keyof OfferingInput, unknown>>[] = [
    { routeId: "nope" },
    { routeId: "" },
    { visaId: "E-9" },
    { fields: ["cooking"] },
    { fields: ["any"] },
    { degree: "diploma" },
    { minTopik: 7 },
    { minTopik: -0.5 },
    { minTopik: 2.3 },
    { bankProofKrw: -1 },
    { tuitionKrw: 1.5 },
    { applicationFeeKrw: Number.MAX_SAFE_INTEGER + 2 },
    { bankProofKrw: "1000" },
    { deadline: "2027-02-30" },
    { checkedAt: "30/11/2026" },
    { departments: Array.from({ length: 21 }, (_, i) => `D${i}`) },
    { departments: [""] },
    { departments: ["x".repeat(161)] },
    { note: "x".repeat(2001) },
    { source: "x".repeat(501) },
    { rounds: "x".repeat(201) },
    { topikRequirement: "x".repeat(201) },
    { confirmed: null },
  ];
  for (const fields of invalid)
    assert.deepEqual(
      await addProgram(fields as Partial<OfferingInput>),
      { ok: false, error: "INVALID" },
      JSON.stringify(fields),
    );
  for (const input of [
    { universityId: "abc", program },
    { id: "x", universityId: "7", program },
    { id: "x", universityId: "7", expectedVersion: 0, program },
  ])
    assert.deepEqual(
      await actions.saveProgram(input as SaveProgramInput),
      { ok: false, error: "INVALID" },
      JSON.stringify(input),
    );
  assert.equal(programs.size, 0);
  assert.deepEqual(logged, []);
});

test("blank optional text is stored as null; other text is stored as typed", async () => {
  await signInAs("admin");
  const added = await addProgram({
    note: "   ",
    source: " as typed ",
    minTopik: 6,
    fields: [],
  });
  assert.ok(added.ok);
  const saved = programs.get(added.id);
  assert.deepEqual(
    [saved?.note, saved?.source, saved?.minTopik],
    [null, " as typed ", 6],
  );
});

test("retire sets and restore clears retired_at and retired_by, each bumping the version", async () => {
  const userId = await signInAs("admin");
  const added = await addProgram();
  assert.ok(added.ok);
  assert.deepEqual(
    await actions.retireProgram({ id: added.id, expectedVersion: 1 }),
    {
      ok: true,
      version: 2,
    },
  );
  assert.deepEqual(
    [programs.get(added.id)?.retiredAt, programs.get(added.id)?.retiredBy],
    ["2026-11-30T08:00:00.000Z", userId],
  );
  // A stale retire or restore changes nothing.
  assert.deepEqual(
    await actions.restoreProgram({ id: added.id, expectedVersion: 1 }),
    {
      ok: false,
      error: "STALE_VERSION",
    },
  );
  assert.deepEqual(
    await actions.restoreProgram({ id: added.id, expectedVersion: 2 }),
    {
      ok: true,
      version: 3,
    },
  );
  assert.deepEqual(
    [programs.get(added.id)?.retiredAt, programs.get(added.id)?.retiredBy],
    [null, null],
  );
  assert.deepEqual(logged.slice(1), [
    `catalog.program_retire actor=${userId} program=${added.id} version=2`,
    `catalog.program_restore actor=${userId} program=${added.id} version=3`,
  ]);
});

test("retiring an unknown program is NOT_FOUND; bad input is INVALID", async () => {
  await signInAs("admin");
  assert.deepEqual(
    await actions.retireProgram({ id: "nope", expectedVersion: 1 }),
    {
      ok: false,
      error: "NOT_FOUND",
    },
  );
  for (const input of [
    { id: "", expectedVersion: 1 },
    { id: "x", expectedVersion: 0 },
    {},
  ])
    assert.deepEqual(await actions.retireProgram(input as never), {
      ok: false,
      error: "INVALID",
    });
});

// ---- 17.4: university page data ----

test("the page data saves with the university and its version bump", async () => {
  await signInAs("admin");
  const result = await actions.saveUniversity({
    id: "7",
    expectedVersion: 1,
    fields: {
      ...facts,
      name: "Yonsei University",
      intakeLabel: " Spring 2027 ",
      applicationOpens: "2026-11-01",
      applicationCloses: "2027-01-15",
      documents: "Passport",
      contactOffice: "   ",
      guidelineUrl: "https://example.test/guide.pdf",
    },
  });
  assert.deepEqual(result, { ok: true, id: "7", version: 2 });
  const saved = universities.get("7");
  assert.deepEqual(
    [
      saved?.intakeLabel,
      saved?.applicationCloses,
      saved?.documents,
      saved?.contactOffice,
      saved?.guidelineUrl,
    ],
    [
      "Spring 2027",
      "2027-01-15",
      "Passport",
      null,
      "https://example.test/guide.pdf",
    ],
  );
});

test("a non-https link, closes before opens or over-long text is INVALID and nothing is written", async () => {
  await signInAs("admin");
  for (const patch of [
    { guidelineUrl: "http://example.test/guide.pdf" },
    { guidelineUrl: "javascript:alert(1)" },
    { applicationOpens: "2027-02-01", applicationCloses: "2027-01-15" },
    { interviewNote: "a".repeat(201) },
    { documents: "a".repeat(2001) },
    { intakeLabel: "a".repeat(61) },
  ])
    assert.deepEqual(
      await actions.saveUniversity({
        id: "7",
        expectedVersion: 1,
        fields: { ...facts, name: "Yonsei University", ...patch },
      }),
      { ok: false, error: "INVALID" },
      JSON.stringify(patch).slice(0, 60),
    );
  assert.equal(universities.get("7")?.version, 1);
  assert.deepEqual(logged, []);
});

test("a database CHECK rejection from the writer comes back as INVALID, unlogged", async () => {
  await signInAs("admin");
  const checked = catalog.createCatalogEditActions({
    requireStaff: async () => ({ userId: 1 }),
    writer: { ...writer, saveUniversity: async () => "INVALID" },
    log: (line) => void logged.push(line),
  });
  assert.deepEqual(await checked.saveUniversity({ fields: facts }), {
    ok: false,
    error: "INVALID",
  });
  assert.deepEqual(logged, []);
});
