import "server-only";
import { AwsClient, AwsV4Signer } from "aws4fetch";

// Private R2 bucket over its S3 API (07.2): short-lived view links, signed with aws4fetch like
// meetta-v3's server/evidence/r2.ts. Links are signed on demand and never stored. 09.0 adds the
// writer for staff uploads (staff-uploads.ts). Env (server only, .env.local): R2_ACCOUNT_ID,
// R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, an Object Read & Write token scoped to the
// bucket (user's call, 2026-12-02).

/** View links last 5 minutes (07.1 storage rules). */
export const VIEW_LINK_SECONDS = 300;
/** Campus photo links last 24 h (29.1; not personal data, same lifetime as mobile). */
export const PHOTO_LINK_SECONDS = 86400;

export type SignedLink = { url: string; expiresAt: string };

export type R2Reader = {
  /** Presigned GET served inline with the stored type and no file name; VIEW_LINK_SECONDS by default. */
  presignGet(
    key: string,
    contentType: string,
    seconds?: number,
  ): Promise<SignedLink>;
  /** Whether the object exists (HEAD). */
  exists(key: string): Promise<boolean>;
};

type Env = Record<string, string | undefined>;

function required(env: Env, name: string) {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const encodeKey = (key: string) =>
  key.split("/").map(encodeURIComponent).join("/");

function connect(env: Env) {
  const accessKeyId = required(env, "R2_ACCESS_KEY_ID");
  const secretAccessKey = required(env, "R2_SECRET_ACCESS_KEY");
  const bucket = required(env, "R2_BUCKET");
  const base = `https://${required(env, "R2_ACCOUNT_ID")}.r2.cloudflarestorage.com/${bucket}`;
  const objectUrl = (key: string) => `${base}/${encodeKey(key)}`;
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: "s3",
    region: "auto",
  });
  return { accessKeyId, secretAccessKey, bucket, objectUrl, client };
}

const amzDate = (ms: number) =>
  new Date(ms).toISOString().replace(/[:-]|\.\d{3}/g, "");

export function createR2Reader(
  env: Env = process.env,
  now: () => number = Date.now,
): R2Reader {
  const { accessKeyId, secretAccessKey, objectUrl, client } = connect(env);

  return {
    async presignGet(key, contentType, seconds = VIEW_LINK_SECONDS) {
      const url = new URL(objectUrl(key));
      url.searchParams.set("X-Amz-Expires", String(seconds));
      url.searchParams.set("response-content-type", contentType);
      url.searchParams.set("response-content-disposition", "inline");
      const signed = await new AwsV4Signer({
        method: "GET",
        url: url.toString(),
        accessKeyId,
        secretAccessKey,
        service: "s3",
        region: "auto",
        signQuery: true,
        datetime: amzDate(now()),
      }).sign();
      return {
        url: signed.url.toString(),
        expiresAt: new Date(now() + seconds * 1000).toISOString(),
      };
    },
    async exists(key) {
      const response = await client.fetch(objectUrl(key), { method: "HEAD" });
      if (response.status === 404) return false;
      if (!response.ok) throw new Error(`R2 HEAD failed: ${response.status}`);
      return true;
    },
  };
}

/** Upload links last 10 minutes. */
export const UPLOAD_LINK_SECONDS = 600;

export type ObjectHead = { size: number; contentType: string; etag: string };

/** Writes for staff uploads: presigned PUT to staging, then server-side copy to the final key. */
export type R2Writer = {
  presignPut(
    key: string,
    o: { contentType: string; contentLength: number },
  ): Promise<SignedLink>;
  head(key: string): Promise<ObjectHead | null>;
  /** Copies only while the source still has `etag`; false when that fails. */
  copy(from: string, to: string, etag: string): Promise<boolean>;
  remove(key: string): Promise<void>;
};

/** 29.1 campus photos: the server uploads the whole object (content-type signed) and removes it. */
export type R2PhotoWriter = Pick<R2Writer, "remove"> & {
  put(
    key: string,
    bytes: Uint8Array<ArrayBuffer>,
    contentType: string,
  ): Promise<void>;
};

/** put and remove give up after this; the client's retries (up to 10 on 5xx/429) all count toward it. */
export const WRITE_TIMEOUT_MS = 30_000;

export function createR2Writer(
  env: Env = process.env,
  now: () => number = Date.now,
  timeoutMs = WRITE_TIMEOUT_MS,
): R2Writer & R2PhotoWriter {
  const { accessKeyId, secretAccessKey, bucket, objectUrl, client } =
    connect(env);
  return {
    async presignPut(key, { contentType, contentLength }) {
      const url = new URL(objectUrl(key));
      url.searchParams.set("X-Amz-Expires", String(UPLOAD_LINK_SECONDS));
      const signed = await new AwsV4Signer({
        method: "PUT",
        url: url.toString(),
        headers: {
          "content-type": contentType,
          "content-length": String(contentLength),
        },
        accessKeyId,
        secretAccessKey,
        service: "s3",
        region: "auto",
        signQuery: true,
        allHeaders: true,
        datetime: amzDate(now()),
      }).sign();
      return {
        url: signed.url.toString(),
        expiresAt: new Date(now() + UPLOAD_LINK_SECONDS * 1000).toISOString(),
      };
    },
    async head(key) {
      const response = await client.fetch(objectUrl(key), { method: "HEAD" });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`R2 HEAD failed: ${response.status}`);
      return {
        size: Number(response.headers.get("content-length") ?? -1),
        contentType: response.headers.get("content-type") ?? "",
        etag: response.headers.get("etag") ?? "",
      };
    },
    async copy(from, to, etag) {
      const response = await client.fetch(objectUrl(to), {
        method: "PUT",
        headers: {
          "x-amz-copy-source": `/${bucket}/${encodeKey(from)}`,
          "x-amz-copy-source-if-match": etag,
        },
      });
      return response.ok;
    },
    async remove(key) {
      const response = await client.fetch(objectUrl(key), {
        method: "DELETE",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok && response.status !== 404)
        throw new Error(`R2 DELETE failed: ${response.status}`);
    },
    async put(key, bytes, contentType) {
      const response = await client.fetch(objectUrl(key), {
        method: "PUT",
        headers: { "content-type": contentType },
        body: bytes,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`R2 PUT failed: ${response.status}`);
    },
  };
}

let writer: (R2Writer & R2PhotoWriter) | undefined;
/** The process's writer from env; throws while R2_* is missing. */
export const defaultR2Writer = () => (writer ??= createR2Writer());

let reader: R2Reader | undefined;
/** The process's reader from env; throws while R2_* is missing (callers turn that into "unavailable"). */
export const defaultR2 = () => (reader ??= createR2Reader());

/**
 * A view link for one stored file, or nulls ("File unavailable") when the object is missing, R2
 * isn't configured, or storage fails. Logs the file id only: keys hold the student's name.
 */
export async function viewLink(
  fileId: string,
  storageKey: string,
  mimeType: string,
  r2: () => R2Reader,
  logError: (line: string, error: unknown) => void,
): Promise<{ url: string | null; expiresAt: string | null }> {
  try {
    const client = r2();
    if (!(await client.exists(storageKey))) {
      logError(`evidence.file_missing file=${fileId}`, null);
      return { url: null, expiresAt: null };
    }
    return await client.presignGet(storageKey, mimeType);
  } catch (error) {
    logError(`evidence.file_link_failed file=${fileId}`, error);
    return { url: null, expiresAt: null };
  }
}
