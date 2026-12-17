import assert from "node:assert/strict";
import { test } from "node:test";
import { consentOk, hasAutoThumbnail, publishProblems, type PublishFields } from "./publish-rules";

const KEY = "content/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.jpg";
const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] };
const video: PublishFields = {
  kind: "video",
  category: "student_stories",
  coverKey: KEY,
  cta: "find_my_path",
  videoUrl: "https://youtu.be/dQw4w9WgXcQ",
  body: null,
  sourceUrl: "https://www.studyinkorea.go.kr",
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

test("next-step button is required; cover only for posts", () => {
  assert.deepEqual(publishProblems({ ...video, coverKey: null, cta: null }), { cta: "ctaRequired" });
  assert.deepEqual(publishProblems({ ...video, kind: "short", coverKey: null }), {});
  assert.deepEqual(publishProblems({ ...post, coverKey: null }), { coverKey: "coverRequired" });
});

test("a video without a cover needs one unless its link is YouTube", () => {
  for (const url of [
    "https://www.facebook.com/watch/?v=123456789",
    "https://www.tiktok.com/@a/video/1234567890123",
    "https://vm.tiktok.com/ZMabcdef/",
    "http://youtu.be/dQw4w9WgXcQ",
    "https://youtu.be/abc",
    "not a link",
  ]) {
    for (const kind of ["video", "short"] as const)
      assert.deepEqual(
        publishProblems({ ...video, kind, coverKey: null, videoUrl: url }),
        { coverKey: "coverRequiredForLink" },
        `${kind} ${url}`,
      );
    assert.deepEqual(publishProblems({ ...video, coverKey: KEY, videoUrl: url }), {}, url);
  }
  for (const url of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://m.youtube.com/shorts/dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ?t=3",
  ])
    assert.deepEqual(publishProblems({ ...video, coverKey: null, videoUrl: url }), {}, url);
  assert.equal(hasAutoThumbnail("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ"), false);
  assert.equal(hasAutoThumbnail(null), false);
});

test("videos and shorts need the link; posts need a body with something in it", () => {
  assert.deepEqual(publishProblems({ ...video, kind: "short", videoUrl: null }), { videoUrl: "videoRequired" });
  assert.deepEqual(publishProblems({ ...post, body: null }), { body: "bodyRequired" });
  assert.deepEqual(publishProblems({ ...post, body: { type: "doc", content: [{ type: "paragraph" }] } }), {
    body: "bodyRequired",
  });
});

test("every item needs the official source", () => {
  for (const item of [video, { ...video, kind: "short" as const }, post, { ...video, category: "scholarships" as const }])
    assert.deepEqual(publishProblems({ ...item, sourceUrl: null }), { sourceUrl: "sourceRequired" }, item.kind);
});

test("a named student needs the consent date", () => {
  assert.deepEqual(publishProblems({ ...video, studentShown: "Ko Aung" }), { consentSignedOn: "consentRequired" });
  assert.deepEqual(publishProblems({ ...video, studentShown: "Ko Aung", consentSignedOn: "2026-12-01" }), {});
});

test("consentOk: no student shown, or a student with a signed consent date", () => {
  assert.equal(consentOk({ studentShown: null, consentSignedOn: null }), true);
  assert.equal(consentOk({ studentShown: "Ko Aung", consentSignedOn: null }), false);
  assert.equal(consentOk({ studentShown: "Ko Aung", consentSignedOn: "2026-12-01" }), true);
});
