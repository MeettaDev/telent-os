import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { R2PhotoWriter, R2Reader } from "./r2";
import type { PhotoStore } from "./university-photos";

// 29.1 campus photo: the JPEG check, the link signer, the two actions on an in-memory store and
// R2, and the store's SQL on a fake runner. The row lock on the real database is in
// university-photos.db.test.ts (REVIEW_DB_TEST=1).

let mod: typeof import("./university-photos");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./university-photos");
});

/** A minimal JPEG: SOI, an APP0 segment, then a frame header with the given marker and size. */
function jpeg(
  width: number,
  height: number,
  o: { marker?: number; size?: number; sof?: boolean } = {},
) {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array<number>(14).fill(0)];
  const sof =
    o.sof === false
      ? []
      : [
          0xff,
          o.marker ?? 0xc0,
          0x00,
          0x11,
          0x08,
          height >> 8,
          height & 0xff,
          width >> 8,
          width & 0xff,
          0x03,
          ...new Array<number>(9).fill(0),
        ];
  const head = [0xff, 0xd8, ...app0, ...sof, 0xff, 0xda, 0x00, 0x02];
  const bytes = new Uint8Array(Math.max(o.size ?? 0, head.length + 2));
  bytes.set(head);
  bytes.set([0xff, 0xd9], bytes.length - 2);
  return bytes;
}

test("jpegDimensions reads the first SOF0, SOF1 or SOF2 frame header", () => {
  assert.deepEqual(mod.jpegDimensions(jpeg(1600, 900)), {
    width: 1600,
    height: 900,
  });
  assert.deepEqual(mod.jpegDimensions(jpeg(640, 480, { marker: 0xc1 })), {
    width: 640,
    height: 480,
  });
  assert.deepEqual(mod.jpegDimensions(jpeg(800, 1200, { marker: 0xc2 })), {
    width: 800,
    height: 1200,
  });
  // No frame header before the scan, a lossless (SOF3) frame, not a JPEG, truncated.
  assert.equal(mod.jpegDimensions(jpeg(1, 1, { sof: false })), null);
  assert.equal(mod.jpegDimensions(jpeg(100, 100, { marker: 0xc3 })), null);
  assert.equal(mod.jpegDimensions(new TextEncoder().encode("%PDF-1.7")), null);
  assert.equal(mod.jpegDimensions(jpeg(100, 100).slice(0, 25)), null);
  assert.equal(mod.jpegDimensions(jpeg(0, 100)), null);
});

// ---- the link signer ----

const reader = (fail = false): R2Reader => ({
  async presignGet(key, contentType, seconds) {
    if (fail)
      throw Object.assign(new TypeError("R2_BUCKET is required"), {
        code: "ENV",
      });
    return {
      url: `https://r2.test/${key}?type=${contentType}&expires=${seconds}`,
      expiresAt: "x",
    };
  },
  async exists() {
    return true;
  },
});

test("photo links are signed for 24 h as image/jpeg; a signing failure is null and logs id, name and code only", async () => {
  const logged: string[] = [];
  const log = (line: string) => void logged.push(line);
  const ok = mod.createPhotoLink(() => reader(), log);
  assert.equal(
    await ok("140", "universities/140/a.jpg"),
    "https://r2.test/universities/140/a.jpg?type=image/jpeg&expires=86400",
  );
  const broken = mod.createPhotoLink(() => reader(true), log);
  assert.equal(await broken("140", "universities/140/a.jpg"), null);
  const missingEnv = mod.createPhotoLink(() => {
    throw new Error("R2_ACCOUNT_ID is required");
  }, log);
  assert.equal(await missingEnv("174", "universities/174/b.jpg"), null);
  assert.deepEqual(logged, [
    "photo.link_failed university=140 name=TypeError code=ENV",
    "photo.link_failed university=174 name=Error code=-",
  ]);
});

// ---- the actions on an in-memory store and R2 ----

type Row = { key: string | null; updatedAt: Date | null; by: number | null };
let rows: Map<number, Row>;
let objects: Set<string>;
let logged: string[];
let later: (() => Promise<void>)[];
let history: { id: number; before: unknown; after: unknown; by: number }[];
let staff: { userId: number } | null;
let failPut: boolean;
let failRemove: boolean;
let swapFailure: Error | null;
/** Runs between the pre-check and the locked compare: another tab's commit. */
let raceKey: string | null | undefined;
let puts: { key: string; type: string; size: number }[];

const newKey = (id: number, n: number) =>
  `universities/${id}/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.jpg`;

const store: PhotoStore = {
  async currentKey(id) {
    return rows.get(id)?.key;
  },
  async swap({ universityId, expectedKey, key, userId }) {
    if (swapFailure) throw swapFailure;
    const row = rows.get(universityId);
    if (!row) return "not_found";
    if (raceKey !== undefined) row.key = raceKey;
    if (row.key !== expectedKey) return "stale";
    history.push({
      id: universityId,
      before: { photo: row.key },
      after: { photo: key },
      by: userId,
    });
    const updatedAt = key === null ? null : new Date("2026-12-15T10:00:00Z");
    rows.set(universityId, { key, updatedAt, by: key === null ? null : userId });
    return key === null
      ? null
      : { key, updatedAt: "2026-12-15T10:00:00.000Z", updatedByName: "Aye" };
  },
};

const r2: R2PhotoWriter = {
  async put(key, bytes, type) {
    if (failPut) throw new Error("R2 PUT failed: 500");
    puts.push({ key, type, size: bytes.length });
    objects.add(key);
  },
  async remove(key) {
    if (failRemove) throw new Error("R2 DELETE failed: 500");
    objects.delete(key);
  },
};

let actions: ReturnType<typeof import("./university-photos").createUniversityPhotoActions>;

beforeEach(() => {
  rows = new Map([
    [140, { key: null, updatedAt: null, by: null }],
    [174, { key: newKey(174, 1), updatedAt: new Date(), by: 3 }],
  ]);
  objects = new Set([newKey(174, 1)]);
  logged = [];
  later = [];
  history = [];
  staff = { userId: 5 };
  failPut = false;
  failRemove = false;
  swapFailure = null;
  raceKey = undefined;
  puts = [];
  let n = 100;
  actions = mod.createUniversityPhotoActions({
    async requireStaff() {
      if (!staff) throw new Error("NEXT_REDIRECT");
      return staff;
    },
    store,
    r2: () => r2,
    link: async (id, key) => `https://r2.test/${key}`,
    log: (line) => void logged.push(line),
    later: (task) => void later.push(task),
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
});

const flushLater = async () => {
  for (const task of later.splice(0)) await task();
};

function form(
  universityId: string,
  expectedKey: string,
  file: Blob | string | null = new File([jpeg(1600, 900)], "photo.jpg", {
    type: "image/jpeg",
  }),
) {
  const data = new FormData();
  data.set("universityId", universityId);
  data.set("expectedKey", expectedKey);
  if (file !== null) data.set("file", file);
  return data;
}

test("upload on an empty panel: one object at a server-made key, the row and a history row from {photo: null}", async () => {
  const result = await actions.setUniversityPhoto(form("140", ""));
  const key = newKey(140, 101);
  assert.deepEqual(result, {
    ok: true,
    photo: {
      key,
      url: `https://r2.test/${key}`,
      updatedAt: "2026-12-15T10:00:00.000Z",
      updatedByName: "Aye",
    },
  });
  assert.deepEqual(puts, [{ key, type: "image/jpeg", size: jpeg(1600, 900).length }]);
  assert.deepEqual([...objects].sort(), [newKey(174, 1), key].sort());
  assert.deepEqual(history, [
    { id: 140, before: { photo: null }, after: { photo: key }, by: 5 },
  ]);
  assert.equal(later.length, 0, "no old object to remove");
  assert.deepEqual(logged, ["photo.set actor=5 university=140"]);
});

test("replace: the old object is removed after commit; a failing delete never changes the result", async () => {
  const result = await actions.setUniversityPhoto(form("174", newKey(174, 1)));
  assert.equal(result.ok, true);
  assert.ok(objects.has(newKey(174, 1)), "removed only after the response");
  failRemove = true;
  await flushLater();
  assert.ok(objects.has(newKey(174, 1)));
  assert.deepEqual(logged, [
    "photo.set actor=5 university=174",
    "photo.old_remove_failed university=174 name=Error code=-",
  ]);
  failRemove = false;
  await actions.setUniversityPhoto(form("174", newKey(174, 101)));
  await flushLater();
  assert.deepEqual([...objects].sort(), [newKey(174, 1), newKey(174, 102)].sort());
  assert.deepEqual(history.at(-1)?.before, { photo: newKey(174, 101) });
});

test("a stale key is refused before anything goes to R2: replace, remove, and upload from an empty panel after another upload", async () => {
  rows.set(140, { key: newKey(140, 9), updatedAt: new Date(), by: 3 });
  const before = [...objects];
  assert.deepEqual(await actions.setUniversityPhoto(form("140", "")), {
    ok: false,
    error: "stale",
  });
  assert.deepEqual(
    await actions.setUniversityPhoto(form("174", newKey(174, 7))),
    { ok: false, error: "stale" },
  );
  assert.deepEqual(
    await actions.removeUniversityPhoto({
      universityId: "174",
      expectedKey: newKey(174, 7),
    }),
    { ok: false, error: "stale" },
  );
  assert.deepEqual(puts, []);
  assert.deepEqual([...objects], before);
  assert.deepEqual(history, []);
});

test("a commit between the pre-check and the lock: stale, and the new object is removed", async () => {
  raceKey = newKey(140, 50);
  assert.deepEqual(await actions.setUniversityPhoto(form("140", "")), {
    ok: false,
    error: "stale",
  });
  assert.equal(puts.length, 1);
  assert.ok(!objects.has(puts[0]!.key), "the losing upload's object is gone");
  assert.deepEqual(history, []);
});

test("a failed database write after the put removes the new object; upload_failed, id/name/code logged", async () => {
  swapFailure = Object.assign(new Error("connection lost"), { code: "P1017" });
  assert.deepEqual(await actions.setUniversityPhoto(form("140", "")), {
    ok: false,
    error: "upload_failed",
  });
  assert.equal(puts.length, 1);
  assert.ok(!objects.has(puts[0]!.key));
  assert.deepEqual(logged, [
    "photo.save_failed university=140 name=Error code=P1017",
  ]);
});

test("a failed put writes nothing: upload_failed", async () => {
  failPut = true;
  assert.deepEqual(await actions.setUniversityPhoto(form("140", "")), {
    ok: false,
    error: "upload_failed",
  });
  assert.deepEqual(history, []);
  assert.deepEqual(logged, ["photo.put_failed university=140 name=Error code=-"]);
});

test("an unknown or bad university id is not_found and leaves no object", async () => {
  for (const id of ["999", "0", "abc", "2147483648"])
    assert.deepEqual(await actions.setUniversityPhoto(form(id, "")), {
      ok: false,
      error: "not_found",
    });
  assert.deepEqual(
    await actions.removeUniversityPhoto({
      universityId: "999",
      expectedKey: newKey(999, 1),
    }),
    { ok: false, error: "not_found" },
  );
  assert.deepEqual(puts, []);
});

test("invalid files are refused before any read or put: not JPEG bytes, wrong type, over 2 MB, over 1600 px, no file", async () => {
  const file = (bytes: Uint8Array<ArrayBuffer>, type = "image/jpeg") =>
    new File([bytes], "x.jpg", { type });
  const cases: (Blob | string | null)[] = [
    file(new TextEncoder().encode("%PDF-1.7 not an image")),
    file(new TextEncoder().encode("\x89PNG\r\n\x1a\n")),
    file(jpeg(800, 600), "image/png"),
    file(jpeg(800, 600, { size: 2 * 1024 * 1024 + 1 })),
    file(jpeg(4000, 4000, { size: 2 * 1024 * 1024 })),
    file(jpeg(1601, 900)),
    file(jpeg(900, 1601)),
    file(jpeg(800, 600, { sof: false })),
    "not a file",
    null,
  ];
  for (const [i, f] of cases.entries())
    assert.deepEqual(
      await actions.setUniversityPhoto(form("140", "", f)),
      { ok: false, error: "invalid_file" },
      `case ${i}`,
    );
  assert.deepEqual(puts, []);
  // Exactly 2 MB and 1600 px pass.
  const edge = await actions.setUniversityPhoto(
    form("140", "", file(jpeg(1600, 1600, { size: 2 * 1024 * 1024 }))),
  );
  assert.equal(edge.ok, true);
});

test("remove: clears the row, history {photo: key} -> {photo: null}, object removed after commit", async () => {
  const result = await actions.removeUniversityPhoto({
    universityId: 174,
    expectedKey: newKey(174, 1),
  });
  assert.deepEqual(result, { ok: true, photo: null });
  assert.equal(rows.get(174)?.key, null);
  assert.deepEqual(history, [
    { id: 174, before: { photo: newKey(174, 1) }, after: { photo: null }, by: 5 },
  ]);
  await flushLater();
  assert.equal(objects.size, 0);
  assert.deepEqual(logged, ["photo.remove actor=5 university=174"]);
});

test("remove with no key, or an over-long one, is stale and writes nothing", async () => {
  for (const expectedKey of ["", "k".repeat(201)])
    assert.deepEqual(
      await actions.removeUniversityPhoto({ universityId: 174, expectedKey }),
      { ok: false, error: "stale" },
    );
  assert.equal(rows.get(174)?.key, newKey(174, 1));
});

test("signed out: both actions stop at requireStaff; nothing is read or written", async () => {
  staff = null;
  await assert.rejects(actions.setUniversityPhoto(form("140", "")));
  await assert.rejects(
    actions.removeUniversityPhoto({ universityId: 174, expectedKey: newKey(174, 1) }),
  );
  assert.deepEqual(puts, []);
  assert.deepEqual(history, []);
});

test("a photo whose link fails to sign still saves: url null, key kept", async () => {
  actions = mod.createUniversityPhotoActions({
    requireStaff: async () => ({ userId: 5 }),
    store,
    r2: () => r2,
    link: async () => null,
    log: () => {},
    later: () => {},
  });
  const result = await actions.setUniversityPhoto(form("140", ""));
  assert.ok(result.ok && result.photo);
  assert.equal(result.photo.url, null);
  assert.match(result.photo.key, /^universities\/140\/[0-9a-f-]{36}\.jpg$/);
});

// ---- the store's SQL on a fake runner ----

test("store.swap locks the row, compares, and writes the three columns and a history row in one transaction; never version or updated_*", async () => {
  const statements: { text: string; values: unknown[] }[] = [];
  let inTx = false;
  const replies: unknown[][] = [
    [{ key: "universities/7/old.jpg" }],
    [{ key: "universities/7/new.jpg", updatedAt: new Date("2026-12-15T10:00:00Z"), updatedByName: "Aye" }],
  ];
  const run = async (query: { sql: string; values: unknown[] }) => {
    assert.ok(inTx, "every statement runs inside the transaction");
    statements.push({ text: query.sql, values: query.values });
    return replies[statements.length - 1] ?? [];
  };
  const photoStore = mod.createPhotoStore(
    async () => [],
    async (fn) => {
      inTx = true;
      try {
        return await fn(run);
      } finally {
        inTx = false;
      }
    },
  );
  assert.deepEqual(
    await photoStore.swap({
      universityId: 7,
      expectedKey: "universities/7/old.jpg",
      key: "universities/7/new.jpg",
      userId: 5,
    }),
    {
      key: "universities/7/new.jpg",
      updatedAt: "2026-12-15T10:00:00.000Z",
      updatedByName: "Aye",
    },
  );
  const [lock, write] = statements;
  assert.ok(lock && write);
  assert.match(lock.text, /FOR UPDATE/);
  assert.match(write.text, /photo_key = /);
  assert.match(write.text, /INSERT INTO university_histories/);
  assert.match(write.text, /jsonb_build_object\('photo'/);
  assert.doesNotMatch(write.text, /(^|[\s,])(version|updated_at|updated_by) =/);

  // A different key under the lock: stale, nothing written.
  statements.length = 0;
  replies.splice(0, replies.length, [{ key: "universities/7/other.jpg" }]);
  assert.equal(
    await photoStore.swap({
      universityId: 7,
      expectedKey: "universities/7/old.jpg",
      key: null,
      userId: 5,
    }),
    "stale",
  );
  assert.equal(statements.length, 1);
  // No row: not_found.
  statements.length = 0;
  replies.splice(0, replies.length, []);
  assert.equal(
    await photoStore.swap({ universityId: 7, expectedKey: null, key: null, userId: 5 }),
    "not_found",
  );
});

// ---- 29.1 review fixes ----

test("B1: an R2 put that never answers is aborted at the writer's timeout (TimeoutError); so is remove", async () => {
  const { createR2Writer } = await import("./r2");
  const realFetch = globalThis.fetch;
  let calls = 0;
  // Never answers; only the request's own signal ends it, as with a real fetch.
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    const signal = input instanceof Request ? input.signal : init?.signal;
    return new Promise<Response>((_, reject) => {
      if (signal?.aborted) reject(signal.reason);
      signal?.addEventListener("abort", () => reject(signal.reason));
    });
  };
  try {
    const writer = createR2Writer(
      {
        R2_ACCOUNT_ID: "acct",
        R2_ACCESS_KEY_ID: "id",
        R2_SECRET_ACCESS_KEY: "secret",
        R2_BUCKET: "bucket",
      },
      Date.now,
      50,
    );
    const started = Date.now();
    await assert.rejects(
      writer.put("universities/1/a.jpg", jpeg(10, 10), "image/jpeg"),
      { name: "TimeoutError" },
    );
    await assert.rejects(writer.remove("universities/1/a.jpg"), {
      name: "TimeoutError",
    });
    assert.ok(Date.now() - started < 2000);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("B1: a timed-out put is upload_failed, logged with name=TimeoutError; nothing written", async () => {
  actions = mod.createUniversityPhotoActions({
    requireStaff: async () => ({ userId: 5 }),
    store,
    r2: () => ({
      put: async () => {
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      },
      remove: async () => {},
    }),
    link: async () => null,
    log: (line) => void logged.push(line),
    later: () => {},
  });
  assert.deepEqual(await actions.setUniversityPhoto(form("140", "")), {
    ok: false,
    error: "upload_failed",
  });
  assert.deepEqual(history, []);
  assert.deepEqual(logged, [
    "photo.put_failed university=140 name=TimeoutError code=-",
  ]);
});

test("N1: a swap that throws after its commit landed keeps the new object (the row points at it) and removes the old one later", async () => {
  const committedThenThrow: PhotoStore = {
    currentKey: store.currentKey,
    async swap(input) {
      await store.swap(input);
      throw new Error("connection lost after COMMIT");
    },
  };
  actions = mod.createUniversityPhotoActions({
    requireStaff: async () => ({ userId: 5 }),
    store: committedThenThrow,
    r2: () => r2,
    link: async () => null,
    log: (line) => void logged.push(line),
    later: (task) => void later.push(task),
    newId: () => "00000000-0000-4000-8000-000000000777",
  });
  assert.deepEqual(
    await actions.setUniversityPhoto(form("174", newKey(174, 1))),
    { ok: false, error: "upload_failed" },
  );
  assert.equal(rows.get(174)?.key, newKey(174, 777));
  assert.ok(objects.has(newKey(174, 777)), "the saved photo's object stays");
  await flushLater();
  assert.ok(!objects.has(newKey(174, 1)), "the replaced object goes");
  assert.deepEqual(logged, [
    "photo.save_failed university=174 name=Error code=-",
  ]);
});

test("N1: when the re-read after a failed swap cannot tell, the new object is kept (an orphan beats a broken photo)", async () => {
  let reads = 0;
  actions = mod.createUniversityPhotoActions({
    requireStaff: async () => ({ userId: 5 }),
    store: {
      async currentKey(id) {
        if (++reads > 1) throw new Error("database down");
        return store.currentKey(id);
      },
      async swap() {
        throw new Error("database down");
      },
    },
    r2: () => r2,
    link: async () => null,
    log: (line) => void logged.push(line),
    later: () => {},
  });
  assert.deepEqual(await actions.setUniversityPhoto(form("140", "")), {
    ok: false,
    error: "upload_failed",
  });
  assert.equal(puts.length, 1);
  assert.ok(objects.has(puts[0]!.key));
});

test("N2: a remove whose database write throws is upload_failed, logged, and leaves the object", async () => {
  swapFailure = Object.assign(new Error("connection lost"), { code: "P1017" });
  assert.deepEqual(
    await actions.removeUniversityPhoto({
      universityId: 174,
      expectedKey: newKey(174, 1),
    }),
    { ok: false, error: "upload_failed" },
  );
  assert.equal(later.length, 0);
  assert.ok(objects.has(newKey(174, 1)));
  assert.deepEqual(logged, [
    "photo.remove_failed university=174 name=Error code=P1017",
  ]);
});
