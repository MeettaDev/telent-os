import "server-only";
import { AwsClient, AwsV4Signer } from "aws4fetch";

// Private R2 bucket over its S3 API, read only (07.2): short-lived view links, signed with
// aws4fetch like meetta-v3's server/evidence/r2.ts. Links are signed on demand and never stored.
// Env (server only, .env.local): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
// an "Object Read only" token scoped to the bucket.

/** View links last 5 minutes (07.1 storage rules). */
export const VIEW_LINK_SECONDS = 300;

export type SignedLink = { url: string; expiresAt: string };

export type R2Reader = {
  /** Presigned GET served inline with the stored type and no file name. */
  presignGet(key: string, contentType: string): Promise<SignedLink>;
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

export function createR2Reader(
  env: Env = process.env,
  now: () => number = Date.now,
): R2Reader {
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

  return {
    async presignGet(key, contentType) {
      const url = new URL(objectUrl(key));
      url.searchParams.set("X-Amz-Expires", String(VIEW_LINK_SECONDS));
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
        datetime: new Date(now()).toISOString().replace(/[:-]|\.\d{3}/g, ""),
      }).sign();
      return {
        url: signed.url.toString(),
        expiresAt: new Date(now() + VIEW_LINK_SECONDS * 1000).toISOString(),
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
