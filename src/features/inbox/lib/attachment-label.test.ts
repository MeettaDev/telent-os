import assert from "node:assert/strict";
import { test } from "node:test";
import { attachmentLabel } from "./attachment-label";

const t = {
  threadPhoto: "📷 Photo",
  threadPhotos: "📷 {count} photos",
  threadFile: "📄 {name}",
  threadFiles: "📄 {count} files",
  threadMixed: "📎 {count} attachments",
};

test("labels for photos, files, mixed and none", () => {
  assert.equal(attachmentLabel(t, { images: 1, files: 0 }), "📷 Photo");
  assert.equal(attachmentLabel(t, { images: 3, files: 0 }), "📷 3 photos");
  assert.equal(attachmentLabel(t, { images: 0, files: 1, firstFileName: "slip.pdf" }), "📄 slip.pdf");
  assert.equal(attachmentLabel(t, { images: 0, files: 2, firstFileName: "slip.pdf" }), "📄 2 files");
  assert.equal(attachmentLabel(t, { images: 2, files: 1 }), "📎 3 attachments");
  assert.equal(attachmentLabel(t, { images: 0, files: 0 }), "");
});
