import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contentFieldsSchema,
  contentListQuerySchema,
  publishContentInputSchema,
  type ContentFieldsInput,
} from "./schemas";

const KEY = "content/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.webp";
const validFields: ContentFieldsInput = {
  kind: "video",
  language: "my",
  category: "scholarships",
  title: "  GKS scholarship 2027  ",
  summary: "  ",
  coverKey: KEY,
  videoUrl: "https://www.youtube.com/watch?v=abc",
  videoMinutes: 5,
  body: null,
  universityId: "",
  routeIds: ["gks", "gks"],
  showForGoals: ["scholar", "scholar"],
  cta: "scholarship_options",
  featuredUntil: "",
  sourceUrl: "https://www.studyinkorea.go.kr/gks",
  applicationsOpenOn: "2027-01-01",
  deadlineOn: "2027-03-01",
  studentShown: null,
  consentSignedOn: null,
};

const errors = (input: Partial<ContentFieldsInput>) => {
  const parsed = contentFieldsSchema.safeParse({ ...validFields, ...input });
  return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message]));
};

test("valid fields are trimmed, blanks become null, lists are de-duplicated", () => {
  const v = contentFieldsSchema.parse(validFields);
  assert.equal(v.title, "GKS scholarship 2027");
  assert.equal(v.summary, null);
  assert.equal(v.universityId, null);
  assert.equal(v.featuredUntil, null);
  assert.deepEqual(v.routeIds, ["gks"]);
  assert.deepEqual(v.showForGoals, ["scholar"]);
});

test("title: required, 140 max, one line", () => {
  assert.deepEqual(errors({ title: "   " }), { title: "required" });
  assert.deepEqual(errors({ title: "x".repeat(141) }), { title: "tooLong" });
  assert.deepEqual(errors({ title: "a\nb" }), { title: "oneLine" });
  assert.deepEqual(errors({ title: "x".repeat(140) }), {});
});

test("enums refuse unknown values", () => {
  assert.deepEqual(Object.keys(errors({ kind: "reel" as never })), ["kind"]);
  assert.deepEqual(Object.keys(errors({ language: "th" as never })), ["language"]);
  assert.deepEqual(Object.keys(errors({ category: "news" as never })), ["category"]);
  assert.deepEqual(Object.keys(errors({ cta: "buy_now" as never })), ["cta"]);
  assert.deepEqual(Object.keys(errors({ showForGoals: ["rich"] as never })), ["showForGoals.0"]);
});

test("cover key must be a generated content key", () => {
  for (const coverKey of ["universities/1/x.jpg", "content/x.jpg", `${KEY}.png`, `../${KEY}`])
    assert.deepEqual(errors({ coverKey }), { coverKey: "invalid" }, coverKey);
  assert.deepEqual(errors({ coverKey: null }), {});
});

test("video link: https YouTube, Facebook or TikTok only", () => {
  for (const videoUrl of ["https://youtu.be/x", "https://m.facebook.com/watch/1", "https://vt.tiktok.com/Z/", "https://fb.watch/x"])
    assert.deepEqual(errors({ videoUrl }), {}, videoUrl);
  for (const videoUrl of ["http://youtube.com/x", "https://vimeo.com/1", "https://youtube.com.evil.io/x", "https://youtu.be/a b", 'https://youtu.be/"x', "javascript:alert(1)"])
    assert.deepEqual(errors({ videoUrl }), { videoUrl: "videoUrlInvalid" }, videoUrl);
});

test("minutes 1 to 600, whole", () => {
  assert.deepEqual(errors({ videoMinutes: 0 }), { videoMinutes: "minutesRange" });
  assert.deepEqual(errors({ videoMinutes: 601 }), { videoMinutes: "minutesRange" });
  assert.deepEqual(errors({ videoMinutes: 1.5 }), { videoMinutes: "invalid" });
});

test("posts carry a body and no video; videos and shorts no body", () => {
  const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }] };
  assert.deepEqual(errors({ kind: "post", body }), { videoUrl: "notForPosts", videoMinutes: "notForPosts" });
  assert.deepEqual(errors({ kind: "post", body, videoUrl: null, videoMinutes: null }), {});
  assert.deepEqual(errors({ body }), { body: "postsOnly" });
});

test("body: the Tiptap allow-list and the 256 KB limit", () => {
  const post = { kind: "post" as const, videoUrl: null, videoMinutes: null };
  const link = (href: string) => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href } }] }] }],
  });
  assert.deepEqual(errors({ ...post, body: link("javascript:alert(1)") }), { body: "linkNotHttps" });
  assert.deepEqual(errors({ ...post, body: { type: "doc", content: [{ type: "codeBlock" }] } }), { body: "bodyInvalid" });
  const big = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "က".repeat(90_000) }] }] };
  assert.deepEqual(errors({ ...post, body: big }), { body: "bodyTooLong" });
});

test("source link: https with a host", () => {
  for (const sourceUrl of ["http://gks.go.kr", "https://localhost/x", "ftp://a.com", "https://a .com"])
    assert.deepEqual(errors({ sourceUrl }), { sourceUrl: "sourceUrlInvalid" }, sourceUrl);
});

test("dates: real dates, deadline not before open", () => {
  assert.deepEqual(errors({ deadlineOn: "2027-02-30" }), { deadlineOn: "invalidDate" });
  assert.deepEqual(errors({ featuredUntil: "tomorrow" }), { featuredUntil: "invalidDate" });
  assert.deepEqual(errors({ applicationsOpenOn: "2027-03-02" }), { deadlineOn: "deadlineBeforeOpen" });
  // Past dates are allowed (edge-cases B3).
  assert.deepEqual(errors({ featuredUntil: "2020-01-01", applicationsOpenOn: "2019-01-01", deadlineOn: "2020-01-01" }), {});
});

test("consent date needs a student; student name 80 max", () => {
  assert.deepEqual(errors({ consentSignedOn: "2026-12-01" }), { consentSignedOn: "consentNeedsStudent" });
  assert.deepEqual(errors({ studentShown: "x".repeat(81) }), { studentShown: "tooLong" });
  assert.deepEqual(errors({ studentShown: " Ko Aung ", consentSignedOn: "2026-12-01" }), {});
});

test("routes: 20 max", () => {
  assert.deepEqual(errors({ routeIds: Array.from({ length: 21 }, (_, i) => `r${i}`) }), { routeIds: "tooManyRoutes" });
});

test("publish input: all five ticks are true", () => {
  const checklist = { consent: true, style: true, cta: true, facts: true, promises: true };
  assert.ok(publishContentInputSchema.safeParse({ id: "1", version: 1, checklist }).success);
  assert.ok(!publishContentInputSchema.safeParse({ id: "1", version: 1, checklist: { ...checklist, facts: false } }).success);
  assert.ok(!publishContentInputSchema.safeParse({ id: "1", version: 1, checklist: { consent: true } }).success);
  assert.ok(!publishContentInputSchema.safeParse({ id: "0", version: 1, checklist }).success);
});

test("list query: the In review chip stands alone, so a kind with it is dropped", () => {
  assert.deepEqual(contentListQuerySchema.parse({ kind: "video", status: "in_review" }), {
    page: 1,
    q: "",
    kind: "all",
    status: "in_review",
  });
  assert.equal(contentListQuerySchema.parse({ kind: "video", status: "nope" }).kind, "video");
});

test("list query: bad values fall back to defaults", () => {
  assert.deepEqual(contentListQuerySchema.parse({}), { page: 1, q: "", kind: "all", status: "all" });
  assert.deepEqual(contentListQuerySchema.parse({ page: "-2", q: "  gks ", kind: "reel", status: "draft" }), {
    page: 1,
    q: "gks",
    kind: "all",
    status: "all",
  });
  assert.deepEqual(contentListQuerySchema.parse({ page: "3", status: "in_review" }), {
    page: 3,
    q: "",
    kind: "all",
    status: "in_review",
  });
  assert.equal(contentListQuerySchema.parse({ kind: "short" }).kind, "short");
});
