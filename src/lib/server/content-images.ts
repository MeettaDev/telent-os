import "server-only";
import { randomUUID } from "node:crypto";
import { AwsClient } from "aws4fetch";
import { CONTENT_KEY_PATTERN } from "@/features/content/tiptap-schema";
import type { ContentUploadResult } from "@/features/content/types";
import { errorCodeToken } from "./pg-errors";

// 30.1 website images (covers, thumbnails, post images) in the PUBLIC content bucket (security B2, N5, N6). Its own
// client and token (R2_CONTENT_*), separate from the private student-file bucket in r2.ts, and it takes only
// generated content/<uuid>.<jpg|webp> keys (30.4: plus campus photos at universities/<id>/<uuid>.jpg, own writer),
// so a student file can never land in the public bucket. The bytes decide the type (never the browser's file.type or
// name); a JPEG with an EXIF segment is refused (phone GPS data). Replaced images stay in the bucket (shortcut: no
// cleanup job). Logs: actor, key, error name and code only.

export const CONTENT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const CACHE_CONTROL = "public, max-age=31536000, immutable";
const CONTENT_WRITE_TIMEOUT_MS = 30_000;

type Env = Record<string, string | undefined>;

type Sniffed =
  | { ok: true; ext: "jpg" | "webp"; contentType: "image/jpeg" | "image/webp" }
  | { ok: false; reason: "imageInvalid" | "imageHasExif" };

const ascii = (b: Uint8Array, at: number, text: string) =>
  [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

/** JPEG segments up to the scan: refused when cut short or carrying an APP1 EXIF or XMP segment. */
function jpegProblem(b: Uint8Array): Sniffed | null {
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return { ok: false, reason: "imageInvalid" };
    const marker = b[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xda) return null; // start of scan: no more metadata segments
    if (marker === 0xd9) return { ok: false, reason: "imageInvalid" };
    const length = ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0);
    if (length < 2 || i + 2 + length > b.length) return { ok: false, reason: "imageInvalid" };
    // APP1 carries EXIF or XMP metadata (either can hold GPS): refused.
    if (marker === 0xe1 && (ascii(b, i + 4, "Exif\0") || ascii(b, i + 4, "http://ns.adobe.com/xap/1.0/\0")))
      return { ok: false, reason: "imageHasExif" };
    i += 2 + length;
  }
  return { ok: false, reason: "imageInvalid" };
}

/** WebP RIFF chunks: refused when cut short or carrying an EXIF or XMP chunk. */
function webpProblem(b: Uint8Array): Sniffed | null {
  let i = 12;
  while (i + 8 <= b.length) {
    const size = (b[i + 4] ?? 0) | ((b[i + 5] ?? 0) << 8) | ((b[i + 6] ?? 0) << 16) | ((b[i + 7] ?? 0) << 24);
    if (size < 0 || i + 8 + size > b.length) return { ok: false, reason: "imageInvalid" };
    if (ascii(b, i, "EXIF") || ascii(b, i, "XMP ")) return { ok: false, reason: "imageHasExif" };
    i += 8 + size + (size % 2);
  }
  return i === 12 ? { ok: false, reason: "imageInvalid" } : null;
}

/** The image type from the file's first bytes: JPEG (FF D8 FF) or WebP (RIFF....WEBP), else refused. */
export function sniffContentImage(b: Uint8Array): Sniffed {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return jpegProblem(b) ?? { ok: true, ext: "jpg", contentType: "image/jpeg" };
  if (b.length > 12 && ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP"))
    return webpProblem(b) ?? { ok: true, ext: "webp", contentType: "image/webp" };
  return { ok: false, reason: "imageInvalid" };
}

/** R2_CONTENT_PUBLIC_URL without a trailing slash, or null when unset or not a plain https origin/path. */
export function contentPublicUrl(env: Env = process.env): string | null {
  const raw = env.R2_CONTENT_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.search || url.hash || url.username || url.password) return null;
    return raw;
  } catch {
    return null;
  }
}

export type ContentImageWriter = {
  put(key: string, bytes: Uint8Array, contentType: "image/jpeg" | "image/webp"): Promise<void>;
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function required(env: Env, name: string) {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

/** The content bucket's signer and base URL from R2_ACCOUNT_ID and R2_CONTENT_*; throws while any is missing. */
function contentBucket(env: Env) {
  const bucket = required(env, "R2_CONTENT_BUCKET");
  // The public bucket must never be the private student-file bucket (security N2).
  if (bucket === env.R2_BUCKET) throw new Error("R2_CONTENT_BUCKET must differ from R2_BUCKET");
  const client = new AwsClient({
    accessKeyId: required(env, "R2_CONTENT_ACCESS_KEY_ID"),
    secretAccessKey: required(env, "R2_CONTENT_SECRET_ACCESS_KEY"),
    service: "s3",
    region: "auto",
  });
  const base = `https://${required(env, "R2_ACCOUNT_ID")}.r2.cloudflarestorage.com/${bucket}`;
  return { client, base };
}

/** The content bucket writer from R2_ACCOUNT_ID and R2_CONTENT_*; throws while any is missing. */
export function createContentImageWriter(
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
  timeoutMs = CONTENT_WRITE_TIMEOUT_MS,
): ContentImageWriter {
  const { client, base } = contentBucket(env);
  return {
    async put(key, bytes, contentType) {
      if (!CONTENT_KEY_PATTERN.test(key)) throw new Error("not a generated content key");
      const signed = await client.sign(`${base}/${key}`, {
        method: "PUT",
        headers: { "content-type": contentType, "cache-control": CACHE_CONTROL },
        body: new Uint8Array(bytes),
      });
      const response = await fetchImpl(signed.url, {
        method: "PUT",
        headers: signed.headers,
        body: new Uint8Array(bytes),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`R2 PUT failed: ${response.status}`);
    },
  };
}

/** 30.4 campus photo keys (same rule as the SQL CHECK universities_photo_key, which also ties the id to the row). */
export const CAMPUS_PHOTO_KEY_PATTERN =
  /^universities\/[1-9]\d*\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

/** The public URL of a campus photo, or null when R2_CONTENT_PUBLIC_URL is unset or the key isn't a campus photo key. */
export function campusPhotoUrl(key: string, env: Env = process.env): string | null {
  const base = contentPublicUrl(env);
  return base && CAMPUS_PHOTO_KEY_PATTERN.test(key) ? `${base}/${key}` : null;
}

/** 30.4 campus photos: the server uploads the whole JPEG to the content bucket and removes it. */
export type CampusPhotoWriter = {
  put(key: string, bytes: Uint8Array, contentType: "image/jpeg"): Promise<void>;
  /** A missing object counts as removed. */
  remove(key: string): Promise<void>;
};

/** The campus photo writer on the content bucket; it takes only universities/<id>/<uuid>.jpg keys. */
export function createCampusPhotoWriter(
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
  timeoutMs = CONTENT_WRITE_TIMEOUT_MS,
): CampusPhotoWriter {
  const { client, base } = contentBucket(env);
  // A photo stored without a public URL could never be shown: refuse (the action's put fails, upload_failed).
  if (!contentPublicUrl(env)) throw new Error("R2_CONTENT_PUBLIC_URL is required (https)");
  const send = async (key: string, init: RequestInit) => {
    if (!CAMPUS_PHOTO_KEY_PATTERN.test(key)) throw new Error("not a campus photo key");
    const signed = await client.sign(`${base}/${key}`, init);
    return fetchImpl(signed.url, {
      method: init.method,
      headers: signed.headers,
      body: init.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  };
  return {
    async put(key, bytes, contentType) {
      const response = await send(key, {
        method: "PUT",
        headers: { "content-type": contentType, "cache-control": CACHE_CONTROL },
        body: new Uint8Array(bytes),
      });
      if (!response.ok) throw new Error(`R2 PUT failed: ${response.status}`);
    },
    async remove(key) {
      const response = await send(key, { method: "DELETE" });
      if (!response.ok && response.status !== 404) throw new Error(`R2 DELETE failed: ${response.status}`);
    },
  };
}

let campusWriter: CampusPhotoWriter | undefined;
/** The process's campus photo writer from env; throws while R2_CONTENT_* is missing. */
export const defaultCampusPhotoWriter = () => (campusWriter ??= createCampusPhotoWriter());

let writer: ContentImageWriter | undefined;
/** The process's content writer from env; throws while R2_CONTENT_* is missing. */
export const defaultContentImageWriter = () => (writer ??= createContentImageWriter());

const errorName = (error: unknown) =>
  error instanceof Error && /^\w{1,40}$/.test(error.name) ? error.name : "-";

/** uploadContentImage's logic; actions.ts binds getStaff, the writer, the public URL and the log. */
export function createContentImageUpload(deps: {
  getStaff: () => Promise<{ userId: number } | null>;
  writer: () => ContentImageWriter;
  publicUrl: () => string | null;
  log: (line: string) => void;
  newId?: () => string;
}) {
  const newId = deps.newId ?? randomUUID;
  return async function uploadContentImage(formData: FormData): Promise<ContentUploadResult> {
    const staff = await deps.getStaff();
    if (!staff) return { ok: false, error: "UNAUTHORIZED" };
    const invalid = (reason: string): ContentUploadResult => ({
      ok: false,
      error: "INVALID",
      fields: { coverKey: reason },
    });
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return invalid("imageInvalid");
    if (file.size > CONTENT_IMAGE_MAX_BYTES) return invalid("imageTooLarge");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length > CONTENT_IMAGE_MAX_BYTES) return invalid("imageTooLarge");
    const sniffed = sniffContentImage(bytes);
    if (!sniffed.ok) return invalid(sniffed.reason);

    let client: ContentImageWriter;
    const base = deps.publicUrl();
    try {
      client = deps.writer();
      if (!base) throw new Error("not configured");
    } catch {
      deps.log(`content.upload_failed actor=${staff.userId} reason=not_configured`);
      return { ok: false, error: "FAILED" };
    }
    const key = `content/${newId()}.${sniffed.ext}`;
    try {
      await client.put(key, bytes, sniffed.contentType);
    } catch (error) {
      deps.log(`content.upload_failed actor=${staff.userId} name=${errorName(error)} code=${errorCodeToken(error)}`);
      return { ok: false, error: "FAILED" };
    }
    deps.log(`content.upload actor=${staff.userId} key=${key}`);
    return { ok: true, key, url: `${base}/${key}` };
  };
}
