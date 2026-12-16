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

/** An official source link is required: Scholarships or Study guide, or either date set. */
export const needsSource = (v: Pick<PublishFields, "category" | "applicationsOpenOn" | "deadlineOn">) =>
  v.category === "scholarships" || v.category === "study_guide" || v.deadlineOn !== null || v.applicationsOpenOn !== null;

/** No student shown, or a student shown with a signed consent date. */
export const consentOk = (v: Pick<PublishFields, "studentShown" | "consentSignedOn">) =>
  v.studentShown === null || v.consentSignedOn !== null;

/** Field → content.errors key for each rule the item breaks; {} when it can be published. */
export function publishProblems(item: PublishFields): Partial<Record<ContentFieldKey, string>> {
  const out: Partial<Record<ContentFieldKey, string>> = {};
  if (item.coverKey === null) out.coverKey = "coverRequired";
  if (item.cta === null) out.cta = "ctaRequired";
  if (item.kind === "post") {
    if (item.body === null || tiptapIsEmpty(item.body)) out.body = "bodyRequired";
  } else if (item.videoUrl === null) out.videoUrl = "videoRequired";
  if (needsSource(item) && item.sourceUrl === null) out.sourceUrl = "sourceRequired";
  if (!consentOk(item)) out.consentSignedOn = "consentRequired";
  return out;
}
