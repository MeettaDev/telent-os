import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { contentFieldsSchema, type ContentFieldsInput } from "@/features/content/schemas";
import { testEnv } from "./auth-test-utils";
import type { RunSql, Transact } from "./sql";

// 30.1 content store and actions with a scripted runner: which statements run, in what order, with which bound
// values, and how each database answer maps to the contract. The same SQL runs on Neon, rolled back, in
// content.db.test.ts (REVIEW_DB_TEST=1).

let content: typeof import("./content");
before(async () => {
  Object.assign(process.env, testEnv);
  content = await import("./content");
});

type Statement = { text: string; values: unknown[] };
type Rule = [RegExp, unknown[] | (() => unknown[])];
let statements: Statement[];
let rules: Rule[];
let logs: string[];
let staff: { userId: number } | null;

const run: RunSql = async (query) => {
  statements.push({ text: query.text, values: query.values });
  const rule = rules.find(([pattern]) => pattern.test(query.text));
  if (!rule) return [];
  return typeof rule[1] === "function" ? rule[1]() : rule[1];
};
const transact: Transact = (fn) => fn(run);
const ran = (pattern: RegExp) => statements.filter((s) => pattern.test(s.text));
const pgError = (code: string) => () => {
  throw Object.assign(new Error(`db said ${code} secret detail`), { code });
};

beforeEach(() => {
  statements = [];
  rules = [];
  logs = [];
  staff = { userId: 7 };
});

const BASE = "https://content.example.com";
const KEY = "content/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.jpg";
const CREATE_KEY = "6f1c3d2e-4b5a-4c7d-8e9f-0a1b2c3d4e5f";
const checklist = { consent: true, style: true, cta: true, facts: true, promises: true };
const fields: ContentFieldsInput = {
  kind: "video",
  language: "my",
  category: "student_stories",
  title: "UAT 30 video",
  summary: null,
  coverKey: KEY,
  videoUrl: "https://youtu.be/abc",
  videoMinutes: 4,
  body: null,
  universityId: "140",
  routeIds: ["gks_u"],
  showForGoals: ["degree"],
  cta: "find_my_path",
  featuredUntil: null,
  sourceUrl: "https://www.studyinkorea.go.kr",
  applicationsOpenOn: null,
  deadlineOn: null,
  studentShown: null,
  consentSignedOn: null,
  showInPaths: false,
  pathBefore: null,
  pathAfter: null,
};
const imageDoc = (src: string) => ({ type: "doc", content: [{ type: "image", attrs: { src, alt: null } }] });
const post = { ...fields, kind: "post" as const, videoUrl: null, videoMinutes: null };

const LOCK = /FROM content_items c WHERE c\.id = [\s\S]*FOR UPDATE/;
const INSERT = /INSERT INTO content_items/;
const UPDATE = /UPDATE content_items/;
const EVENT = /INSERT INTO content_item_events/;
const ROUTES_ACTIVE = /FROM routes WHERE id = ANY[\s\S]*active[\s\S]*FOR SHARE/;
const LINKED = /SELECT route_id FROM content_item_routes/;

/** A locked row as the store reads it. */
const locked = (over: Record<string, unknown> = {}) => ({
  version: 3,
  status: "draft",
  everPublished: false,
  createdBy: 7,
  kind: "video",
  category: "student_stories",
  coverKey: KEY,
  cta: "find_my_path",
  videoUrl: "https://youtu.be/abc",
  body: null,
  sourceUrl: "https://www.studyinkorea.go.kr",
  applicationsOpenOn: null,
  deadlineOn: null,
  studentShown: null,
  consentSignedOn: null,
  ...over,
});

const actions = () =>
  content.createContentActions({
    getStaff: async () => staff,
    writer: content.createContentWriter(transact, (line) => logs.push(line)),
    imageBase: () => BASE,
    log: (line) => logs.push(line),
  });

// ---------------------------------------------------------------- permission

test("every action answers UNAUTHORIZED without a staff session, before any SQL", async () => {
  staff = null;
  const a = actions();
  const v = { id: "12", version: 3 };
  for (const out of [
    await a.createContent({ createKey: CREATE_KEY, fields }),
    await a.saveContent({ ...v, fields }),
    await a.publishContent({ ...v, checklist, fields }),
    await a.archiveContent(v),
    await a.restoreContent(v),
    await a.deleteContentDraft(v),
  ])
    assert.deepEqual(out, { ok: false, error: "UNAUTHORIZED" });
  assert.equal(statements.length, 0);
});

test("route handlers answer 401 for a student and read nothing", async () => {
  let reads = 0;
  const deps = {
    getStaff: async () => null,
    list: async () => (reads++, {}),
    get: async () => (reads++, {}),
    options: async () => (reads++, {}),
  };
  for (const res of [
    await content.contentListResponse(new URLSearchParams(), deps),
    await content.contentItemResponse("12", deps),
    await content.contentOptionsResponse(new URLSearchParams("item=12"), deps),
  ])
    assert.equal(res.status, 401);
  assert.equal(reads, 0);
});

// ---------------------------------------------------------------- create

test("create: one insert with the session user as creator, routes, a created event at version 1", async () => {
  rules = [
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
    [INSERT, [{ id: "12", version: 1 }]],
  ];
  const out = await actions().createContent({ createKey: CREATE_KEY, fields });
  assert.deepEqual(out, { ok: true, id: "12", version: 1, created: true });
  const insert = ran(INSERT)[0];
  assert.match(insert?.text ?? "", /ON CONFLICT \(create_key\) DO NOTHING[\s\S]*RETURNING/);
  assert.ok(insert?.values.includes(CREATE_KEY));
  assert.ok(insert?.values.includes(7));
  assert.equal(ran(/INSERT INTO content_item_routes/).length, 1);
  const [event] = ran(EVENT);
  assert.ok(event?.values.includes("created"));
  assert.deepEqual(logs, ["content.create actor=7 item=12 version=1"]);
});

test("create retry: the same key returns my item, with no second created event", async () => {
  rules = [
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
    [INSERT, []],
    [/WHERE create_key = /, [{ id: "12", version: 2, createdBy: 7 }]],
  ];
  assert.deepEqual(await actions().createContent({ createKey: CREATE_KEY, fields }), {
    ok: true,
    id: "12",
    version: 2,
    created: false,
  });
  assert.equal(ran(EVENT).length, 0);
  assert.equal(ran(/INSERT INTO content_item_routes/).length, 0);
});

test("create retry with someone else's key: INVALID", async () => {
  rules = [
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
    [INSERT, []],
    [/WHERE create_key = /, [{ id: "12", version: 1, createdBy: 99 }]],
  ];
  assert.deepEqual(await actions().createContent({ createKey: CREATE_KEY, fields }), { ok: false, error: "INVALID" });
});

test("create: an inactive or unknown route is refused before the insert", async () => {
  rules = [[ROUTES_ACTIVE, []]];
  assert.deepEqual(await actions().createContent({ createKey: CREATE_KEY, fields }), {
    ok: false,
    error: "INVALID",
    fields: { routeIds: "routeInactive" },
  });
  assert.equal(ran(INSERT).length, 0);
});

test("field errors come back by field; nothing runs", async () => {
  const out = await actions().createContent({ createKey: CREATE_KEY, fields: { ...fields, title: " ", videoMinutes: 0 } });
  assert.deepEqual(out, { ok: false, error: "INVALID", fields: { title: "required", videoMinutes: "minutesRange" } });
  assert.deepEqual(await actions().createContent({ createKey: "nope", fields }), { ok: false, error: "INVALID" });
  // Only real field names become field errors.
  assert.equal(content.isFieldKey("toString"), false);
  assert.equal(content.isFieldKey("__proto__"), false);
  assert.equal(content.isFieldKey("title"), true);
  assert.equal(statements.length, 0);
});

test("a body image outside the content bucket is refused; one from it passes", async () => {
  const bad = await actions().createContent({
    createKey: CREATE_KEY,
    fields: { ...post, body: imageDoc(`https://evil.example.com/${KEY}`) },
  });
  assert.deepEqual(bad, { ok: false, error: "INVALID", fields: { body: "imageNotOurs" } });
  assert.equal(statements.length, 0);
  rules = [
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
    [INSERT, [{ id: "13", version: 1 }]],
  ];
  const good = await actions().createContent({ createKey: CREATE_KEY, fields: { ...post, body: imageDoc(`${BASE}/${KEY}`) } });
  assert.deepEqual(good, { ok: true, id: "13", version: 1, created: true });
  assert.ok(ran(INSERT)[0]?.values.includes(JSON.stringify(imageDoc(`${BASE}/${KEY}`))));
});

test("without the public URL configured, a body with an image is refused", async () => {
  const a = content.createContentActions({
    getStaff: async () => staff,
    writer: content.createContentWriter(transact),
    imageBase: () => null,
    log: () => {},
  });
  const out = await a.createContent({ createKey: CREATE_KEY, fields: { ...post, body: imageDoc(`${BASE}/${KEY}`) } });
  assert.deepEqual(out, { ok: false, error: "INVALID", fields: { body: "imageNotOurs" } });
});

// ---------------------------------------------------------------- save

test("save a draft: lock, version check, update bumps version, routes replaced, no event", async () => {
  rules = [
    [LOCK, [locked()]],
    [LINKED, [{ route_id: "gks_u" }]],
    [UPDATE, [{ version: 4 }]],
  ];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: true, id: "12", version: 4 });
  const order = statements.map((s) =>
    LOCK.test(s.text) ? "lock" : UPDATE.test(s.text) ? "update" : /content_item_routes/.test(s.text) ? "routes" : "other",
  );
  assert.equal(order[0], "lock");
  // Routes before the UPDATE (the routes guard refuses route changes once an item is in review).
  assert.ok(order.lastIndexOf("routes") < order.indexOf("update"), order.join());
  assert.match(ran(UPDATE)[0]?.text ?? "", /version = version \+ 1[\s\S]*updated_by = [\s\S]*WHERE id = [\s\S]*AND version = /);
  assert.ok(ran(UPDATE)[0]?.values.includes(7));
  assert.equal(ran(/DELETE FROM content_item_routes/).length, 1);
  assert.equal(ran(EVENT).length, 0);
  // A kept route skips the active check.
  assert.equal(ran(ROUTES_ACTIVE).length, 0);
});

test("save a published item: an updated event with the new version", async () => {
  rules = [
    [LOCK, [locked({ status: "published", everPublished: true })]],
    [UPDATE, [{ version: 4 }]],
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
  ];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: true, id: "12", version: 4 });
  const [event] = ran(EVENT);
  assert.ok(event?.values.includes("updated"));
  assert.ok(event?.values.includes(4));
});

test("save a published item that breaks a publish rule: NOT_READY, no write", async () => {
  rules = [[LOCK, [locked({ status: "published", everPublished: true })]]];
  const out = await actions().saveContent({ id: "12", version: 3, fields: { ...fields, sourceUrl: null } });
  assert.deepEqual(out, { ok: false, error: "NOT_READY", fields: { sourceUrl: "sourceRequired" } });
  assert.equal(ran(UPDATE).length, 0);
});

test("save: stale version, unknown item, in review or archived", async () => {
  rules = [[LOCK, [locked({ version: 4 })]]];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: false, error: "STALE" });
  rules = [[LOCK, []]];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: false, error: "NOT_FOUND" });
  for (const status of ["in_review", "archived"]) {
    rules = [[LOCK, [locked({ status })]]];
    assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: false, error: "INVALID" });
  }
  assert.equal(ran(UPDATE).length, 0);
});

test("save: an ever-published item can't switch to or from a post; video <-> short is fine", async () => {
  rules = [[LOCK, [locked({ everPublished: true })]]];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields: post }), {
    ok: false,
    error: "INVALID",
    fields: { kind: "kindLocked" },
  });
  // Checked before the publish rules on a published item (an empty post body would be NOT_READY).
  rules = [[LOCK, [locked({ status: "published", everPublished: true })]]];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields: post }), {
    ok: false,
    error: "INVALID",
    fields: { kind: "kindLocked" },
  });
  rules = [
    [LOCK, [locked({ everPublished: true })]],
    [UPDATE, [{ version: 4 }]],
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
  ];
  assert.equal((await actions().saveContent({ id: "12", version: 3, fields: { ...fields, kind: "short" } })).ok, true);
});

test("31.1: a Paths CHECK maps to field errors (plain driver or adapter), with no SQL text", async () => {
  const plain = (constraint: string) => Object.assign(new Error("secret"), { code: "23514", constraint });
  const adapter = (constraint: string) =>
    Object.assign(new Error("secret"), {
      code: "P2010",
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: "23514",
            originalMessage: `new row for relation "content_items" violates check constraint "${constraint}"`,
          },
        },
      },
    });
  // Past zod on purpose: the backstop flags only what the submitted values are missing.
  const parsed = contentFieldsSchema.parse(fields);
  const noSummary = { ...parsed, showInPaths: true, pathBefore: "Factory job", pathAfter: "GKS", summary: null };
  const noAfter = { ...parsed, showInPaths: true, pathBefore: "Factory job", pathAfter: null, summary: "S" };
  for (const [error, values, expected] of [
    [plain("content_paths_ready"), noSummary, { summary: "requiredForPaths" }],
    [adapter("content_paths_ready"), noAfter, { pathAfter: "required" }],
    [plain("content_path_lines"), noSummary, { pathBefore: "invalid", pathAfter: "invalid" }],
    [adapter("content_path_lines"), noSummary, { pathBefore: "invalid", pathAfter: "invalid" }],
    // A constraint name that is a prototype key maps to nothing.
    [plain("toString"), noSummary, undefined],
  ] as const) {
    logs = [];
    rules = [
      [LOCK, [locked()]],
      [ROUTES_ACTIVE, [{ id: "gks_u" }]],
      [UPDATE, () => { throw error; }],
      [INSERT, () => { throw error; }],
    ];
    const w = content.createContentWriter(transact, (line) => logs.push(line));
    const want = expected ? { ok: false, error: "INVALID", fields: expected } : { ok: false, error: "INVALID" };
    for (const out of [
      await w.save({ id: "12", version: 3, values, userId: 7 }),
      await w.publish({ id: "12", version: 3, values, checklist, userId: 7 }),
      await w.sendToReview({ id: "12", version: 3, values, userId: 7 }),
      await w.create({ createKey: CREATE_KEY, values, userId: 7 }),
    ]) {
      assert.deepEqual(out, want);
      assert.ok(!JSON.stringify(out).includes("relation"));
    }
    assert.ok(logs.every((l) => !/secret|relation/.test(l)), logs.join());
  }
  // Without submitted values (publish from review) the CHECK answers plain INVALID.
  rules = [
    [LOCK, [locked({ status: "in_review" })]],
    [UPDATE, () => { throw plain("content_paths_ready"); }],
  ];
  const w = content.createContentWriter(transact, () => {});
  assert.deepEqual(await w.publish({ id: "12", version: 3, values: null, checklist, userId: 7 }), {
    ok: false,
    error: "INVALID",
  });
});

test("31.1: the Paths fields are written on save, create and publish from a draft", async () => {
  const ticked = { ...fields, summary: "Got a GKS place", showInPaths: true, pathBefore: "Factory job", pathAfter: "GKS" };
  rules = [
    [LOCK, [locked()]],
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
    [UPDATE, [{ version: 4 }]],
    [INSERT, [{ id: "12", version: 1 }]],
  ];
  assert.equal((await actions().saveContent({ id: "12", version: 3, fields: ticked })).ok, true);
  assert.equal((await actions().publishContent({ id: "12", version: 3, checklist, fields: ticked })).ok, true);
  assert.equal((await actions().createContent({ createKey: CREATE_KEY, fields: ticked })).ok, true);
  const writes = [...ran(UPDATE), ...ran(INSERT)];
  assert.equal(writes.length, 3);
  for (const w of writes) {
    assert.match(w.text, /show_in_paths[\s\S]*path_before[\s\S]*path_after/);
    assert.ok(w.values.includes("Factory job") && w.values.includes("GKS") && w.values.includes(true), w.text);
  }
});

test("31.1: an item without the Paths fields is INVALID (a form from before the deploy)", async () => {
  const old: Record<string, unknown> = { ...fields };
  delete old.showInPaths;
  const out = await actions().saveContent({ id: "12", version: 3, fields: old as ContentFieldsInput });
  assert.deepEqual(out, { ok: false, error: "INVALID", fields: { showInPaths: "invalid" } });
  assert.equal(statements.length, 0);
});

test("database refusals map to codes; the message never reaches the log", async () => {
  for (const [code, error] of [
    ["23503", "INVALID"],
    ["23514", "INVALID"],
    ["P0001", "STALE"],
    ["55P03", "STALE"],
    ["40P01", "STALE"],
  ] as const) {
    logs = [];
    rules = [
      [LOCK, [locked()]],
      [ROUTES_ACTIVE, [{ id: "gks_u" }]],
      [UPDATE, pgError(code)],
    ];
    assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: false, error }, code);
    assert.ok(logs.every((l) => !/secret/.test(l)), logs.join());
  }
  // A university gone: named on the field (plain driver constraint name, or the Neon adapter's column).
  for (const error of [
    Object.assign(new Error("secret"), { code: "23503", constraint: "content_items_university_id_fkey" }),
    Object.assign(new Error("secret"), {
      code: "P2010",
      meta: {
        driverAdapterError: {
          cause: { originalCode: "23503", kind: "ForeignKeyConstraintViolation", constraint: { fields: ["university_id"] } },
        },
      },
    }),
  ]) {
    rules = [
      [LOCK, [locked()]],
      [ROUTES_ACTIVE, [{ id: "gks_u" }]],
      [
        UPDATE,
        () => {
          throw error;
        },
      ],
    ];
    assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), {
      ok: false,
      error: "INVALID",
      fields: { universityId: "invalid" },
    });
  }
  // No unique key can be hit by these writes (create_key and route links are ON CONFLICT DO NOTHING): FAILED.
  rules = [
    [LOCK, [locked()]],
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
    [UPDATE, pgError("23505")],
  ];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: false, error: "FAILED" });
  logs = [];
  rules = [[LOCK, pgError("XX000")]];
  assert.deepEqual(await actions().saveContent({ id: "12", version: 3, fields }), { ok: false, error: "FAILED" });
  assert.deepEqual(logs, ["content.save_failed actor=7 item=12 name=Error code=XX000"]);
});

// ---------------------------------------------------------------- publish

test("publish a draft: fields saved and status published in one update, published event with the ticks", async () => {
  rules = [
    [LOCK, [locked()]],
    [UPDATE, [{ version: 4 }]],
    [ROUTES_ACTIVE, [{ id: "gks_u" }]],
  ];
  assert.deepEqual(await actions().publishContent({ id: "12", version: 3, checklist, fields }), {
    ok: true,
    id: "12",
    version: 4,
  });
  assert.equal(ran(UPDATE).length, 1);
  assert.match(ran(UPDATE)[0]?.text ?? "", /status = 'published'/);
  const [event] = ran(EVENT);
  assert.ok(event?.values.includes("published"));
  assert.ok(event?.values.includes(JSON.stringify(checklist)));
  assert.ok(event?.values.includes(4));
});

test("publish refuses missing rules with field names and a missing tick", async () => {
  rules = [[LOCK, [locked()]]];
  const out = await actions().publishContent({
    id: "12",
    version: 3,
    checklist,
    fields: { ...fields, coverKey: null, cta: null, videoUrl: null, studentShown: "Ko Aung" },
  });
  assert.deepEqual(out, {
    ok: false,
    error: "NOT_READY",
    fields: { cta: "ctaRequired", videoUrl: "videoRequired", consentSignedOn: "consentRequired" },
  });
  const noTick = await actions().publishContent({ id: "12", version: 3, checklist: { ...checklist, facts: false }, fields });
  assert.deepEqual(noTick, { ok: false, error: "INVALID", fields: { checklist: "checklistIncomplete" } });
  assert.equal(ran(UPDATE).length, 0);
});

test("publish: a draft needs fields; from review fields are refused and the stored row is checked", async () => {
  rules = [[LOCK, [locked()]]];
  assert.deepEqual(await actions().publishContent({ id: "12", version: 3, checklist }), { ok: false, error: "INVALID" });
  rules = [[LOCK, [locked({ status: "in_review" })]]];
  assert.deepEqual(await actions().publishContent({ id: "12", version: 3, checklist, fields }), { ok: false, error: "INVALID" });
  rules = [[LOCK, [locked({ status: "in_review", cta: null })]]];
  assert.deepEqual(await actions().publishContent({ id: "12", version: 3, checklist }), {
    ok: false,
    error: "NOT_READY",
    fields: { cta: "ctaRequired" },
  });
  rules = [
    [LOCK, [locked({ status: "in_review" })]],
    [UPDATE, [{ version: 4 }]],
  ];
  assert.deepEqual(await actions().publishContent({ id: "12", version: 3, checklist }), { ok: true, id: "12", version: 4 });
  assert.doesNotMatch(ran(UPDATE)[0]?.text ?? "", /title = /);
  assert.equal(ran(/content_item_routes/).length, 0);
});

test("publish with an old version: STALE; published or archived can't publish", async () => {
  rules = [[LOCK, [locked({ version: 4, status: "published" })]]];
  assert.deepEqual(await actions().publishContent({ id: "12", version: 3, checklist, fields }), { ok: false, error: "STALE" });
  for (const status of ["published", "archived"]) {
    rules = [[LOCK, [locked({ status })]]];
    assert.deepEqual(await actions().publishContent({ id: "12", version: 3, checklist, fields }), { ok: false, error: "INVALID" });
  }
});

// ---------------------------------------------------------------- archive, restore, delete

test("archive a published item and restore it to a draft: version bump and event each", async () => {
  rules = [
    [LOCK, [locked({ status: "published", everPublished: true })]],
    [UPDATE, [{ version: 4 }]],
  ];
  assert.deepEqual(await actions().archiveContent({ id: "12", version: 3 }), { ok: true, id: "12", version: 4 });
  assert.match(ran(UPDATE)[0]?.text ?? "", /status = 'archived'[\s\S]*version = version \+ 1/);
  assert.ok(ran(EVENT)[0]?.values.includes("archived"));
  statements = [];
  rules = [
    [LOCK, [locked({ status: "archived", everPublished: true })]],
    [UPDATE, [{ version: 5 }]],
  ];
  assert.deepEqual(await actions().restoreContent({ id: "12", version: 3 }), { ok: true, id: "12", version: 5 });
  assert.match(ran(UPDATE)[0]?.text ?? "", /status = 'draft'/);
  assert.ok(ran(EVENT)[0]?.values.includes("restored"));
});

test("archive and restore from the wrong status: INVALID; stale: STALE; gone: NOT_FOUND", async () => {
  rules = [[LOCK, [locked()]]];
  assert.deepEqual(await actions().archiveContent({ id: "12", version: 3 }), { ok: false, error: "INVALID" });
  assert.deepEqual(await actions().restoreContent({ id: "12", version: 3 }), { ok: false, error: "INVALID" });
  rules = [[LOCK, [locked({ status: "published", version: 5 })]]];
  assert.deepEqual(await actions().archiveContent({ id: "12", version: 3 }), { ok: false, error: "STALE" });
  rules = [[LOCK, []]];
  assert.deepEqual(await actions().restoreContent({ id: "12", version: 3 }), { ok: false, error: "NOT_FOUND" });
  assert.deepEqual(await actions().archiveContent({ id: "x", version: 3 }), { ok: false, error: "INVALID" });
  assert.equal(ran(UPDATE).length, 0);
});

test("delete: only a never-published draft at the same version", async () => {
  rules = [[LOCK, [locked()]]];
  assert.deepEqual(await actions().deleteContentDraft({ id: "12", version: 3 }), { ok: true });
  assert.match(ran(/DELETE FROM content_items/)[0]?.text ?? "", /WHERE id = [\s\S]*AND version = /);
  for (const row of [locked({ status: "draft", everPublished: true }), locked({ status: "published" }), locked({ status: "archived" })]) {
    statements = [];
    rules = [[LOCK, [row]]];
    assert.deepEqual(await actions().deleteContentDraft({ id: "12", version: 3 }), { ok: false, error: "INVALID" });
    assert.equal(ran(/DELETE FROM content_items/).length, 0);
  }
  rules = [[LOCK, [locked({ version: 4 })]]];
  assert.deepEqual(await actions().deleteContentDraft({ id: "12", version: 3 }), { ok: false, error: "STALE" });
});

// ---------------------------------------------------------------- reads

const listRow = {
  id: "12",
  kind: "post",
  status: "published",
  language: "my",
  category: "scholarships",
  title: "GKS scholarship 2027",
  updatedAt: new Date("2026-12-15T04:00:00Z"),
  updatedByName: "Hsu Wai",
  featured: true,
  routes: ["GKS-U full undergraduate scholarship"],
  goals: ["scholar"],
  universityName: null,
  sourceUrl: "https://gks.go.kr",
  applicationsOpenOn: null,
  deadlineOn: "2027-03-01",
  studentShown: null,
  consentSignedOn: null,
  version: 3,
};

test("list: 20 per page newest first, counts follow the search not the chip, search escaped and bound", async () => {
  rules = [
    [/AS "inReview"/, [{ all: 3, video: 1, short: 1, post: 1, inReview: 0, total: 1 }]],
    [/ORDER BY c\.updated_at DESC, c\.id DESC/, [listRow]],
  ];
  const page = await content.listContent({ page: 1, q: "50%_off", kind: "post", status: "all" }, { run, today: "2026-12-15" });
  assert.deepEqual(page, {
    total: 1,
    page: 1,
    pageSize: 20,
    counts: { all: 3, video: 1, short: 1, post: 1, inReview: 0 },
    items: [
      {
        id: "12",
        kind: "post",
        status: "published",
        language: "my",
        category: "scholarships",
        title: "GKS scholarship 2027",
        updatedAt: "2026-12-15T04:00:00.000Z",
        updatedByName: "Hsu Wai",
        featured: true,
        routes: ["GKS-U full undergraduate scholarship"],
        goals: ["scholar"],
        universityName: null,
        trust: { kind: "deadline", date: "2027-03-01" },
        version: 3,
      },
    ],
  });
  const [counts, rows] = statements;
  for (const s of [counts, rows]) {
    assert.ok(s?.values.includes("%50\\%\\_off%"), JSON.stringify(s?.values));
    assert.match(s?.text ?? "", /c\.title ILIKE[\s\S]*university_name ILIKE[\s\S]*name_en/);
  }
  assert.match(rows?.text ?? "", /LIMIT/);
  assert.ok(rows?.values.includes(20));
  assert.ok(rows?.values.includes("post"));
});

test("list trust: source missing, consent, deadline, closed, none", async () => {
  const trust = async (over: Record<string, unknown>) => {
    rules = [
      [/AS "inReview"/, [{ all: 1, video: 0, short: 0, post: 1, inReview: 0, total: 1 }]],
      [/ORDER BY/, [{ ...listRow, ...over }]],
    ];
    return (await content.listContent({ page: 1, q: "", kind: "all", status: "all" }, { run, today: "2026-12-15" })).items[0]?.trust;
  };
  assert.deepEqual(await trust({ sourceUrl: null }), { kind: "source_missing" });
  assert.deepEqual(await trust({ sourceUrl: null, category: "student_stories", deadlineOn: null }), { kind: "source_missing" });
  assert.deepEqual(await trust({ studentShown: "Ko Aung", consentSignedOn: "2026-12-01" }), { kind: "consent" });
  // A student shown without consent is no consent mark.
  assert.deepEqual(await trust({ studentShown: "Ko Aung", consentSignedOn: null }), { kind: "deadline", date: "2027-03-01" });
  assert.deepEqual(await trust({ deadlineOn: "2026-12-14" }), { kind: "closed" });
  assert.deepEqual(await trust({ deadlineOn: null, category: "study_guide" }), null);
});

test("list: a page past the end shows the last page; nothing found skips the row query", async () => {
  rules = [
    [/AS "inReview"/, [{ all: 25, video: 25, short: 0, post: 0, inReview: 0, total: 25 }]],
    [/ORDER BY/, [listRow]],
  ];
  const page = await content.listContent({ page: 9, q: "", kind: "all", status: "all" }, { run, today: "2026-12-15" });
  assert.equal(page.page, 2);
  assert.ok(statements[1]?.values.includes(20));
  statements = [];
  rules = [[/AS "inReview"/, [{ all: 0, video: 0, short: 0, post: 0, inReview: 0, total: 0 }]]];
  assert.deepEqual((await content.listContent({ page: 1, q: "", kind: "all", status: "all" }, { run, today: "2026-12-15" })).items, []);
  assert.equal(statements.length, 1);
});

test("detail: null for a bad id without SQL; cover URL from the public base; history newest first", async () => {
  assert.equal(await content.getContent("abc", { run, imageBase: BASE, today: "2026-12-15" }), null);
  assert.equal(statements.length, 0);
  rules = [
    [
      /FROM content_items c[\s\S]*WHERE c\.id = /,
      [
        {
          id: "12", version: 3, kind: "video", status: "draft", language: "en", category: "scholarships",
          title: "T", summary: null, coverKey: KEY, videoUrl: "https://youtu.be/a", videoMinutes: 4, body: null,
          universityId: null, routeIds: ["gks_u"], showForGoals: [], cta: null, featuredUntil: null,
          sourceUrl: null, applicationsOpenOn: null, deadlineOn: "2027-03-01", studentShown: null,
          consentSignedOn: null, showInPaths: true, pathBefore: "Factory job", pathAfter: "GKS",
          createdAt: new Date("2026-12-15T01:00:00Z"), createdByName: "A",
          updatedAt: new Date("2026-12-15T02:00:00Z"), updatedByName: "B", publishedAt: null,
          publishedByName: null, everPublished: false,
        },
      ],
    ],
    [
      /FROM content_item_events/,
      [{ id: "2", action: "created", actorId: 7, actorName: "A", version: 1, comment: null, checklist: null, createdAt: new Date("2026-12-15T01:00:00Z") }],
    ],
  ];
  const detail = await content.getContent("12", { run, imageBase: BASE, today: "2026-12-15" });
  assert.equal(detail?.item.coverUrl, `${BASE}/${KEY}`);
  assert.equal(detail?.item.canDelete, true);
  assert.equal(detail?.item.deadlineStatus, "open");
  // 31.1: the Paths fields come back as stored.
  assert.deepEqual(
    [detail?.item.showInPaths, detail?.item.pathBefore, detail?.item.pathAfter],
    [true, "Factory job", "GKS"],
  );
  assert.equal(detail?.history[0]?.createdAt, "2026-12-15T01:00:00.000Z");
  assert.match(ran(/FROM content_item_events/)[0]?.text ?? "", /ORDER BY e\.id DESC/);
  assert.equal((await content.getContent("12", { run, imageBase: null, today: "2026-12-15" }))?.item.coverUrl, null);
});

test("options: active routes plus the item's linked ones; a bad item id is ignored", async () => {
  rules = [
    [/FROM routes/, [{ id: "gks_u", name: "GKS-U", active: true }, { id: "old", name: "Old", active: false }]],
    [/FROM universities/, [{ id: "140", name: "Cheongam College" }]],
  ];
  const out = await content.listContentOptions("12", run);
  assert.equal(out.routes.length, 2);
  assert.match(ran(/FROM routes/)[0]?.text ?? "", /active OR r\.id IN \(SELECT route_id FROM content_item_routes/);
  assert.ok(ran(/FROM routes/)[0]?.values.includes("12"));
  statements = [];
  await content.listContentOptions("x'; drop", run);
  assert.ok(ran(/FROM routes/)[0]?.values.every((v) => v !== "x'; drop"));
});

// ---------------------------------------------------------------- 30.2 review

test("review actions answer UNAUTHORIZED without a staff session, before any SQL", async () => {
  staff = null;
  const a = actions();
  assert.deepEqual(await a.sendToReview({ id: "12", version: 3, fields }), { ok: false, error: "UNAUTHORIZED" });
  assert.deepEqual(await a.requestChanges({ id: "12", version: 3, comment: "Fix it" }), { ok: false, error: "UNAUTHORIZED" });
  assert.equal(statements.length, 0);
});

test("send to review: the form saved and status in_review in one update, sent_to_review event at the new version", async () => {
  rules = [
    [LOCK, [locked()]],
    [LINKED, [{ route_id: "gks_u" }]],
    [UPDATE, [{ version: 4 }]],
  ];
  assert.deepEqual(await actions().sendToReview({ id: "12", version: 3, fields }), { ok: true, id: "12", version: 4 });
  assert.equal(ran(UPDATE).length, 1);
  assert.match(ran(UPDATE)[0]?.text ?? "", /title = [\s\S]*status = 'in_review'/);
  assert.equal(ran(/DELETE FROM content_item_routes/).length, 1);
  // Routes are replaced while the item is still a draft: the routes guard refuses them in review (security B1).
  const routesAt = statements.findLastIndex((st) => /content_item_routes/.test(st.text) && !LINKED.test(st.text));
  assert.ok(routesAt >= 0 && routesAt < statements.findIndex((st) => UPDATE.test(st.text)));
  const [event] = ran(EVENT);
  assert.ok(event?.values.includes("sent_to_review"));
  assert.ok(event?.values.includes(4));
  assert.ok(event?.values.includes(7));
  assert.ok(logs.includes("content.send_to_review actor=7 item=12 version=4"), logs.join());
});

test("send to review: publish rules fail with the field map (no ticks needed); nothing written", async () => {
  rules = [[LOCK, [locked()]]];
  const out = await actions().sendToReview({ id: "12", version: 3, fields: { ...post, coverKey: null, sourceUrl: null } });
  assert.deepEqual(out, { ok: false, error: "NOT_READY", fields: { coverKey: "coverRequired", body: "bodyRequired", sourceUrl: "sourceRequired" } });
  assert.equal(ran(UPDATE).length, 0);
  assert.equal(ran(EVENT).length, 0);
});

test("send to review: only from a draft; stale, gone, bad input, kind lock, foreign image", async () => {
  for (const status of ["in_review", "published", "archived"]) {
    rules = [[LOCK, [locked({ status })]]];
    assert.deepEqual(await actions().sendToReview({ id: "12", version: 3, fields }), { ok: false, error: "INVALID" }, status);
  }
  rules = [[LOCK, [locked({ version: 4 })]]];
  assert.deepEqual(await actions().sendToReview({ id: "12", version: 3, fields }), { ok: false, error: "STALE" });
  rules = [[LOCK, []]];
  assert.deepEqual(await actions().sendToReview({ id: "12", version: 3, fields }), { ok: false, error: "NOT_FOUND" });
  rules = [[LOCK, [locked({ everPublished: true })]]];
  assert.deepEqual(await actions().sendToReview({ id: "12", version: 3, fields: post }), {
    ok: false,
    error: "INVALID",
    fields: { kind: "kindLocked" },
  });
  assert.equal(ran(UPDATE).length, 0);
  statements = [];
  assert.deepEqual(await actions().sendToReview({ id: "12", version: 3, fields: { ...fields, title: "" } }), {
    ok: false,
    error: "INVALID",
    fields: { title: "required" },
  });
  assert.deepEqual(
    await actions().sendToReview({ id: "12", version: 3, fields: { ...post, body: imageDoc(`https://evil.example.com/${KEY}`) } }),
    { ok: false, error: "INVALID", fields: { body: "imageNotOurs" } },
  );
  assert.equal(statements.length, 0);
});

test("request changes: in_review back to draft, content untouched, changes_requested event with the trimmed comment", async () => {
  rules = [
    [LOCK, [locked({ status: "in_review", createdBy: 7 })]],
    [UPDATE, [{ version: 4 }]],
  ];
  // Any admin, the sender included.
  assert.deepEqual(await actions().requestChanges({ id: "12", version: 3, comment: "  Add the source link.\n" }), {
    ok: true,
    id: "12",
    version: 4,
  });
  const update = ran(UPDATE)[0]?.text ?? "";
  assert.match(update, /status = 'draft'[\s\S]*version = version \+ 1/);
  assert.doesNotMatch(update, /title = /);
  assert.equal(ran(/content_item_routes/).length, 0);
  const [event] = ran(EVENT);
  assert.ok(event?.values.includes("changes_requested"));
  assert.ok(event?.values.includes("Add the source link."), JSON.stringify(event?.values));
  assert.ok(event?.values.includes(4));
  assert.ok(logs.includes("content.request_changes actor=7 item=12 version=4"), logs.join());
  assert.ok(logs.every((l) => !/source link/.test(l)), "the comment stays out of the log");
});

test("request changes: comment required 1-1000 after trimming; only from review; stale; gone", async () => {
  for (const [comment, key] of [
    [" \n\t ", "commentRequired"],
    ["", "commentRequired"],
    ["x".repeat(1001), "commentTooLong"],
  ] as const) {
    assert.deepEqual(await actions().requestChanges({ id: "12", version: 3, comment }), {
      ok: false,
      error: "INVALID",
      fields: { comment: key },
    });
  }
  assert.equal(statements.length, 0);
  rules = [
    [LOCK, [locked({ status: "in_review" })]],
    [UPDATE, [{ version: 4 }]],
  ];
  assert.equal((await actions().requestChanges({ id: "12", version: 3, comment: "x".repeat(1000) })).ok, true);
  statements = [];
  for (const status of ["draft", "published", "archived"]) {
    rules = [[LOCK, [locked({ status })]]];
    assert.deepEqual(await actions().requestChanges({ id: "12", version: 3, comment: "Fix" }), { ok: false, error: "INVALID" });
  }
  rules = [[LOCK, [locked({ status: "in_review", version: 4 })]]];
  assert.deepEqual(await actions().requestChanges({ id: "12", version: 3, comment: "Fix" }), { ok: false, error: "STALE" });
  rules = [[LOCK, []]];
  assert.deepEqual(await actions().requestChanges({ id: "12", version: 3, comment: "Fix" }), { ok: false, error: "NOT_FOUND" });
  assert.equal(ran(UPDATE).length, 0);
});

const detailOf = (over: Record<string, unknown>) => ({
  id: "12", version: 5, kind: "video", status: "draft", language: "en", category: "student_stories",
  title: "T", summary: null, coverKey: KEY, videoUrl: "https://youtu.be/a", videoMinutes: 4, body: null,
  universityId: null, routeIds: [], showForGoals: [], cta: "find_my_path", featuredUntil: null,
  sourceUrl: null, applicationsOpenOn: null, deadlineOn: null, studentShown: null,
  consentSignedOn: null, showInPaths: false, pathBefore: null, pathAfter: null,
  createdAt: new Date("2026-12-15T01:00:00Z"), createdByName: "A",
  updatedAt: new Date("2026-12-15T02:00:00Z"), updatedByName: "B", publishedAt: null,
  publishedByName: null, everPublished: false, ...over,
});
const ev = (id: string, action: string, version: number, actorId: number, actorName: string, comment: string | null = null) => ({
  id, action, actorId, actorName, version, comment, checklist: null, createdAt: new Date(`2026-12-15T0${id}:00:00Z`),
});

test("detail in review: review shows the latest sender; no changes note", async () => {
  rules = [
    [/FROM content_items c[\s\S]*WHERE c\.id = /, [detailOf({ status: "in_review", version: 5 })]],
    [
      /FROM content_item_events/,
      [
        ev("5", "sent_to_review", 5, 8, "Hsu Wai"),
        ev("4", "changes_requested", 4, 9, "Ko Ko", "Add a source"),
        ev("3", "sent_to_review", 3, 7, "Aye"),
        ev("1", "created", 1, 7, "Aye"),
      ],
    ],
  ];
  const detail = await content.getContent("12", { run, imageBase: BASE, today: "2026-12-15" });
  assert.deepEqual(detail?.review, { sentBy: { id: 8, name: "Hsu Wai" }, sentAt: "2026-12-15T05:00:00.000Z" });
  assert.equal(detail?.changesNote, null);
  // History keeps its 30.1 shape; the comment shows on changes_requested.
  assert.deepEqual(detail?.history[1], {
    id: "4", action: "changes_requested", actorName: "Ko Ko", version: 4, comment: "Add a source", checklist: null,
    createdAt: "2026-12-15T04:00:00.000Z",
  });
  assert.match(ran(/FROM content_item_events/)[0]?.text ?? "", /actor_id AS "actorId"/);
});

test("detail of a draft: the changes note shows while the version matches, and goes after the next save", async () => {
  const history = [ev("4", "changes_requested", 4, 9, "Ko Ko", "Add a source"), ev("3", "sent_to_review", 3, 7, "Aye")];
  rules = [
    [/FROM content_items c[\s\S]*WHERE c\.id = /, [detailOf({ status: "draft", version: 4 })]],
    [/FROM content_item_events/, history],
  ];
  const detail = await content.getContent("12", { run, imageBase: BASE, today: "2026-12-15" });
  assert.deepEqual(detail?.changesNote, {
    comment: "Add a source",
    by: { id: 9, name: "Ko Ko" },
    at: "2026-12-15T04:00:00.000Z",
  });
  assert.equal(detail?.review, null);
  rules = [
    [/FROM content_items c[\s\S]*WHERE c\.id = /, [detailOf({ status: "draft", version: 5 })]],
    [/FROM content_item_events/, history],
  ];
  assert.equal((await content.getContent("12", { run, imageBase: BASE, today: "2026-12-15" }))?.changesNote, null);
});

test("list status=in_review: the rows and total follow it; counts still follow only the search", async () => {
  const parsed: unknown[] = [];
  const deps = { getStaff: async () => staff, list: async (query: unknown) => (parsed.push(query), {}) };
  for (const search of ["status=in_review&kind=post", "status=published", ""])
    await content.contentListResponse(new URLSearchParams(search), deps);
  assert.deepEqual(
    parsed.map((q) => Reflect.get(Object(q), "status")),
    ["in_review", "all", "all"],
  );
  rules = [
    [/AS "inReview"/, [{ all: 3, video: 2, short: 0, post: 1, inReview: 1, total: 1 }]],
    [/ORDER BY c\.updated_at DESC/, [{ ...listRow, status: "in_review" }]],
  ];
  const page = await content.listContent({ page: 1, q: "gks", kind: "all", status: "in_review" }, { run, today: "2026-12-15" });
  assert.deepEqual(page.counts, { all: 3, video: 2, short: 0, post: 1, inReview: 1 });
  assert.equal(page.total, 1);
  const [counts, rows] = statements;
  assert.match(counts?.text ?? "", /FILTER \(WHERE [\s\S]*c\.status = [\s\S]*\)::int AS total/);
  assert.match(rows?.text ?? "", /c\.status = /);
  assert.ok(rows?.values.includes("in_review"));
  // The count query's WHERE is the search alone.
  assert.match(counts?.text ?? "", /WHERE \(c\.title ILIKE/);
});

test("the stale backstop throws so the transaction rolls back the route change; the answer is STALE", async () => {
  let rolledBack = false;
  const rollingTransact: Transact = async (fn) => {
    try {
      return await fn(run);
    } catch (error) {
      rolledBack = true;
      throw error;
    }
  };
  rules = [
    [LOCK, [locked()]],
    [LINKED, [{ route_id: "gks_u" }]],
    [UPDATE, []],
  ];
  const w = content.createContentWriter(rollingTransact, (line) => logs.push(line));
  const values = (await import("@/features/content/schemas")).contentFieldsSchema.parse(fields);
  assert.deepEqual(await w.sendToReview({ id: "12", version: 3, values, userId: 7 }), { ok: false, error: "STALE" });
  assert.equal(rolledBack, true);
  assert.equal(ran(EVENT).length, 0);
});

test("publish with partial fields maps zod's own messages to content.errors keys", async () => {
  const { title: _omit, ...partial } = fields;
  void _omit;
  const out = await actions().publishContent({
    id: "12",
    version: 3,
    checklist,
    fields: partial as unknown as ContentFieldsInput,
  });
  assert.equal(out.ok, false);
  const map = (out as { fields?: Record<string, string> }).fields ?? {};
  for (const value of Object.values(map)) assert.match(value, /^[A-Za-z]+$/);
  assert.ok(Object.keys(map).length > 0);
});
