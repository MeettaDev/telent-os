import { isStreamCdnUrl } from "./attachment-rules";

/** The link of the attachment at `index`, only when it is on Stream's CDN; else null. */
export function linkAt(attachments: { asset_url?: string; image_url?: string }[], index: number): string | null {
  const attachment = attachments[index];
  const url = attachment?.asset_url ?? attachment?.image_url ?? null;
  return url && isStreamCdnUrl(url) ? url : null;
}
