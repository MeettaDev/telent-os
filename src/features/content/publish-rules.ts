import type { ContentFieldKey, ContentFields } from "./schemas";
import { tiptapIsEmpty } from "./tiptap-schema";
import { youtubeId } from "./video-embed";

// 30.1 publish rules (Q7, Q10, trust rules): the one function the form, the actions and the tests use. Mirrors the
// SQL CHECK content_published_ready (30.2-content-publish-rules.sql) and is stricter on two points: an empty editor body
// counts as no body, and a video or short whose link is not YouTube needs a cover.

export type PublishFields = Pick<
  ContentFields,
  | "kind"
  | "category"
  | "coverKey"
  | "cta"
  | "videoUrl"
  | "body"
  | "sourceUrl"
  | "applicationsOpenOn"
  | "deadlineOn"
  | "studentShown"
  | "consentSignedOn"
>;

/** No student shown, or a student shown with a signed consent date. */
export const consentOk = (v: Pick<PublishFields, "studentShown" | "consentSignedOn">) =>
  v.studentShown === null || v.consentSignedOn !== null;

/**
 * Whether the website can build a thumbnail from this link by itself: only YouTube links (same hosts and
 * address shapes as meetta-landing `youtubeThumbnail`, through the shared embed rules). Facebook, TikTok and
 * short links can't, so those videos need an uploaded cover (user, 2026-12-17).
 */
export const hasAutoThumbnail = (link: string | null): boolean => youtubeId(link) !== null;

/** Field → content.errors key for each rule the item breaks; {} when it can be published. */
export function publishProblems(item: PublishFields): Partial<Record<ContentFieldKey, string>> {
  const out: Partial<Record<ContentFieldKey, string>> = {};
  // A cover is required for posts, and for videos and shorts whose link gives no thumbnail of its own
  // (anything but YouTube); a YouTube video may publish without one (user, 2026-12-17).
  if (item.coverKey === null) {
    if (item.kind === "post") out.coverKey = "coverRequired";
    else if (item.videoUrl !== null && !hasAutoThumbnail(item.videoUrl)) out.coverKey = "coverRequiredForLink";
  }
  if (item.cta === null) out.cta = "ctaRequired";
  if (item.kind === "post") {
    if (item.body === null || tiptapIsEmpty(item.body)) out.body = "bodyRequired";
  } else if (item.videoUrl === null) out.videoUrl = "videoRequired";
  if (item.sourceUrl === null) out.sourceUrl = "sourceRequired"; // every item (user, 2026-12-17)
  if (!consentOk(item)) out.consentSignedOn = "consentRequired";
  return out;
}
