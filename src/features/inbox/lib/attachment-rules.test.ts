// Mirrored in meetta-v3 src/features/chat/utils/ and telent-os src/features/inbox/lib/: keep both copies identical.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkAttachment,
  checkAttachmentCount,
  isStreamCdnUrl,
  uploadOf,
  uploadsOf,
  maxAttachmentsPerMessage,
  maxCaptionLength,
} from './attachment-rules';

const mb = 1024 * 1024;

test('images: JPG, PNG, WebP up to 10 MB, with their canonical MIME type', () => {
  assert.deepEqual(checkAttachment({ name: 'slip.JPG', size: 2 * mb }), {
    ok: true,
    kind: 'image',
    mimeType: 'image/jpeg',
  });
  assert.deepEqual(checkAttachment({ name: 'a.jpeg', size: 1 }), {
    ok: true,
    kind: 'image',
    mimeType: 'image/jpeg',
  });
  assert.equal(checkAttachment({ name: 'a.png', size: 10 * mb }).ok, true);
  assert.deepEqual(checkAttachment({ name: 'a.webp', size: 1 }), {
    ok: true,
    kind: 'image',
    mimeType: 'image/webp',
  });
});

test('an image over 10 MB is refused with the 10 MB limit', () => {
  assert.deepEqual(checkAttachment({ name: 'a.png', size: 10 * mb + 1 }), {
    ok: false,
    reason: 'too-large',
    kind: 'image',
    limitMb: 10,
  });
});

test('files: PDF, Word, Excel, PowerPoint up to 20 MB', () => {
  const expected: Record<string, string> = {
    'guide.pdf': 'application/pdf',
    'a.doc': 'application/msword',
    'a.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'a.xls': 'application/vnd.ms-excel',
    'a.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'a.ppt': 'application/vnd.ms-powerpoint',
    'a.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  for (const [name, mimeType] of Object.entries(expected))
    assert.deepEqual(checkAttachment({ name, size: 20 * mb }), {
      ok: true,
      kind: 'file',
      mimeType,
    });
});

test('a 21 MB PDF is refused with the 20 MB limit', () => {
  assert.deepEqual(checkAttachment({ name: 'big.pdf', size: 21 * mb }), {
    ok: false,
    reason: 'too-large',
    kind: 'file',
    limitMb: 20,
  });
});

test('other types are refused: exe, zip, HEIC, video, no extension', () => {
  for (const name of ['setup.exe', 'papers.zip', 'IMG_1.HEIC', 'clip.mp4', 'README', 'pdf'])
    assert.deepEqual(checkAttachment({ name, size: 1 }), { ok: false, reason: 'type' });
});

test('a type that disagrees with the extension is refused', () => {
  assert.deepEqual(
    checkAttachment({ name: 'a.pdf', size: 1, mimeType: 'application/zip' }),
    { ok: false, reason: 'type' },
  );
  // A generic or missing type falls back to the extension.
  assert.equal(
    checkAttachment({ name: 'a.docx', size: 1, mimeType: 'application/octet-stream' }).ok,
    true,
  );
  assert.equal(checkAttachment({ name: 'a.jpg', size: 1, mimeType: 'image/jpeg' }).ok, true);
  assert.equal(checkAttachment({ name: 'a.jpg', size: 1, mimeType: 'image/jpg' }).ok, true);
});

test('an empty file is refused', () => {
  assert.deepEqual(checkAttachment({ name: 'a.pdf', size: 0 }), { ok: false, reason: 'empty' });
});

test('up to 5 attachments per message', () => {
  assert.equal(maxAttachmentsPerMessage, 5);
  assert.equal(maxCaptionLength, 1000);
  assert.deepEqual(checkAttachmentCount(0, 5), { ok: true });
  assert.deepEqual(checkAttachmentCount(3, 2), { ok: true });
  assert.deepEqual(checkAttachmentCount(5, 1), { ok: false, reason: 'too-many', limit: 5 });
  assert.deepEqual(checkAttachmentCount(0, 6), { ok: false, reason: 'too-many', limit: 5 });
});

test("only https links on Stream's CDN are shown and deleted", () => {
  assert.equal(
    isStreamCdnUrl('https://asia-southeast1.gcp.stream-io-cdn.com/1736434/images/ab.a.png?Expires=1'),
    true,
  );
  for (const url of [
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'http://x.stream-io-cdn.com/a.png',
    'https://stream-io-cdn.com.evil.com/a.png',
    'https://evil.com/?x=.stream-io-cdn.com',
    'https://user@evil.com',
    'https://evil.com/.stream-io-cdn.com/a.png',
    'not a url',
    '',
  ])
    assert.equal(isStreamCdnUrl(url), false, url);
});

test('uploadOf: images and files on the CDN, with name, type and size from custom', () => {
  const cdn = 'https://asia-southeast1.gcp.stream-io-cdn.com/1/';
  assert.deepEqual(
    uploadOf({
      type: 'image',
      image_url: `${cdn}images/a.png`,
      fallback: 'a.png',
      custom: { mime_type: 'image/png', file_size: 12 },
    }),
    { kind: 'image', url: `${cdn}images/a.png`, name: 'a.png', mimeType: 'image/png', size: 12 },
  );
  assert.deepEqual(
    uploadOf({ type: 'file', asset_url: `${cdn}attachments/b.pdf`, title: 'b.pdf' }),
    { kind: 'file', url: `${cdn}attachments/b.pdf`, name: 'b.pdf' },
  );
  // Link previews, wrong fields, foreign links and other types don't count.
  const hostile = [
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'http://x.stream-io-cdn.com/a.png',
    'https://stream-io-cdn.com.evil.com/a.png',
    'https://evil.com/?x=.stream-io-cdn.com',
    'https://user@evil.com',
  ];
  for (const url of hostile) {
    assert.equal(uploadOf({ type: 'image', image_url: url }), null, url);
    assert.equal(uploadOf({ type: 'file', asset_url: url }), null, url);
  }
  assert.equal(
    uploadOf({ type: 'image', image_url: `${cdn}images/a.png`, og_scrape_url: 'https://x.com' }),
    null,
  );
  assert.equal(uploadOf({ type: 'image', asset_url: `${cdn}images/a.png` }), null);
  assert.equal(uploadOf({ type: 'file', image_url: `${cdn}attachments/b.pdf` }), null);
  assert.equal(uploadOf({ type: 'video', asset_url: `${cdn}attachments/c.mp4` }), null);
  assert.equal(uploadOf({ image_url: `${cdn}images/a.png` }), null);
});

test('uploadsOf keeps only the uploads, in order', () => {
  const cdn = 'https://asia-southeast1.gcp.stream-io-cdn.com/1/';
  assert.deepEqual(
    uploadsOf([
      { type: 'image', image_url: 'https://evil.com/a.png' },
      { type: 'file', asset_url: `${cdn}attachments/b.pdf`, title: 'b.pdf' },
    ]).map((u) => u.url),
    [`${cdn}attachments/b.pdf`],
  );
  assert.deepEqual(uploadsOf(undefined), []);
});
