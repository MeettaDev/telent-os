// Mirrored in meetta-v3 src/features/chat/utils/ and telent-os src/features/inbox/lib/: keep both copies identical.
// Early refusal only: Stream's app upload settings (npm run chat:setup in
// meetta-v3) are the server-side rule source and refuse anything else.

export type AttachmentKind = 'image' | 'file';

export type AttachmentCandidate = {
  name: string;
  /** Bytes; unknown sizes pass here and Stream enforces the limit. */
  size?: number | null;
  mimeType?: string | null;
};

export type AttachmentCheck =
  | { ok: true; kind: AttachmentKind; mimeType: string }
  | { ok: false; reason: 'type' }
  | { ok: false; reason: 'empty' }
  | { ok: false; reason: 'too-large'; kind: AttachmentKind; limitMb: number };

export type AttachmentCountCheck =
  | { ok: true }
  | { ok: false; reason: 'too-many'; limit: number };

export const maxAttachmentsPerMessage = 5;
export const maxCaptionLength = 1000;

const mb = 1024 * 1024;

/** Allowed extension → canonical MIME type, per kind; also what chat:setup writes to Stream. */
export const attachmentRules = {
  image: {
    maxMb: 10,
    types: {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
    },
  },
  file: {
    maxMb: 20,
    types: {
      pdf: 'application/pdf',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ppt: 'application/vnd.ms-powerpoint',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    },
  },
} as const satisfies Record<AttachmentKind, { maxMb: number; types: Record<string, string> }>;

// Pickers report these when they don't know the type; the extension decides.
// Some pickers say image/jpg; it is image/jpeg.
const genericMimeTypes = new Set(['', 'application/octet-stream', 'binary/octet-stream']);
const mimeAliases: Record<string, string> = { 'image/jpg': 'image/jpeg' };

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

/** Whether one picked file may be sent, its kind and the MIME type to upload it with. */
export function checkAttachment(candidate: AttachmentCandidate): AttachmentCheck {
  const extension = extensionOf(candidate.name);
  for (const kind of ['image', 'file'] as const) {
    const rule = attachmentRules[kind];
    const types: Record<string, string> = rule.types;
    const mimeType = types[extension];
    if (!mimeType) continue;
    const reported = candidate.mimeType?.toLowerCase() ?? '';
    const given = mimeAliases[reported] ?? reported;
    if (!genericMimeTypes.has(given) && given !== mimeType) return { ok: false, reason: 'type' };
    if (candidate.size === 0) return { ok: false, reason: 'empty' };
    if (candidate.size != null && candidate.size > rule.maxMb * mb)
      return { ok: false, reason: 'too-large', kind, limitMb: rule.maxMb };
    return { ok: true, kind, mimeType };
  }
  return { ok: false, reason: 'type' };
}

/** Whether `adding` more attachments fit next to the `current` ones in one message. */
export function checkAttachmentCount(current: number, adding: number): AttachmentCountCheck {
  return current + adding <= maxAttachmentsPerMessage
    ? { ok: true }
    : { ok: false, reason: 'too-many', limit: maxAttachmentsPerMessage };
}

/** Whether a link is an https link on Stream's CDN; only those are shown or deleted. */
export function isStreamCdnUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    return parsed.protocol === 'https:' && (host === 'stream-io-cdn.com' || host.endsWith('.stream-io-cdn.com'));
  } catch {
    return false;
  }
}

/** A message attachment as both apps read it from Stream (custom holds type and size). */
export type AttachmentLike = {
  type?: string;
  image_url?: string;
  asset_url?: string;
  og_scrape_url?: string;
  fallback?: string;
  title?: string;
  custom?: { mime_type?: string; file_size?: number | string } | null;
};

export type ChatUpload = {
  kind: AttachmentKind;
  url: string;
  name: string;
  mimeType?: string;
  size?: number;
};

/**
 * An uploaded image (type image, CDN image_url) or file (type file, CDN
 * asset_url); null for link previews, foreign links and anything else. Only
 * these are shown, counted and deleted.
 */
export function uploadOf(attachment: AttachmentLike): ChatUpload | null {
  if (attachment.og_scrape_url) return null;
  const image = attachment.type === 'image';
  const file = attachment.type === 'file';
  const url = image ? attachment.image_url : file ? attachment.asset_url : undefined;
  if (!url || !isStreamCdnUrl(url)) return null;
  const mimeType = attachment.custom?.mime_type;
  const size = Number(attachment.custom?.file_size);
  return {
    kind: image ? 'image' : 'file',
    url,
    name: (image ? attachment.fallback : attachment.title) ?? '',
    ...(mimeType ? { mimeType } : {}),
    ...(Number.isFinite(size) && size > 0 ? { size } : {}),
  };
}

/** The uploads among a message's attachments, in order. */
export function uploadsOf(attachments: AttachmentLike[] | null | undefined): ChatUpload[] {
  return (attachments ?? []).flatMap((a) => {
    const upload = uploadOf(a);
    return upload ? [upload] : [];
  });
}
