import assert from "node:assert/strict";
import { test } from "node:test";
import { consentOk, needsSource, publishProblems, type PublishFields } from "./publish-rules";

const KEY = "content/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.jpg";
const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] };
const video: PublishFields = {
  kind: "video",
  category: "student_stories",
  coverKey: KEY,
  cta: "find_my_path",
  videoUrl: "https://youtu.be/abc",
  body: null,
  sourceUrl: null,
  applicationsOpenOn: null,
  deadlineOn: null,
  studentShown: null,
  consentSignedOn: null,
};
const post: PublishFields = { ...video, kind: "post", videoUrl: null, body };

test("a complete video, short and post are ready", () => {
  assert.deepEqual(publishProblems(video), {});
  assert.deepEqual(publishProblems({ ...video, kind: "short" }), {});
  assert.deepEqual(publishProblems(post), {});
});

test("cover and next-step button are required", () => {
  assert.deepEqual(publishProblems({ ...video, coverKey: null, cta: null }), {
    coverKey: "coverRequired",
    cta: "ctaRequired",
  });
});

test("videos and shorts need the link; posts need a body with something in it", () => {
  assert.deepEqual(publishProblems({ ...video, kind: "short", videoUrl: null }), { videoUrl: "videoRequired" });
  assert.deepEqual(publishProblems({ ...post, body: null }), { body: "bodyRequired" });
  assert.deepEqual(publishProblems({ ...post, body: { type: "doc", content: [{ type: "paragraph" }] } }), {
    body: "bodyRequired",
  });
});

test("scholarships, study guides and dated items need the official source", () => {
  for (const change of [
    { category: "scholarships" as const },
    { category: "study_guide" as const },
    { deadlineOn: "2027-03-01" },
    { applicationsOpenOn: "2027-01-01" },
  ])
    assert.deepEqual(publishProblems({ ...video, ...change }), { sourceUrl: "sourceRequired" }, JSON.stringify(change));
  assert.deepEqual(publishProblems({ ...video, category: "scholarships", sourceUrl: "https://gks.go.kr" }), {});
});

test("a named student needs the consent date", () => {
  assert.deepEqual(publishProblems({ ...video, studentShown: "Ko Aung" }), { consentSignedOn: "consentRequired" });
  assert.deepEqual(publishProblems({ ...video, studentShown: "Ko Aung", consentSignedOn: "2026-12-01" }), {});
});

test("needsSource: scholarships, study guide, or any date set", () => {
  const plain = { category: "student_stories", applicationsOpenOn: null, deadlineOn: null } as const;
  assert.equal(needsSource(plain), false);
  assert.equal(needsSource({ ...plain, category: "scholarships" }), true);
  assert.equal(needsSource({ ...plain, category: "study_guide" }), true);
  assert.equal(needsSource({ ...plain, deadlineOn: "2027-03-01" }), true);
  assert.equal(needsSource({ ...plain, applicationsOpenOn: "2027-01-01" }), true);
});

test("consentOk: no student shown, or a student with a signed consent date", () => {
  assert.equal(consentOk({ studentShown: null, consentSignedOn: null }), true);
  assert.equal(consentOk({ studentShown: "Ko Aung", consentSignedOn: null }), false);
  assert.equal(consentOk({ studentShown: "Ko Aung", consentSignedOn: "2026-12-01" }), true);
});
