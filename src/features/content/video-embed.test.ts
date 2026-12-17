import assert from "node:assert/strict";
import { test } from "node:test";
import { isTikTokVideo, videoEmbedSrc } from "./video-embed";

test("YouTube watch, short, youtu.be and mobile links embed through youtube-nocookie", () => {
  const src = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0";
  for (const link of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://youtube.com/shorts/dQw4w9WgXcQ",
    " https://youtu.be/dQw4w9WgXcQ ",
  ])
    assert.equal(videoEmbedSrc(link), src, link);
});

test("Facebook video and TikTok video links embed", () => {
  assert.equal(
    videoEmbedSrc("https://www.facebook.com/meetta/videos/123456"),
    "https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fmeetta%2Fvideos%2F123456&show_text=false",
  );
  assert.equal(videoEmbedSrc("https://www.tiktok.com/@meetta/video/7212345678901234567"), null); // opens on TikTok
});

test("no preview for short links, other hosts, http, bad ids or half-typed text", () => {
  for (const link of [
    null,
    "",
    "https://",
    "https://youtu.be/short",
    "http://youtu.be/dQw4w9WgXcQ",
    "https://evilyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
    "https://fb.watch/abc",
    "https://vm.tiktok.com/ZM123/",
    "https://www.facebook.com/meetta",
  ])
    assert.equal(videoEmbedSrc(link), null, String(link));
});

test("isTikTokVideo: TikTok full and short links, https only", () => {
  assert.equal(isTikTokVideo("https://www.tiktok.com/@meetta/video/7212345678901234567"), true);
  assert.equal(isTikTokVideo("https://vt.tiktok.com/ZS123/"), true);
  assert.equal(isTikTokVideo("http://www.tiktok.com/@meetta/video/7212345678901234567"), false);
  assert.equal(isTikTokVideo("https://youtu.be/abcdefghijk"), false);
  assert.equal(isTikTokVideo("https://tiktok.com.evil.example/x"), false);
  assert.equal(isTikTokVideo(null), false);
});
