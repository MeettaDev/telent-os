import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  createTestAuth,
  insertUser,
  signIn,
} from "@/lib/server/auth-test-utils";
import type { CatalogWriter, RouteSettingsActions } from "@/lib/server/catalog";
import type {
  Catalog,
  CatalogRoute,
  MatchAnswers,
} from "@/shared/matching/matching";
import type { RouteSettingsInput, RouteTagInput } from "./catalog-schemas";

// The action logic from src/lib/server/catalog.ts, bound to a real Better Auth session and an
// in-memory catalog whose writer keeps the database's rules (version check, tag replacement).

type StoredRoute = CatalogRoute & {
  version: number;
  updatedBy: number | null;
  nameEn: string | null;
  nameMm: string | null;
  /** 26.1: set only by setRouteProgram; a route save never writes it, a new route has none. */
  programType: string | null;
  degrees: string[];
  /** Set by the server on add only. */
  matchingRule: Record<string, never>;
};

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let routes: Map<string, StoredRoute>;
let rate: { perKrw: number; updatedBy: number | null };
let actions: RouteSettingsActions;
let logged: string[];

const settings: RouteSettingsInput = {
  active: true,
  educationLevels: ["hs_lower", "hs_grad", "diploma"],
  minTopik: 2,
  boostGoals: ["job"],
  boostFields: ["care"],
  minGradeHs: null,
  minGradeUni: null,
  sortOrder: 1,
};
const tag: RouteTagInput = {
  labelEn: "Work while studying",
  labelMm: "အလုပ်",
  tone: "green",
};
const highSchool: MatchAnswers = {
  edu: "hs_grad",
  goal: "job",
  field: ["any"],
  grade: "unk",
  topik: "0",
};

function route(
  id: string,
  educationLevels: string[],
  sortOrder: number,
): StoredRoute {
  return {
    id,
    labelKey: `route.${id}`,
    active: true,
    educationLevels,
    minGradeHs: null,
    minGradeUni: null,
    minTopik: null,
    boostGoals: [],
    boostFields: [],
    sortOrder,
    bankProofRegionalKrw: null,
    tags: [],
    version: 1,
    updatedBy: null,
    nameEn: id,
    nameMm: null,
    programType: "caregiver",
    degrees: ["associate"],
    matchingRule: {},
  };
}
const identity = {
  nameEn: "Caregiver training college",
  nameMm: "စောင့်ရှောက်သူ သင်တန်းကောလိပ်",
  degrees: ["associate"],
};
let createCalls: number;
let createInputs: object[];

const writer: CatalogWriter = {
  async saveRouteSettings({
    routeId,
    expectedVersion,
    nameEn,
    nameMm,
    degrees,
    settings,
    tags,
    userId,
  }) {
    const current = routes.get(routeId);
    if (!current) return "NOT_FOUND";
    if (current.version !== expectedVersion) return "STALE_VERSION";
    const version = current.version + 1;
    routes.set(routeId, {
      ...current,
      nameEn,
      nameMm,
      degrees,
      ...settings,
      tags: tags.map((tag, position) => ({ ...tag, position })),
      version,
      updatedBy: userId,
    });
    return { version };
  },
  // The database's rules: id = code is unique, active false, matching_rule {}, version 1.
  // Spreads whatever it is given, as a careless INSERT would: anything the action lets through lands here.
  async createRoute(input) {
    createCalls += 1;
    createInputs.push(input);
    const { code, settings, tags, userId, ...rest } = input;
    if (routes.has(code)) return "DUPLICATE_CODE";
    routes.set(code, {
      ...route(code, [], 0),
      labelKey: `catalog.routes.${code}`,
      ...settings,
      ...rest,
      sortOrder: settings.sortOrder ?? routes.size + 1,
      programType: null,
      active: false,
      matchingRule: {},
      tags: tags.map((tag, position) => ({ ...tag, position })),
      updatedBy: userId,
    });
    return { id: code, version: 1 };
  },
  async saveCurrencyRate(perKrw, userId) {
    rate = { perKrw, updatedBy: userId };
    return "2026-11-30T08:00:00.000Z";
  },
};

async function loadCatalog(): Promise<Catalog> {
  return {
    // Copies, so a preview can never change the store.
    routes: [...routes.values()].map((stored) => structuredClone(stored)),
    offerings: [
      {
        routeId: "care",
        universityId: "7",
        fields: ["care"],
        departments: ["Nursing"],
      },
    ],
    universities: [
      {
        id: "7",
        name: "Busan University",
        nameKo: null,
        city: "Busan",
        ownership: null,
        region: "regional",
      },
    ],
    mmkPerKrw: rate.perKrw,
  };
}

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  routes = new Map([
    ["care", route("care", ["hs_lower", "hs_grad", "diploma"], 1)],
    [
      "d4",
      route("d4", ["hs_lower", "hs_grad", "diploma", "bachelor", "master"], 6),
    ],
  ]);
  rate = { perKrw: 3, updatedBy: null };
  logged = [];
  createCalls = 0;
  createInputs = [];
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createRouteSettingsActions } = await import("@/lib/server/catalog");
  actions = createRouteSettingsActions({
    requireStaff: createStaffGuards(() =>
      t.auth.api.getSession({ headers: requestHeaders }),
    ).requireStaff,
    loadCatalog,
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

const save = (
  input: Partial<Parameters<RouteSettingsActions["saveRouteSettings"]>[0]> = {},
) =>
  actions.saveRouteSettings({
    routeId: "care",
    expectedVersion: 1,
    ...identity,
    settings,
    tags: [tag],
    ...input,
  });

// Students cannot sign in to the admin at all; a session whose user is now a student is the case left.
test("signed-out and student callers are sent to /login and nothing is written", async () => {
  for (const role of [null, "student"]) {
    if (role) {
      await signInAs("admin");
      const row = t.store.user.find(
        (candidate) => candidate.email === "admin@meetta.test",
      );
      assert.ok(row);
      row.role = role;
    }
    assert.equal(await redirectTarget(() => save()), "/login", `${role} save`);
    assert.equal(
      await redirectTarget(() => actions.saveCurrencyRate({ perKrw: 4 })),
      "/login",
      `${role} rate`,
    );
    assert.equal(
      await redirectTarget(() =>
        actions.previewRecommendations({ answers: highSchool }),
      ),
      "/login",
      `${role} preview`,
    );
  }
  assert.equal(routes.get("care")?.version, 1);
  assert.deepEqual(rate, { perKrw: 3, updatedBy: null });
  assert.deepEqual(logged, []);
});

test("each successful save logs one audit line; failed saves log nothing", async () => {
  const userId = await signInAs("admin");
  await save();
  await save(); // STALE_VERSION
  await save({ routeId: "nope" }); // NOT_FOUND
  await save({ settings: { ...settings, minTopik: 9 } }); // INVALID
  await actions.saveCurrencyRate({ perKrw: 0 }); // INVALID
  await actions.saveCurrencyRate({ perKrw: 3.25 });
  assert.deepEqual(logged, [
    `catalog.route_settings_save actor=${userId} route=care version=2`,
    `catalog.currency_rate_save actor=${userId} per_krw=3.25`,
  ]);
});

test("a staff save bumps the version, records the session user, and returns no warnings when every combination is covered", async () => {
  const userId = await signInAs("admin");
  const result = await actions.saveRouteSettings({
    routeId: "care",
    expectedVersion: 1,
    settings: { ...settings, boostGoals: ["job", "job", "family"] },
    ...identity,
    tags: [tag],
    // Never trusted: the author comes from the session.
    updatedBy: 999,
  } as Parameters<RouteSettingsActions["saveRouteSettings"]>[0]);
  assert.deepEqual(result, { ok: true, version: 2, warnings: [] });
  const saved = routes.get("care");
  assert.equal(saved?.updatedBy, userId);
  assert.deepEqual(saved?.boostGoals, ["job", "family"]);
  assert.deepEqual(saved?.tags, [{ ...tag, position: 0 }]);
});

test("two saves on the same version: the second gets STALE_VERSION and nothing is overwritten", async () => {
  await signInAs("admin");
  assert.equal(
    (await save({ settings: { ...settings, sortOrder: 2 } })).ok,
    true,
  );
  assert.deepEqual(
    await save({ settings: { ...settings, sortOrder: 9 }, tags: [] }),
    { ok: false, error: "STALE_VERSION" },
  );
  const saved = routes.get("care");
  assert.equal(saved?.version, 2);
  assert.equal(saved?.sortOrder, 2);
  assert.equal(saved?.tags.length, 1);
});

test("a save replaces the route's tags with the new list in order", async () => {
  await signInAs("super_admin");
  const second = {
    labelEn: "Popular",
    labelMm: "လူကြိုက်များ",
    tone: "amber",
  } as const;
  await save({ tags: [tag, second] });
  assert.deepEqual(await save({ expectedVersion: 2, tags: [second] }), {
    ok: true,
    version: 3,
    warnings: [],
  });
  assert.deepEqual(routes.get("care")?.tags, [{ ...second, position: 0 }]);
});

test("an unknown route is NOT_FOUND", async () => {
  await signInAs("admin");
  assert.deepEqual(await save({ routeId: "nope" }), {
    ok: false,
    error: "NOT_FOUND",
  });
});

test("invalid input is INVALID and nothing is written", async () => {
  await signInAs("admin");
  const invalid: unknown[] = [
    { settings: { ...settings, educationLevels: ["phd"] } },
    { settings: { ...settings, boostFields: ["cooking"] } },
    { settings: { ...settings, boostGoals: ["rich"] } },
    { settings: { ...settings, minTopik: 7 } },
    { settings: { ...settings, minTopik: -0.5 } },
    { settings: { ...settings, minTopik: 2.3 } },
    { settings: { ...settings, minGradeHs: "uni_4_5_5_0" } },
    { settings: { ...settings, minGradeUni: "unk" } },
    { settings: { ...settings, sortOrder: 1.5 } },
    { settings: { ...settings, active: "yes" } },
    { tags: [{ ...tag, labelEn: "" }] },
    { tags: [{ ...tag, labelMm: "   " }] },
    { tags: [{ ...tag, labelEn: "x".repeat(61) }] },
    { tags: [{ ...tag, tone: "red" }] },
    { tags: Array(11).fill(tag) },
    { expectedVersion: 0 },
    { expectedVersion: "1" },
    { routeId: "" },
  ];
  for (const input of invalid)
    assert.deepEqual(
      await save(input as never),
      { ok: false, error: "INVALID" },
      JSON.stringify(input),
    );
  assert.deepEqual(await actions.saveRouteSettings(null as never), {
    ok: false,
    error: "INVALID",
  });
  assert.equal(routes.get("care")?.version, 1);
});

test("the boundary values are accepted: TOPIK 0, 6 and half levels, empty lists, null minimums, 60-character labels", async () => {
  await signInAs("admin");
  let version = 1;
  for (const minTopik of [0, 0.5, 6, null]) {
    const result = await save({
      expectedVersion: version,
      settings: {
        ...settings,
        minTopik,
        boostGoals: [],
        boostFields: [],
        minGradeHs: "hs_300_349",
        minGradeUni: null,
        sortOrder: null,
      },
      tags: [{ ...tag, labelEn: "x".repeat(60) }],
    });
    assert.equal(result.ok, true, String(minTopik));
    version += 1;
  }
});

test("a save that leaves some education level with zero routes still saves and returns the warnings", async () => {
  await signInAs("admin");
  const result = await actions.saveRouteSettings({
    routeId: "d4",
    expectedVersion: 1,
    ...identity,
    settings: {
      ...settings,
      educationLevels: ["hs_lower", "hs_grad", "diploma"],
    },
    tags: [],
  });
  assert.equal(result.ok, true);
  assert.ok(result.ok);
  // bachelor and master lose their only route.
  assert.deepEqual(result.warnings, [{ edu: "bachelor" }, { edu: "master" }]);
  assert.deepEqual(routes.get("d4")?.educationLevels, [
    "hs_lower",
    "hs_grad",
    "diploma",
  ]);
});

test("preview runs matching on the live catalog with no draft", async () => {
  await signInAs("admin");
  const preview = await actions.previewRecommendations({ answers: highSchool });
  assert.deepEqual(
    preview.routes.map((route) => [
      route.id,
      route.universities.map((u) => u.name),
    ]),
    [
      ["care", ["Busan University"]],
      ["d4", []],
    ],
  );
  assert.deepEqual(preview.warnings, []);
  // A route whose programs all miss the student's fields is hidden; one with no programs stays.
  const it = await actions.previewRecommendations({
    answers: { ...highSchool, field: ["it"] },
  });
  assert.deepEqual(
    it.routes.map((route) => route.id),
    ["d4"],
  );
});

test("preview applies the unsaved draft, not the saved row, and writes nothing", async () => {
  await signInAs("admin");
  const preview = await actions.previewRecommendations({
    answers: { ...highSchool, edu: "bachelor" },
    draft: {
      routeId: "care",
      settings: { ...settings, educationLevels: ["bachelor"], sortOrder: 0 },
      tags: [tag],
    },
  });
  assert.deepEqual(
    preview.routes.map((route) => route.id),
    ["care", "d4"],
  );
  assert.deepEqual(preview.routes[0]?.pills[0], {
    type: "tag",
    tone: "green",
    label: { en: tag.labelEn, mm: tag.labelMm },
  });
  // hs_lower, hs_grad and diploma still have d4.
  assert.deepEqual(preview.warnings, []);
  assert.deepEqual(routes.get("care")?.educationLevels, [
    "hs_lower",
    "hs_grad",
    "diploma",
  ]);
  assert.equal(routes.get("care")?.version, 1);
});

test("preview warns about a draft that removes every route for some combination", async () => {
  await signInAs("admin");
  const preview = await actions.previewRecommendations({
    answers: highSchool,
    draft: {
      routeId: "d4",
      settings: { ...settings, active: false },
      tags: [],
    },
  });
  assert.deepEqual(preview.warnings, [{ edu: "bachelor" }, { edu: "master" }]);
});

test("preview rejects invalid answers and an unknown draft route", async () => {
  await signInAs("admin");
  for (const input of [
    { answers: { ...highSchool, edu: "phd" } },
    { answers: { ...highSchool, field: [] } },
    { answers: { ...highSchool, topik: "7" } },
    { answers: highSchool, draft: { routeId: "nope", settings, tags: [] } },
  ])
    await assert.rejects(
      actions.previewRecommendations(input as never),
      JSON.stringify(input),
    );
});

test("saveCurrencyRate saves MMK per KRW with the session user as author", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(await actions.saveCurrencyRate({ perKrw: 3.25 }), {
    ok: true,
    updatedAt: "2026-11-30T08:00:00.000Z",
  });
  assert.deepEqual(rate, { perKrw: 3.25, updatedBy: userId });
  for (const perKrw of [0.0001, 1000])
    assert.equal((await actions.saveCurrencyRate({ perKrw })).ok, true);
});

test("saveCurrencyRate rejects a zero, below-0.0001, negative, huge or non-numeric rate", async () => {
  await signInAs("admin");
  for (const perKrw of [
    0,
    0.00009,
    -1,
    1001,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    "3",
  ])
    assert.deepEqual(
      await actions.saveCurrencyRate({ perKrw } as never),
      { ok: false, error: "INVALID" },
      String(perKrw),
    );
  assert.deepEqual(rate, { perKrw: 3, updatedBy: null });
});

// 25.1: identity fields on the save, and Add route.

const create = (
  input: Partial<Parameters<RouteSettingsActions["createRoute"]>[0]> = {},
) =>
  actions.createRoute({
    code: "care_2",
    ...identity,
    settings,
    tags: [tag],
    ...input,
  });

test("createRoute: signed-out, student and deactivated staff callers are sent to /login and nothing is written", async () => {
  for (const kind of [null, "student", "deactivated"]) {
    if (kind) {
      // A fresh staff user each time: the student one can no longer sign in.
      const staffRole = kind === "student" ? "admin" : "super_admin";
      await signInAs(staffRole);
      const row = t.store.user.find(
        (candidate) => candidate.email === `${staffRole}@meetta.test`,
      );
      assert.ok(row);
      if (kind === "student") row.role = "student";
      else row.deactivatedAt = new Date();
    }
    assert.equal(await redirectTarget(() => create()), "/login", `${kind}`);
  }
  assert.equal(createCalls, 0);
  assert.equal(routes.has("care_2"), false);
  assert.deepEqual(logged, []);
});

test("createRoute adds an inactive route at version 1 with both names, its tags, and the session user as author", async () => {
  const userId = await signInAs("admin");
  const result = await create({
    nameEn: "  New care route ",
    nameMm: " ",
    // The server drops active.
    settings: { ...settings, sortOrder: null, ...({ active: true } as object) },
    tags: [tag, { labelEn: "Popular", labelMm: "လူကြိုက်", tone: "amber" }],
    // Never trusted. programType: an old client's field, dropped (26.1: a new route has no program).
    ...({
      programType: "caregiver",
      id: "evil",
      version: 9,
      labelKey: "x",
      active: true,
      matchingRule: { sourceText: "x" },
      updatedBy: 999,
    } as object),
  });
  assert.deepEqual(result, { ok: true, id: "care_2", version: 1 });
  // Only the parsed fields reach the writer (the stub spreads its input, so a leak would show below).
  assert.deepEqual(Object.keys(createInputs[0] ?? {}).sort(), [
    "code",
    "degrees",
    "nameEn",
    "nameMm",
    "settings",
    "tags",
    "userId",
  ]);
  assert.equal(
    "active" in Reflect.get(createInputs[0] ?? {}, "settings"),
    false,
  );
  const saved = routes.get("care_2");
  assert.ok(saved);
  assert.equal(saved.id, "care_2");
  assert.equal(saved.version, 1);
  assert.equal(saved.active, false);
  assert.deepEqual(saved.matchingRule, {});
  assert.equal(saved.labelKey, "catalog.routes.care_2");
  assert.equal(saved.updatedBy, userId);
  assert.deepEqual(
    [saved.nameEn, saved.nameMm, saved.programType, saved.degrees],
    ["New care route", null, null, ["associate"]],
  );
  assert.deepEqual(
    saved.tags.map((row) => [row.labelEn, row.position]),
    [
      ["Work while studying", 0],
      ["Popular", 1],
    ],
  );
  assert.deepEqual(logged, [
    `catalog.route_create actor=${userId} route=care_2`,
  ]);
});

test("createRoute: a code in use is DUPLICATE_CODE and the existing route is untouched", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await create({ code: "care" }), {
    ok: false,
    error: "DUPLICATE_CODE",
  });
  assert.equal(routes.get("care")?.nameEn, "care");
  assert.equal(routes.get("care")?.active, true);
  assert.deepEqual(logged, []);
});

test("createRoute: invalid input is INVALID and the writer is never called", async () => {
  await signInAs("admin");
  const invalid: unknown[] = [
    { code: "Care_2" },
    { code: "2care" },
    { code: "care-2" },
    { code: "x".repeat(31) },
    { code: "" },
    { nameEn: "" },
    { nameEn: "   " },
    { nameEn: "x".repeat(121) },
    { nameEn: "two\nlines" },
    { nameEn: null, nameMm: "မြန်မာ" },
    { nameMm: "two\nlines" },
    { degrees: [] },
    { degrees: ["diploma"] },
    { settings: { ...settings, minTopik: 7 } },
    { tags: [{ ...tag, tone: "red" }] },
  ];
  for (const input of invalid)
    assert.deepEqual(
      await create(input as never),
      { ok: false, error: "INVALID" },
      JSON.stringify(input),
    );
  assert.deepEqual(await actions.createRoute(null as never), {
    ok: false,
    error: "INVALID",
  });
  assert.equal(createCalls, 0);
  assert.deepEqual(logged, []);
});

test("the 17.2 save renames and changes degrees at the expected version, never the program; a stale one changes nothing", async () => {
  await signInAs("admin");
  assert.equal(
    (
      await save({
        nameEn: " Caregiver college ",
        nameMm: "",
        // An old client still sending a program type: dropped (26.1).
        ...({ programType: "general" } as object),
        degrees: ["associate", "bachelor"],
      })
    ).ok,
    true,
  );
  assert.deepEqual(await save({ nameEn: "Overwritten" }), {
    ok: false,
    error: "STALE_VERSION",
  });
  const saved = routes.get("care");
  assert.deepEqual(
    [
      saved?.nameEn,
      saved?.nameMm,
      saved?.programType,
      saved?.degrees,
      saved?.version,
    ],
    ["Caregiver college", null, "caregiver", ["associate", "bachelor"], 2],
  );
});

test("the 17.2 save refuses bad names and leaves the route as it was", async () => {
  await signInAs("admin");
  for (const input of [
    { nameEn: "" },
    { nameEn: "a\rb" },
    { nameEn: "x".repeat(121) },
    { nameEn: null, nameMm: "မြန်မာ" },
    { degrees: [] },
  ])
    assert.deepEqual(
      await save(input as never),
      {
        ok: false,
        error: "INVALID",
      },
      JSON.stringify(input),
    );
  assert.equal(routes.get("care")?.version, 1);
  assert.equal(routes.get("care")?.nameEn, "care");
});

// ---- 29.1 campus photo actions on a real session ----

test("photo actions: signed-out and student callers are sent to /login before any read, put or write; admin and super_admin pass", async () => {
  const { createStaffGuards } = await import("@/lib/server/staff");
  const { createUniversityPhotoActions } = await import(
    "@/lib/server/university-photos"
  );
  const touched: string[] = [];
  const photos = createUniversityPhotoActions({
    requireStaff: createStaffGuards(() =>
      t.auth.api.getSession({ headers: requestHeaders }),
    ).requireStaff,
    store: {
      async currentKey() {
        touched.push("read");
        return null;
      },
      async swap() {
        touched.push("write");
        return null;
      },
    },
    r2: () => ({
      async put() {
        touched.push("put");
      },
      async remove() {
        touched.push("remove");
      },
    }),
    link: async () => null,
    log: () => {},
    later: () => {},
  });
  const upload = () => {
    const data = new FormData();
    data.set("universityId", "140");
    data.set("expectedKey", "");
    data.set("file", new File(["x"], "x.jpg", { type: "image/jpeg" }));
    return photos.setUniversityPhoto(data);
  };
  const remove = () =>
    photos.removeUniversityPhoto({
      universityId: "140",
      expectedKey: "universities/140/00000000-0000-4000-8000-000000000001.jpg",
    });
  for (const role of [null, "student"]) {
    if (role) {
      await signInAs("admin");
      const row = t.store.user.find((u) => u.email === "admin@meetta.test");
      assert.ok(row);
      row.role = role;
    }
    assert.equal(await redirectTarget(upload), "/login", `${role} upload`);
    assert.equal(await redirectTarget(remove), "/login", `${role} remove`);
  }
  assert.deepEqual(touched, []);

  for (const role of ["admin", "super_admin"]) {
    t = await createTestAuth();
    await signInAs(role);
    touched.length = 0;
    // Staff get past the guard: the bad file is refused, the remove reaches the store.
    assert.deepEqual(await upload(), { ok: false, error: "invalid_file" });
    assert.deepEqual(await remove(), { ok: true, photo: null });
    assert.deepEqual(touched, ["write"], role);
  }
});
