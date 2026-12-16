import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import {
  historySchema,
  publishCheckSchema,
  revisionSchema,
} from "@/features/task-templates/schemas";
import { treeKeys } from "@/features/task-templates/publish";
import type { TemplateTree } from "@/features/task-templates/tree-schema";
import { sampleTree, text } from "@/features/task-templates/tree-test-utils";
import { createTestAuth, insertUser, signIn, testEnv } from "./auth-test-utils";
import type { PublishStore } from "./task-template-publish";

// The 18.5 publish action and history reads on a fake store (the SQL ran end to end on PGlite
// by hand, with revision 1's real tree; no PGlite test is committed: not a direct dependency).

let publish: typeof import("./task-template-publish");
let t: Awaited<ReturnType<typeof createTestAuth>>;
let headers: Headers;
let logged: string[];
let calls: string[];
let draft: { tree: unknown; version: number } | null;
let staleOnPublish: boolean;

before(async () => {
  Object.assign(process.env, testEnv);
  publish = await import("./task-template-publish");
});

/** The sample made publishable: no cycle (a "children" parent whose child waits on it), two files for two slots. */
function revisionOne(): TemplateTree {
  const tree = sampleTree();
  tree.tasks[1].steps[1].prerequisites = [];
  tree.tasks[0].steps[0].papers[0].config.minimumFiles = 2;
  return tree;
}
const revisionTwo = () => {
  const tree = revisionOne();
  tree.revision = 2;
  tree.tasks[0].content.title = text("Passport scan");
  return tree;
};

const published = () => [
  {
    revision: 1,
    tree: revisionOne(),
    publishedAt: new Date("2026-11-27T04:51:45.387Z"),
    publishedByName: null,
  },
  {
    revision: 2,
    tree: revisionTwo(),
    publishedAt: new Date("2026-12-02T03:00:00.000Z"),
    publishedByName: "Staff A",
  },
];

const store: PublishStore = {
  async catalog() {
    calls.push("catalog");
    return [
      {
        kind: "route",
        id: "care",
        label: "routes.care",
        university: null,
        universityId: null,
        active: true,
      },
    ];
  },
  async published() {
    calls.push("published");
    return published();
  },
  // Like the SQL: STALE_VERSION unless the master is still at the expected revision.
  async publish(input) {
    calls.push(`publish ${JSON.stringify(input)}`);
    return staleOnPublish || input.expectedRevision !== masterRevision
      ? "STALE_VERSION"
      : masterRevision + 1;
  },
};
let masterRevision: number;
const writer = {
  draft: async () => draft,
  publishedKeys: async () => published().flatMap((row) => treeKeys(row.tree)),
};

/** The sample's own keys stand in for PROTECTED_KEYS. */
const protectedKeys = ["passport-copy", "passport-copy:upload/passport"];

let actions: ReturnType<
  typeof import("./task-template-publish").createPublishActions
>;

beforeEach(async () => {
  t = await createTestAuth();
  headers = new Headers();
  logged = [];
  calls = [];
  draft = { tree: revisionTwo(), version: 7 };
  staleOnPublish = false;
  masterRevision = 2;
  const { createStaffGuards } = await import("./staff");
  actions = publish.createPublishActions({
    requireStaff: createStaffGuards(() => t.auth.api.getSession({ headers }))
      .requireStaff,
    writer,
    store,
    log: (line) => void logged.push(line),
    protectedKeys,
  });
});

async function signInAs(role: string) {
  const email = `${role}@meetta.test`;
  const user = await insertUser(t.auth, {
    email,
    role,
    password: "correct-horse",
  });
  headers = await signIn(t.auth, email, "correct-horse");
  return Number(user.id);
}

test("publishDraft: signed out is redirected before any read", async () => {
  await assert.rejects(actions.publishDraft({ version: 7 }), (error: unknown) =>
    String(Reflect.get(Object(error), "digest")).startsWith("NEXT_REDIRECT"),
  );
  assert.deepEqual(calls, []);
});

test("publishDraft: a clean draft publishes at the master's revision, with the session user", async () => {
  const userId = await signInAs("admin");
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: true,
    revision: 3,
  });
  assert.ok(
    calls.includes(
      `publish ${JSON.stringify({ version: 7, expectedRevision: 2, userId })}`,
    ),
  );
  assert.deepEqual(logged, [
    `task_template.publish actor=${userId} version=7 revision=3`,
  ]);
});

test("publishDraft: blocked drafts are refused with the problem count; nothing is written", async () => {
  await signInAs("admin");
  const tree = revisionTwo();
  tree.tasks[0].content.title.mm = ""; // empty Myanmar is allowed: not counted
  tree.tasks[1].steps[0].applicability = [{ routeId: "gone" }];
  draft = { tree, version: 7 };
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "PUBLISH_BLOCKED",
    problems: 1,
  });
  assert.ok(!calls.some((c) => c.startsWith("publish ")));
});

test("publishDraft: stale version, a lost race, no draft, bad input, corrupt tree", async () => {
  await signInAs("super_admin");
  assert.deepEqual(await actions.publishDraft({ version: 6 }), {
    ok: false,
    error: "STALE_VERSION",
  });
  staleOnPublish = true;
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "STALE_VERSION",
  });
  assert.deepEqual(await actions.publishDraft({ version: 0 }), {
    ok: false,
    error: "INVALID",
  });
  assert.deepEqual(
    await actions.publishDraft({ version: 7, extra: 1 } as never),
    { ok: false, error: "INVALID" },
  );
  draft = { tree: { revision: 2, tasks: "x" }, version: 7 };
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "INVALID",
  });
  draft = null;
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "NO_DRAFT",
  });
  assert.deepEqual(logged, []);
});

test("publishDraft: the expected revision is the last published row validated against; a master ahead of it is STALE_VERSION", async () => {
  await signInAs("admin");
  masterRevision = 3;
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "STALE_VERSION",
  });
  assert.ok(calls.some((c) => c.includes('"expectedRevision":2')));
});

test("publishDraft: a lost race after which the draft is gone (published or discarded) is NO_DRAFT", async () => {
  await signInAs("admin");
  const store2: PublishStore = {
    ...store,
    async publish() {
      draft = null;
      return "STALE_VERSION";
    },
  };
  const racing = publish.createPublishActions({
    requireStaff: async () => ({ userId: 1 }),
    writer,
    store: store2,
    log: () => {},
    protectedKeys,
  });
  assert.deepEqual(await racing.publishDraft({ version: 7 }), {
    ok: false,
    error: "NO_DRAFT",
  });
});

test("store: a unique violation or a lock/transaction timeout is STALE_VERSION; other errors are thrown", async () => {
  const failing = (error: unknown) =>
    publish.createPublishStore(
      async () => [],
      async () => {
        throw error;
      },
      async () => [],
    );
  const input = { version: 7, expectedRevision: 2, userId: 1 };
  for (const error of [
    { code: "23505" },
    { code: "P2002" },
    { code: "55P03" },
    { code: "57014" },
    { code: "P2028" },
  ])
    assert.equal(await failing(error).publish(input), "STALE_VERSION");
  await assert.rejects(failing(new Error("boom")).publish(input), /boom/);
});

test("publish check: version, live revision, problems and the change summary vs live", async () => {
  const tree = revisionTwo();
  tree.tasks[0].content.title = { en: "Passport (new)", mm: "" };
  draft = { tree, version: 9 };
  const check = await publish.getPublishCheck(writer, store, protectedKeys);
  assert.deepEqual(publishCheckSchema.parse(check), check);
  assert.deepEqual(check, {
    version: 9,
    liveRevision: 2,
    problems: [],
    changes: [
      {
        kind: "changed",
        level: "item",
        key: "passport-copy",
        title: { en: "Passport (new)", mm: "" },
      },
    ],
  });
  draft = null;
  assert.equal(await publish.getPublishCheck(writer, store), null);
});

test("history: newest first, seeded as null, change counts vs the previous revision", async () => {
  const history = await publish.getHistory(store);
  assert.deepEqual(historySchema.parse(history), history);
  assert.deepEqual(history.revisions, [
    {
      revision: 2,
      publishedAt: "2026-12-02T03:00:00.000Z",
      publishedByName: "Staff A",
      changes: 1,
    },
    {
      revision: 1,
      publishedAt: "2026-11-27T04:51:45.387Z",
      publishedByName: null,
      changes: 0,
    },
  ]);
});

test("revision page: number, date and the stages of that revision; null when unknown or malformed", async () => {
  const one = await publish.getRevisionPage("1", store);
  assert.ok(one);
  assert.deepEqual(revisionSchema.parse(one), one);
  assert.deepEqual(Object.keys(one), ["revision", "publishedAt", "stages"]);
  assert.equal(one.publishedAt, "2026-11-27T04:51:45.387Z");
  assert.equal(
    one.stages.find((s) => s.stage === "documents")?.items[0].text.title.en,
    "Passport copy",
  );
  const two = await publish.getRevisionPage("2", store);
  assert.equal(
    two?.stages.find((s) => s.stage === "documents")?.items[0].text.title.en,
    "Passport scan",
  );
  for (const bad of ["3", "0", "x", "1.5", "-1", "9999999999"])
    assert.equal(await publish.getRevisionPage(bad, store), null);
});

test("publishDraft (35.3): an empty staff stage publishes; one holding items or a new built-in order is PUBLISH_BLOCKED", async () => {
  await signInAs("admin");
  const withStage = (keys: string[]) => {
    const tree = revisionTwo();
    tree.stages = keys.map((key) =>
      key.startsWith("stage-")
        ? { key, custom: { title: text("Lang"), icon: "house" as const } }
        : { key, custom: null },
    );
    return tree;
  };
  const order = [
    "consultation",
    "documents",
    "stage-lang",
    "application",
    "visa",
    "arrival",
    "study",
  ];
  draft = { tree: withStage(order), version: 7 };
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: true,
    revision: 3,
  });
  masterRevision = 2;
  const holding = withStage(order);
  holding.tasks[0].stage = "stage-lang";
  draft = { tree: holding, version: 7 };
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "PUBLISH_BLOCKED",
    problems: 1,
  });
  draft = {
    tree: withStage([
      "consultation",
      "visa",
      "documents",
      "application",
      "arrival",
      "study",
    ]),
    version: 7,
  };
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "PUBLISH_BLOCKED",
    problems: 1,
  });
  assert.equal(calls.filter((c) => c.startsWith("publish ")).length, 1);
});

test("publishDraft (35.4): a staff-added required information step and an upload with no papers are PUBLISH_BLOCKED", async () => {
  await signInAs("admin");
  const tree = revisionTwo();
  const [upload] = tree.tasks[0].steps;
  const staff = (key: string, kind: "information" | "upload", completion: "none" | "review") => ({
    ...structuredClone(upload),
    key,
    kind,
    completion,
    sortOrder: 9,
    required: true,
    papers: [],
  });
  tree.tasks[0].steps.push(staff("uat35-info", "information", "none"), staff("uat35-upload", "upload", "review"));
  draft = { tree, version: 7 };
  assert.deepEqual(await actions.publishDraft({ version: 7 }), {
    ok: false,
    error: "PUBLISH_BLOCKED",
    problems: 2,
  });
  assert.equal(calls.filter((c) => c.startsWith("publish ")).length, 0);
});
