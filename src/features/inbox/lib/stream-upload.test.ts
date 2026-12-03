import assert from "node:assert/strict";
import { test } from "node:test";
import { AttachmentRefusedError, freshAttachments, uploadAttachment, type UploadChannel } from "./stream-upload";

type Call = { kind: "image" | "file"; file: unknown; signal?: AbortSignal };

function fakeChannel(url = "https://cdn.test/x?sig=1") {
  const calls: Call[] = [];
  const respond = (kind: Call["kind"]) =>
    (async (request, options) => {
      calls.push({ kind, file: request?.file, signal: options?.signal });
      options?.onUploadProgress?.({ loaded: 50, total: 100 });
      options?.onUploadProgress?.({ loaded: 100, total: 100, progress: 1 });
      return { file: url, duration: "1ms", metadata: undefined as never };
    }) as UploadChannel["uploadImage"];
  const channel: UploadChannel = { uploadImage: respond("image"), uploadFile: respond("file") as UploadChannel["uploadFile"] };
  return { channel, calls };
}

const fileOf = (name: string, type: string, size = 1000) => new File([new Uint8Array(size)], name, { type });

test("an image goes to the image endpoint and becomes an image attachment, with progress and the abort signal", async () => {
  const { channel, calls } = fakeChannel();
  const progress: number[] = [];
  const controller = new AbortController();
  const photo = fileOf("slip.jpg", "image/jpeg");
  const attachment = await uploadAttachment(channel, photo, (p) => progress.push(p), controller.signal);
  assert.deepEqual(attachment, {
    type: "image",
    image_url: "https://cdn.test/x?sig=1",
    fallback: "slip.jpg",
    custom: { mime_type: "image/jpeg", file_size: 1000 },
  });
  assert.deepEqual(progress, [0.5, 1]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, "image");
  assert.equal(calls[0].file, photo);
  assert.equal(calls[0].signal, controller.signal);
});

test("a PDF or Office file goes to the file endpoint and becomes a file attachment", async () => {
  const { channel } = fakeChannel("https://cdn.test/g.pdf");
  const attachment = await uploadAttachment(channel, fileOf("guide.pdf", "application/pdf", 2048), () => {});
  assert.deepEqual(attachment, {
    type: "file",
    asset_url: "https://cdn.test/g.pdf",
    title: "guide.pdf",
    custom: { mime_type: "application/pdf", file_size: 2048 },
  });
});

test("a generic picker type is sent as the canonical MIME type of the extension", async () => {
  const { channel, calls } = fakeChannel();
  const attachment = await uploadAttachment(channel, fileOf("a.docx", "application/octet-stream"), () => {});
  assert.equal(attachment.custom.mime_type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(calls[0].kind, "file");
});

test("a refused file never uploads", async () => {
  const { channel, calls } = fakeChannel();
  await assert.rejects(uploadAttachment(channel, fileOf("a.exe", ""), () => {}), (error: unknown) => {
    assert.ok(error instanceof AttachmentRefusedError);
    assert.equal(error.check.reason, "type");
    return true;
  });
  await assert.rejects(uploadAttachment(channel, fileOf("big.pdf", "application/pdf", 20 * 1024 * 1024 + 1), () => {}), AttachmentRefusedError);
  assert.equal(calls.length, 0);
});

test("Stream answers without a URL: the upload fails", async () => {
  const { channel } = fakeChannel("");
  await assert.rejects(uploadAttachment(channel, fileOf("a.png", "image/png"), () => {}), /no URL/);
});

test("freshAttachments re-reads the message for new signed links", async () => {
  const asked: string[] = [];
  const client = {
    getMessage: (async ({ id }: { id: string }) => {
      asked.push(id);
      return { message: { attachments: [{ type: "image", image_url: "https://cdn.test/new" }] } };
    }) as never,
  };
  assert.deepEqual(await freshAttachments(client, "7-abc"), [{ type: "image", image_url: "https://cdn.test/new" }]);
  assert.deepEqual(asked, ["7-abc"]);
});
