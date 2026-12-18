import "server-only";
import { randomUUID } from "node:crypto";
import {
  signTemplateSamplesInputSchema,
  type SignTemplateSamplesResult,
  type TemplateSampleRefusal,
  type TemplateSampleUploadResult,
} from "@/features/task-templates/tree-schema";
import { sniffContentImage } from "./content-images";
import { errorCodeToken } from "./pg-errors";
import { defaultR2, defaultR2Writer, type SignedLink } from "./r2";

// 39.1 (L5, L6) Task template sample images, in the PRIVATE bucket (never the public content bucket): staff only, the
// bytes decide the type (JPEG, PNG or WebP; never the browser's type or name), at most 5 MB of received bytes, and any
// metadata that can hold a location is refused. The server makes the key template-samples/<uuid>.<ext>; the preview
// signs only such keys. Replaced or removed images stay in the bucket (shortcut: no cleanup job, as content images).
// Logs: actor, key, size and refusal reason only, never the file name.

export const TEMPLATE_SAMPLE_MAX_BYTES = 5 * 1024 * 1024;
const PUT_TIMEOUT_MS = 30_000;

const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
type Ext = keyof typeof TYPES;
type Sniffed =
  | { ok: true; ext: Ext; contentType: (typeof TYPES)[Ext] }
  | { ok: false; reason: Exclude<TemplateSampleRefusal, "imageTooLarge"> };

const INVALID = { ok: false, reason: "imageInvalid" } as const;
const LOCATION = { ok: false, reason: "imageHasLocation" } as const;
const ascii = (b: Uint8Array, at: number, text: string) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const XMP_KEYWORD = "XML:com.adobe.xmp\0";
/** ImageMagick writes EXIF/XMP as hex text under these keywords ("Raw profile type exif", "… xmp", "… APP1"). */
const RAW_PROFILE = "Raw profile type ";

/** PNG chunks from IHDR to IEND: refused when cut short or carrying eXIf, an XMP text chunk or a raw EXIF/XMP profile. */
function pngSniff(b: Uint8Array): Sniffed {
  if (!ascii(b, 12, "IHDR")) return INVALID;
  let i = 8;
  while (i + 12 <= b.length) {
    const length = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    if (i + 12 + length > b.length) return INVALID;
    if (ascii(b, i + 4, "eXIf")) return LOCATION;
    if (
      (ascii(b, i + 4, "iTXt") || ascii(b, i + 4, "tEXt") || ascii(b, i + 4, "zTXt")) &&
      ((length >= XMP_KEYWORD.length && ascii(b, i + 8, XMP_KEYWORD)) ||
        (length >= RAW_PROFILE.length && ascii(b, i + 8, RAW_PROFILE)))
    )
      return LOCATION;
    if (ascii(b, i + 4, "IEND")) return { ok: true, ext: "png", contentType: TYPES.png };
    i += 12 + length;
  }
  return INVALID;
}

/** The image type from the file's bytes; JPEG and WebP through the content-image sniffer (its EXIF/XMP refusal). */
export function sniffSampleImage(b: Uint8Array): Sniffed {
  if (b.length > 8 && PNG_SIGNATURE.every((v, i) => b[i] === v)) return pngSniff(b);
  const sniffed = sniffContentImage(b);
  if (sniffed.ok) return sniffed;
  return sniffed.reason === "imageHasExif" ? LOCATION : INVALID;
}

/** The private bucket as this module uses it. */
export type SampleStore = {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  presignGet(key: string, contentType: string): Promise<SignedLink>;
};

/** The private bucket (R2_*): a presigned PUT sent from the server, and 300 s view links. */
export const r2SampleStore = (): SampleStore => ({
  async put(key, bytes, contentType) {
    const { url } = await defaultR2Writer().presignPut(key, { contentType, contentLength: bytes.length });
    const response = await fetch(url, {
      method: "PUT",
      headers: { "content-type": contentType, "content-length": String(bytes.length) },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(PUT_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`R2 PUT failed: ${response.status}`);
  },
  presignGet: (key, contentType) => defaultR2().presignGet(key, contentType),
});

const errorName = (error: unknown) =>
  error instanceof Error && /^\w{1,40}$/.test(error.name) ? error.name : "-";
const typeOf = (key: string) => TYPES[key.slice(key.lastIndexOf(".") + 1) as Ext];

/** uploadTemplateSample and signTemplateSamples; actions.ts binds requireStaff, the store and the log. */
export function createTemplateSampleActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  store: () => SampleStore;
  log: (line: string) => void;
  newId?: () => string;
}) {
  const newId = deps.newId ?? randomUUID;
  return {
    async uploadTemplateSample(formData: FormData): Promise<TemplateSampleUploadResult> {
      const { userId } = await deps.requireStaff();
      const refuse = (reason: TemplateSampleRefusal, size: number): TemplateSampleUploadResult => {
        deps.log(`template_sample.refused actor=${userId} reason=${reason} size=${size}`);
        return { ok: false, error: "INVALID", reason };
      };
      const file = formData.get("file");
      if (!(file instanceof File) || file.size === 0) return refuse("imageInvalid", 0);
      if (file.size > TEMPLATE_SAMPLE_MAX_BYTES) return refuse("imageTooLarge", file.size);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length > TEMPLATE_SAMPLE_MAX_BYTES) return refuse("imageTooLarge", bytes.length);
      const sniffed = sniffSampleImage(bytes);
      if (!sniffed.ok) return refuse(sniffed.reason, bytes.length);
      const key = `template-samples/${newId()}.${sniffed.ext}`;
      try {
        const store = deps.store();
        await store.put(key, bytes, sniffed.contentType);
        const link = await store.presignGet(key, sniffed.contentType);
        deps.log(`template_sample.upload actor=${userId} key=${key} size=${bytes.length}`);
        return { ok: true, key, ...link };
      } catch (error) {
        deps.log(`template_sample.upload_failed actor=${userId} name=${errorName(error)} code=${errorCodeToken(error)}`);
        return { ok: false, error: "FAILED" };
      }
    },

    async signTemplateSamples(input: unknown): Promise<SignTemplateSamplesResult> {
      const { userId } = await deps.requireStaff();
      const parsed = signTemplateSamplesInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      try {
        const store = deps.store();
        const keys = [...new Set(parsed.data.keys)];
        const links = await Promise.all(keys.map((key) => store.presignGet(key, typeOf(key))));
        return { ok: true, links: Object.fromEntries(keys.map((key, i) => [key, links[i]])) };
      } catch (error) {
        deps.log(`template_sample.sign_failed actor=${userId} name=${errorName(error)} code=${errorCodeToken(error)}`);
        return { ok: false, error: "FAILED" };
      }
    },
  };
}
