import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { TEMPLATE_SAMPLE_KEY } from "@/features/task-templates/tree-schema";
import {
  TEMPLATE_SAMPLE_MAX_BYTES,
  createTemplateSampleActions,
  sniffSampleImage,
  type SampleStore,
} from "./template-samples";

// 39.1 (L5, L6) template sample images: staff only, the bytes decide the type, location metadata is refused in all
// three formats, keys are server-made template-samples/<uuid>.<ext> in the private bucket, and the preview signs only
// such keys. A fake store stands in for R2.

const ID = "0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const enc = (s: string) => [...new TextEncoder().encode(s)];
const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? enc(p) : p)));

// JPEG
const seg = (marker: number, payload: string) => {
  const body = enc(payload);
  const len = body.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...body];
};
const SOS = [0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9];
const jpeg = bytes([0xff, 0xd8], seg(0xe0, "JFIF\0\x01\x01"), SOS);
const exifJpeg = bytes([0xff, 0xd8], seg(0xe1, "Exif\0\0MM\0*"), SOS);
const xmpJpeg = bytes([0xff, 0xd8], seg(0xe1, "http://ns.adobe.com/xap/1.0/\0<x/>"), SOS);

// WebP
const chunk = (fourcc: string, size: number) => [...enc(fourcc), size & 0xff, (size >> 8) & 0xff, 0, 0, ...new Array(size + (size % 2)).fill(0)];
const riff = (...chunks: number[][]) => {
  const inner = chunks.flat();
  const size = inner.length + 4;
  return bytes("RIFF", [size & 0xff, (size >> 8) & 0xff, 0, 0], "WEBP", inner);
};
const webp = riff(chunk("VP8 ", 10));
const exifWebp = riff(chunk("VP8X", 10), chunk("VP8 ", 10), chunk("EXIF", 6));
const xmpWebp = riff(chunk("VP8X", 10), chunk("VP8 ", 10), chunk("XMP ", 6));

// PNG (CRCs are not checked: zeros)
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const pngChunk = (type: string, data: number[] | string) => {
  const body = typeof data === "string" ? enc(data) : data;
  return [...be32(body.length), ...enc(type), ...body, 0, 0, 0, 0];
};
const SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR = pngChunk("IHDR", new Array(13).fill(1));
const IDAT = pngChunk("IDAT", [1, 2, 3]);
const IEND = pngChunk("IEND", []);
const png = (...extra: number[][]) => bytes(SIG, IHDR, ...extra, IDAT, IEND);

test("sniff: JPEG, PNG and WebP by their bytes", () => {
  assert.deepEqual(sniffSampleImage(jpeg), { ok: true, ext: "jpg", contentType: "image/jpeg" });
  assert.deepEqual(sniffSampleImage(webp), { ok: true, ext: "webp", contentType: "image/webp" });
  assert.deepEqual(sniffSampleImage(png()), { ok: true, ext: "png", contentType: "image/png" });
  // A plain text chunk with another keyword is fine.
  assert.deepEqual(sniffSampleImage(png(pngChunk("tEXt", "Comment\0hello"))).ok, true);
});

test("sniff: location metadata is refused in every format (JPEG EXIF/XMP, WebP EXIF/XMP, PNG eXIf and XMP text)", () => {
  const refused = { ok: false, reason: "imageHasLocation" };
  for (const image of [
    exifJpeg,
    xmpJpeg,
    exifWebp,
    xmpWebp,
    png(pngChunk("eXIf", "MM\0*\0\0\0\x08")),
    png(pngChunk("iTXt", "XML:com.adobe.xmp\0\0\0\0\0<x:xmpmeta/>")),
    png(pngChunk("tEXt", "XML:com.adobe.xmp\0<x/>")),
    png(pngChunk("zTXt", "XML:com.adobe.xmp\0\0xx")),
    // ImageMagick's raw profiles carry EXIF/XMP as hex text.
    png(pngChunk("tEXt", "Raw profile type exif\0\nexif\n 12\n45786966")),
    png(pngChunk("zTXt", "Raw profile type xmp\0\0xx")),
    png(pngChunk("iTXt", "Raw profile type APP1\0\0\0\0\0xx")),
  ])
    assert.deepEqual(sniffSampleImage(image), refused);
});

test("sniff: anything else, or a cut or lying file, is imageInvalid", () => {
  const invalid = { ok: false, reason: "imageInvalid" };
  const lying = png();
  lying[8 + 3] = 200; // IHDR claims 200 bytes
  for (const image of [
    bytes("<svg/>"),
    bytes("GIF89a"),
    bytes(SIG),
    bytes(SIG, IHDR, IDAT), // no IEND
    bytes(SIG, IDAT, IEND), // IHDR not first
    lying,
    png().slice(0, png().length - 3),
    jpeg.slice(0, 6),
  ])
    assert.deepEqual(sniffSampleImage(image), invalid);
});

const form = (data: Uint8Array, name = "IMG_0001.jpg", type = "image/jpeg") => {
  const fd = new FormData();
  fd.set("file", new File([new Uint8Array(data)], name, { type }));
  return fd;
};

let puts: { key: string; size: number; contentType: string }[];
let signed: string[];
let logged: string[];
let staff: boolean;
let fail: boolean;
const store: SampleStore = {
  async put(key, data, contentType) {
    if (fail) throw Object.assign(new Error("boom"), { name: "TypeError" });
    puts.push({ key, size: data.length, contentType });
  },
  async presignGet(key, contentType) {
    if (fail) throw new Error("boom");
    signed.push(`${key} ${contentType}`);
    return { url: `https://r2.example/${key}?sig`, expiresAt: "2026-12-17T10:05:00.000Z" };
  },
};
const actions = createTemplateSampleActions({
  requireStaff: async () => {
    if (!staff) throw new Error("NEXT_REDIRECT");
    return { userId: 7 };
  },
  store: () => store,
  log: (line) => logged.push(line),
  newId: () => ID,
});

beforeEach(() => {
  puts = [];
  signed = [];
  logged = [];
  staff = true;
  fail = false;
});

test("upload: staff only; a non-staff call throws before any read or write", async () => {
  staff = false;
  await assert.rejects(actions.uploadTemplateSample(form(png())));
  assert.deepEqual(puts, []);
});

test("upload: a PNG lands at template-samples/<uuid>.png in the private store with its sniffed type, whatever the name and type say", async () => {
  const result = await actions.uploadTemplateSample(form(png(), "../../secret.svg", "image/svg+xml"));
  const key = `template-samples/${ID}.png`;
  assert.deepEqual(result, { ok: true, key, url: `https://r2.example/${key}?sig`, expiresAt: "2026-12-17T10:05:00.000Z" });
  assert.equal(TEMPLATE_SAMPLE_KEY.test(key), true);
  assert.deepEqual(puts, [{ key, size: png().length, contentType: "image/png" }]);
  assert.deepEqual(signed, [`${key} image/png`]);
  // Actor, key and size only: never the file name.
  assert.deepEqual(logged, [`template_sample.upload actor=7 key=${key} size=${png().length}`]);
  const jpg = await actions.uploadTemplateSample(form(jpeg));
  assert.equal(jpg.ok && jpg.key, `template-samples/${ID}.jpg`);
});

test("upload: refusals (location, type, size, missing file) write nothing and log the reason only", async () => {
  assert.deepEqual(await actions.uploadTemplateSample(form(png(pngChunk("eXIf", "MM\0*")), "home.png")), {
    ok: false,
    error: "INVALID",
    reason: "imageHasLocation",
  });
  assert.deepEqual(await actions.uploadTemplateSample(form(bytes("<svg/>"))), { ok: false, error: "INVALID", reason: "imageInvalid" });
  assert.deepEqual(await actions.uploadTemplateSample(new FormData()), { ok: false, error: "INVALID", reason: "imageInvalid" });
  const big = new Uint8Array(TEMPLATE_SAMPLE_MAX_BYTES + 1);
  big.set(png());
  assert.deepEqual(await actions.uploadTemplateSample(form(big)), { ok: false, error: "INVALID", reason: "imageTooLarge" });
  assert.deepEqual(puts, []);
  assert.equal(logged[0], `template_sample.refused actor=7 reason=imageHasLocation size=${png(pngChunk("eXIf", "MM\0*")).length}`);
  assert.equal(logged.some((l) => l.includes("home.png")), false);
});

test("upload: exactly 5 MB is accepted; a storage failure is FAILED", async () => {
  // SIG 8 + IHDR 25 + IDAT 12 + pad + IEND 12 = exactly 5 MB.
  const padded = bytes(SIG, IHDR, pngChunk("IDAT", new Array(TEMPLATE_SAMPLE_MAX_BYTES - 57).fill(0)), IEND);
  assert.equal(padded.length, TEMPLATE_SAMPLE_MAX_BYTES);
  assert.equal((await actions.uploadTemplateSample(form(padded))).ok, true);
  fail = true;
  assert.deepEqual(await actions.uploadTemplateSample(form(png())), { ok: false, error: "FAILED" });
  assert.match(logged.at(-1)!, /^template_sample\.upload_failed actor=7 name=TypeError/);
});

test("preview: signs only template-samples keys, with the type from the extension; staff only", async () => {
  const keys = [`template-samples/${ID}.webp`, `template-samples/${ID}.jpg`];
  assert.deepEqual(await actions.signTemplateSamples({ keys }), {
    ok: true,
    links: Object.fromEntries(
      keys.map((key) => [key, { url: `https://r2.example/${key}?sig`, expiresAt: "2026-12-17T10:05:00.000Z" }]),
    ),
  });
  assert.deepEqual(signed, [`${keys[0]} image/webp`, `${keys[1]} image/jpeg`]);
  signed = [];
  for (const bad of [
    [`students/1/${ID}.jpg`],
    [`template-samples/${ID}.jpeg`],
    [`template-samples/../${ID}.jpg`],
    [],
    Array(21).fill(keys[0]),
  ])
    assert.deepEqual(await actions.signTemplateSamples({ keys: bad }), { ok: false, error: "INVALID" });
  assert.deepEqual(signed, []);
  staff = false;
  await assert.rejects(actions.signTemplateSamples({ keys }));
});
