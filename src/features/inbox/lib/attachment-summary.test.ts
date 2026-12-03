import assert from "node:assert/strict";
import { test } from "node:test";
import { attachmentSummary } from "./attachment-summary";

// The upload rule itself (CDN-only, no link previews) is tested in attachment-rules.test.ts.
const cdn = (name: string) => `https://asia-southeast1.gcp.stream-io-cdn.com/1/attachments/${name}?sig=x`;
const image = (url: string) => ({ type: "image", image_url: url, fallback: "slip.jpg" });
const file = (url: string, title: string) => ({ type: "file", asset_url: url, title });
const link = { type: "image", image_url: cdn("og.png"), og_scrape_url: "https://example.com" };

test("attachmentSummary: counts images and files on Stream's CDN, names the first file", () => {
  assert.deepEqual(attachmentSummary(undefined), { images: 0, files: 0, firstFileName: null });
  // "📷 3 photos"
  assert.deepEqual(attachmentSummary([image(cdn("1")), image(cdn("2")), image(cdn("3"))]), { images: 3, files: 0, firstFileName: null });
  // Mixed: "📎 3 attachments"; the link preview never counts.
  assert.deepEqual(attachmentSummary([image(cdn("1")), file(cdn("2"), "guide.pdf"), file(cdn("3"), "b.docx"), link]), {
    images: 1,
    files: 2,
    firstFileName: "guide.pdf",
  });
  // A file without a title still counts, with no name.
  assert.deepEqual(attachmentSummary([{ type: "file", asset_url: cdn("u") }]), { images: 0, files: 1, firstFileName: null });
});

test("attachmentSummary: hostile or foreign links count as nothing", () => {
  const hostile = [
    "javascript:alert(1)",
    "data:text/html;base64,PHNjcmlwdD4=",
    "http://x.stream-io-cdn.com/a.pdf",
    "https://evil.test/a.pdf",
    "https://stream-io-cdn.com.evil.com/a.pdf",
    "https://user@evil.com/a.pdf",
  ];
  const attachments = hostile.flatMap((url) => [image(url), file(url, "x.pdf")]);
  assert.deepEqual(attachmentSummary(attachments), { images: 0, files: 0, firstFileName: null });
});
