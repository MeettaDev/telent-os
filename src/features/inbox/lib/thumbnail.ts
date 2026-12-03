import { isStreamCdnUrl } from "./attachment-rules";

/** Stream's resized version of a CDN image (w, h in pixels, cropped); null when the link is not on the CDN. */
export function thumbnailUrl(url: string, width: number, height: number): string | null {
  if (!isStreamCdnUrl(url)) return null;
  const resized = new URL(url);
  resized.searchParams.set("w", String(width));
  resized.searchParams.set("h", String(height));
  resized.searchParams.set("resize", "crop");
  return resized.toString();
}
