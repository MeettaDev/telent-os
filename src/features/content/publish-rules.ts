import type { ContentFieldKey, ContentFields } from "./schemas";
import { tiptapIsEmpty } from "./tiptap-schema";

// 30.1 publish rules (Q7, Q10, trust rules): the one function the form, the actions and the tests use. Mirrors the
// SQL CHECK content_published_ready (and is stricter on one point: an empty editor body counts as no body).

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

/** Field → content.errors key for each rule the item breaks; {} when it can be published. */
export function publishProblems(item: PublishFields): Partial<Record<ContentFieldKey, string>> {
  const out: Partial<Record<ContentFieldKey, string>> = {};
  if (item.coverKey === null) out.coverKey = "coverRequired";
  if (item.cta === null) out.cta = "ctaRequired";
  if (item.kind === "post") {
    if (item.body === null || tiptapIsEmpty(item.body)) out.body = "bodyRequired";
  } else if (item.videoUrl === null) out.videoUrl = "videoRequired";
  const needsSource =
    item.category === "scholarships" ||
    item.category === "study_guide" ||
    item.deadlineOn !== null ||
    item.applicationsOpenOn !== null;
  if (needsSource && item.sourceUrl === null) out.sourceUrl = "sourceRequired";
  if (item.studentShown !== null && item.consentSignedOn === null) out.consentSignedOn = "consentRequired";
  return out;
}
