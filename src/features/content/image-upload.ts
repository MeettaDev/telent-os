import type { Dictionary } from "@/common/i18n/dictionaries";
import { uploadContentImage } from "./actions";
import { signInAgain } from "./queries";

// Browser side of 30.1 uploads (cover and body images): pick JPEG/PNG/WebP, resize to a JPEG with its long edge at
// most 1600 px (EXIF rotation applied, metadata dropped), at most 2 MB, then the server action. Same resize as area 29.

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_PICK_BYTES = 20 * 1024 * 1024;
const MAX_EDGE = 1600;
const MAX_BYTES = 2 * 1024 * 1024;

export type ImageUploadResult =
  | { ok: true; key: string; url: string; name: string }
  | { ok: false; reason: "type" | "large" | "failed" };

async function toJpeg(file: File): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#fff"; // transparent PNG/WebP would turn black
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const encode = (quality: number) =>
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
  let blob = await encode(0.85);
  if (blob && blob.size > MAX_BYTES) blob = await encode(0.7);
  if (blob && blob.size > MAX_BYTES) blob = await encode(0.5);
  return blob && new File([blob], "image.jpg", { type: "image/jpeg" });
}

/** The message for a failed upload (content.upload in the dictionaries), shared by the cover and the post body. */
export const uploadMessage = (
  reason: Extract<ImageUploadResult, { ok: false }>["reason"],
  t: Dictionary["content"]["upload"],
) => (reason === "type" ? t.wrongType : reason === "large" ? t.tooLarge : t.failed);

/** Never throws: a failed resize or upload comes back as a reason. */
export async function uploadImage(file: File): Promise<ImageUploadResult> {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type))
    return { ok: false, reason: "type" };
  if (file.size > MAX_PICK_BYTES) return { ok: false, reason: "large" };
  try {
    const jpeg = await toJpeg(file);
    if (!jpeg) return { ok: false, reason: "type" };
    const form = new FormData();
    form.set("file", jpeg);
    const result = await uploadContentImage(form);
    if (!result.ok) {
      if (result.error === "UNAUTHORIZED") {
        signInAgain();
        return { ok: false, reason: "failed" };
      }
      const why = result.fields?.coverKey;
      if (why === "imageTooLarge") return { ok: false, reason: "large" };
      if (why === "imageInvalid" || why === "imageHasExif")
        return { ok: false, reason: "type" };
      return { ok: false, reason: "failed" };
    }
    return { ok: true, key: result.key, url: result.url, name: file.name };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
