import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  campusPhotoUrl,
  CONTENT_IMAGE_MAX_BYTES,
  contentPublicUrl,
  createCampusPhotoWriter,
  createContentImageWriter,
  createContentImageUpload,
  sniffContentImage,
  type ContentImageWriter,
} from "./content-images";

// 30.1 image upload: the bytes decide (never file.type or the name), EXIF JPEGs are refused, keys and headers are
// server-chosen, and only generated content/ keys reach the content bucket. A fake client stands in for R2.

const ID = "0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const BASE = "https://content.example.com";
const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...new TextEncoder().encode(p)] : p)));
const seg = (marker: number, payload: number[] | string) => {
  const body = typeof payload === "string" ? [...new TextEncoder().encode(payload)] : payload;
  const len = body.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...body];
};
const SOS = [0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9];
const jpeg = bytes([0xff, 0xd8], seg(0xe0, "JFIF\0\x01\x01"), seg(0xdb, [0, 1, 2]), SOS);
const exifJpeg = bytes([0xff, 0xd8], seg(0xe0, "JFIF\0"), seg(0xe1, "Exif\0\0MM\0*"), SOS);
const xmpJpeg = bytes([0xff, 0xd8], seg(0xe1, "http://ns.adobe.com/xap/1.0/\0<x/>"), SOS);
const chunk = (fourcc: string, size: number) => [
  ...new TextEncoder().encode(fourcc), size & 0xff, (size >> 8) & 0xff, 0, 0, ...new Array(size + (size % 2)).fill(0),
];
const riff = (...chunks: number[][]) => {
  const inner = chunks.flat();
  const size = inner.length + 4;
  return bytes("RIFF", [size & 0xff, (size >> 8) & 0xff, 0, 0], "WEBP", inner);
};
const webp = riff(chunk("VP8 ", 10));
const exifWebp = riff(chunk("VP8X", 10), chunk("VP8 ", 10), chunk("EXIF", 6));

test("sniff: JPEG and WebP by their bytes; everything else is refused", () => {
  assert.deepEqual(sniffContentImage(jpeg), { ok: true, ext: "jpg", contentType: "image/jpeg" });
  assert.deepEqual(sniffContentImage(webp), { ok: true, ext: "webp", contentType: "image/webp" });
  assert.deepEqual(sniffContentImage(xmpJpeg), { ok: false, reason: "imageHasExif" });
  assert.deepEqual(sniffContentImage(riff(chunk("VP8X", 10), chunk("VP8 ", 10), chunk("XMP ", 6))), {
    ok: false,
    reason: "imageHasExif",
  });
  // A chunk whose size runs past the end of the file.
  const cut = riff(chunk("VP8 ", 10));
  assert.deepEqual(sniffContentImage(cut.slice(0, cut.length - 2)), { ok: false, reason: "imageInvalid" });
  const lying = riff(chunk("VP8 ", 10));
  lying[16] = 200; // VP8 chunk claims 200 bytes, file has 10
  assert.deepEqual(sniffContentImage(lying), { ok: false, reason: "imageInvalid" });
  assert.deepEqual(sniffContentImage(exifJpeg), { ok: false, reason: "imageHasExif" });
  assert.deepEqual(sniffContentImage(exifWebp), { ok: false, reason: "imageHasExif" });
  for (const bad of [
    bytes("<!DOCTYPE html><script>alert(1)</script>"),
    bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    bytes([0x89], "PNG\r\n\x1a\n"),
    bytes("GIF89a"),
    bytes("RIFF\0\0\0\0WAVEfmt "),
    bytes([0xff, 0xd8, 0xff]),
    bytes([0xff, 0xd8], [0xff, 0xe0, 0xff, 0xff]), // segment length past the end
    new Uint8Array(),
  ])
    assert.equal(sniffContentImage(bad).ok, false);
});

type Put = { key: string; bytes: Uint8Array; contentType: string };
let puts: Put[];
let logs: string[];
let staff: { userId: number } | null;
let writer: ContentImageWriter | null;
let failPut: boolean;
beforeEach(() => {
  puts = [];
  logs = [];
  staff = { userId: 7 };
  failPut = false;
  writer = {
    async put(key, b, contentType) {
      if (failPut) throw Object.assign(new Error("R2 PUT failed: 500 secret"), { code: "X" });
      puts.push({ key, bytes: b, contentType });
    },
  };
});

const upload = createContentImageUpload({
  getStaff: async () => staff,
  writer: () => {
    if (!writer) throw new Error("R2_CONTENT_BUCKET is required");
    return writer;
  },
  publicUrl: () => (writer ? BASE : null),
  log: (line) => logs.push(line),
  newId: () => ID,
});
const form = (data: Uint8Array, type = "image/jpeg", name = "photo.jpg") => {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array(data)], name, { type }));
  return fd;
};

test("a student or signed-out session gets UNAUTHORIZED before the file is read", async () => {
  staff = null;
  assert.deepEqual(await upload(form(jpeg)), { ok: false, error: "UNAUTHORIZED" });
  assert.equal(puts.length, 0);
});

test("a JPEG is stored at a server key with the server's type; the public URL comes back", async () => {
  assert.deepEqual(await upload(form(jpeg, "text/html", "x.html")), {
    ok: true,
    key: `content/${ID}.jpg`,
    url: `${BASE}/content/${ID}.jpg`,
  });
  assert.deepEqual(puts.map((p) => [p.key, p.contentType]), [[`content/${ID}.jpg`, "image/jpeg"]]);
  assert.deepEqual(logs, [`content.upload actor=7 key=content/${ID}.jpg`]);
});

test("a WebP is stored as .webp with image/webp whatever the browser said", async () => {
  const out = await upload(form(webp, "image/jpeg", "a.jpg"));
  assert.deepEqual(out, { ok: true, key: `content/${ID}.webp`, url: `${BASE}/content/${ID}.webp` });
  assert.equal(puts[0]?.contentType, "image/webp");
});

test("HTML renamed .jpg with type image/jpeg, an EXIF JPEG, a big file, no file: INVALID, nothing stored", async () => {
  const html = bytes("<html><script>alert(1)</script></html>");
  assert.deepEqual(await upload(form(html, "image/jpeg", "a.jpg")), { ok: false, error: "INVALID", fields: { coverKey: "imageInvalid" } });
  assert.deepEqual(await upload(form(exifJpeg)), { ok: false, error: "INVALID", fields: { coverKey: "imageHasExif" } });
  const big = new Uint8Array(CONTENT_IMAGE_MAX_BYTES + 1);
  big.set(jpeg);
  assert.deepEqual(await upload(form(big)), { ok: false, error: "INVALID", fields: { coverKey: "imageTooLarge" } });
  assert.deepEqual(await upload(new FormData()), { ok: false, error: "INVALID", fields: { coverKey: "imageInvalid" } });
  assert.equal(puts.length, 0);
});

test("bucket env missing: FAILED with a fixed log line; a storage error: FAILED, code only", async () => {
  writer = null;
  assert.deepEqual(await upload(form(jpeg)), { ok: false, error: "FAILED" });
  assert.deepEqual(logs, ["content.upload_failed actor=7 reason=not_configured"]);
  writer = { put: async () => { throw Object.assign(new Error("secret"), { code: "X1" }); } };
  logs = [];
  assert.deepEqual(await upload(form(jpeg)), { ok: false, error: "FAILED" });
  assert.deepEqual(logs, ["content.upload_failed actor=7 name=Error code=X1"]);
});

test("content bucket equal to the private bucket: the upload is FAILED, not_configured", async () => {
  const same = createContentImageUpload({
    getStaff: async () => staff,
    writer: () =>
      createContentImageWriter({
        R2_ACCOUNT_ID: "a",
        R2_BUCKET: "private",
        R2_CONTENT_BUCKET: "private",
        R2_CONTENT_ACCESS_KEY_ID: "k",
        R2_CONTENT_SECRET_ACCESS_KEY: "s",
      }),
    publicUrl: () => BASE,
    log: (line) => logs.push(line),
    newId: () => ID,
  });
  assert.deepEqual(await same(form(jpeg)), { ok: false, error: "FAILED" });
  assert.deepEqual(logs, ["content.upload_failed actor=7 reason=not_configured"]);
});

test("public URL: https only, trailing slash dropped, else null", () => {
  assert.equal(contentPublicUrl({ R2_CONTENT_PUBLIC_URL: "https://cdn.meetta.com/" }), "https://cdn.meetta.com");
  assert.equal(contentPublicUrl({ R2_CONTENT_PUBLIC_URL: "http://cdn.meetta.com" }), null);
  assert.equal(contentPublicUrl({ R2_CONTENT_PUBLIC_URL: "https://cdn.meetta.com/x?y" }), null);
  assert.equal(contentPublicUrl({}), null);
});

test("the content client needs its own R2_CONTENT_* env and writes only generated content/ keys", async () => {
  assert.throws(() => createContentImageWriter({ R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "private" }), /R2_CONTENT_/);
  // The public content bucket can never be the private student bucket.
  assert.throws(
    () =>
      createContentImageWriter({
        R2_ACCOUNT_ID: "a",
        R2_BUCKET: "private",
        R2_CONTENT_BUCKET: "private",
        R2_CONTENT_ACCESS_KEY_ID: "k",
        R2_CONTENT_SECRET_ACCESS_KEY: "s",
      }),
    /R2_CONTENT_BUCKET/,
  );
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const client = createContentImageWriter(
    { R2_ACCOUNT_ID: "acct", R2_CONTENT_BUCKET: "public-content", R2_CONTENT_ACCESS_KEY_ID: "k", R2_CONTENT_SECRET_ACCESS_KEY: "s" },
    async (url, init) => {
      calls.push({ url, init });
      return new Response(null, { status: 200 });
    },
  );
  for (const key of ["universities/1/a.jpg", "students/1/passport.jpg", `content/${ID}.png`, `content/../${ID}.jpg`])
    await assert.rejects(client.put(key, jpeg, "image/jpeg"), /content key/);
  await client.put(`content/${ID}.jpg`, jpeg, "image/jpeg");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, `https://acct.r2.cloudflarestorage.com/public-content/content/${ID}.jpg`);
  const headers = new Headers(calls[0]?.init?.headers);
  assert.equal(headers.get("content-type"), "image/jpeg");
  assert.equal(headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(calls[0]?.init?.method, "PUT");
});

// ---- 30.4 campus photos in the content bucket ----

const PHOTO_KEY = `universities/140/${ID}.jpg`;
const contentEnv = {
  R2_ACCOUNT_ID: "acct",
  R2_BUCKET: "private",
  R2_CONTENT_BUCKET: "public-content",
  R2_CONTENT_ACCESS_KEY_ID: "k",
  R2_CONTENT_SECRET_ACCESS_KEY: "s",
  R2_CONTENT_PUBLIC_URL: "https://pub.example.r2.dev",
};

test("campus photo writer: same content bucket and env, only universities/<id>/<uuid>.jpg keys, put and remove", async () => {
  assert.throws(() => createCampusPhotoWriter({ ...contentEnv, R2_CONTENT_BUCKET: "private" }), /R2_CONTENT_BUCKET/);
  assert.throws(() => createCampusPhotoWriter({ R2_ACCOUNT_ID: "a", R2_BUCKET: "private" }), /R2_CONTENT_/);
  // No public URL: a photo could be stored but never shown, so the writer refuses (upload_failed).
  assert.throws(() => createCampusPhotoWriter({ ...contentEnv, R2_CONTENT_PUBLIC_URL: undefined }), /R2_CONTENT_PUBLIC_URL/);
  assert.throws(() => createCampusPhotoWriter({ ...contentEnv, R2_CONTENT_PUBLIC_URL: "http://x.r2.dev" }), /R2_CONTENT_PUBLIC_URL/);
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  let status = 200;
  const client = createCampusPhotoWriter(contentEnv, async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status });
  });
  for (const key of [
    `content/${ID}.jpg`,
    `universities/0/${ID}.jpg`,
    `universities/140/${ID}.webp`,
    `universities/140/../${ID}.jpg`,
    `universities/x/${ID}.jpg`,
    "students/1/passport.jpg",
  ]) {
    await assert.rejects(client.put(key, jpeg, "image/jpeg"), /campus photo key/);
    await assert.rejects(client.remove(key), /campus photo key/);
  }
  assert.equal(calls.length, 0);
  await client.put(PHOTO_KEY, jpeg, "image/jpeg");
  await client.remove(PHOTO_KEY);
  assert.deepEqual(
    calls.map((c) => [c.init?.method, c.url]),
    [
      ["PUT", `https://acct.r2.cloudflarestorage.com/public-content/${PHOTO_KEY}`],
      ["DELETE", `https://acct.r2.cloudflarestorage.com/public-content/${PHOTO_KEY}`],
    ],
  );
  assert.equal(new Headers(calls[0]?.init?.headers).get("content-type"), "image/jpeg");
  // A missing object is already removed; other failures throw.
  status = 404;
  await client.remove(PHOTO_KEY);
  status = 500;
  await assert.rejects(client.remove(PHOTO_KEY), /DELETE failed: 500/);
  await assert.rejects(client.put(PHOTO_KEY, jpeg, "image/jpeg"), /PUT failed: 500/);
});

test("campus photo URL: public URL + key; null when the env is empty or the key is not a campus photo key", () => {
  const env = { R2_CONTENT_PUBLIC_URL: "https://pub.example.r2.dev/" };
  assert.equal(campusPhotoUrl(PHOTO_KEY, env), `https://pub.example.r2.dev/${PHOTO_KEY}`);
  assert.equal(campusPhotoUrl(PHOTO_KEY, {}), null);
  assert.equal(campusPhotoUrl(PHOTO_KEY, { R2_CONTENT_PUBLIC_URL: "" }), null);
  assert.equal(campusPhotoUrl(`content/${ID}.jpg`, env), null);
  assert.equal(campusPhotoUrl(`universities/140/../${ID}.jpg`, env), null);
  assert.equal(campusPhotoUrl("universities/140/a.jpg", env), null);
});
