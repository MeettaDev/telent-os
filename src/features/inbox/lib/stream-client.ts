import { StreamChat } from "stream-chat";
import { z } from "zod";

// The browser's one Stream connection for the signed-in staff member (13.1). The workspace shell
// connects once; sign-out (or another account) disconnects and drops it. Tokens come from
// GET /api/chat/token (1 hour) through Stream's token provider.

export const chatTokenSchema = z.object({
  apiKey: z.string().min(1),
  userId: z.string().min(1),
  token: z.string().min(1),
  expiresAt: z.iso.datetime(),
});
export type ChatToken = z.infer<typeof chatTokenSchema>;

/** Signed out (401) or not allowed (403, e.g. deactivated): never retried. */
export class ChatAccessError extends Error {
  constructor(readonly status: 401 | 403) {
    super(status === 401 ? "Chat: signed out" : "Chat: access refused");
    this.name = "ChatAccessError";
  }
}

const MAX_BACKOFF_MS = 30_000;

/**
 * One token, retrying with backoff (1 s, 2 s, 4 s … 30 s) only on 503 and network errors. 401/403
 * throw ChatAccessError at once; any other status or a bad body throws. Stops (as 401) when
 * `isCurrent()` turns false: the user signed out or switched while it waited.
 */
export async function loadChatToken({
  fetch: get = () => fetch("/api/chat/token", { cache: "no-store" }),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  isCurrent = () => true,
}: {
  fetch?: () => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
  isCurrent?: () => boolean;
} = {}): Promise<ChatToken> {
  for (let attempt = 0; ; attempt += 1) {
    let response: Response | null = null;
    try {
      response = await get();
    } catch (error) {
      if (!(error instanceof TypeError)) throw error; // fetch rejects with TypeError when offline
    }
    if (response?.status === 401 || response?.status === 403) throw new ChatAccessError(response.status);
    if (response && response.status !== 503) {
      if (!response.ok) throw new Error(`Chat token failed: ${response.status}`);
      return chatTokenSchema.parse(await response.json());
    }
    if (!isCurrent()) throw new ChatAccessError(401);
    await sleep(Math.min(1000 * 2 ** attempt, MAX_BACKOFF_MS));
    if (!isCurrent()) throw new ChatAccessError(401);
  }
}

/** The client-made message id (`<userId>-<uuid>`), created before the first send so Retry never duplicates. */
export const newMessageId = (userId: string) => `${userId}-${crypto.randomUUID()}`;

let client: StreamChat | null = null;
let connecting: Promise<StreamChat> | null = null;
// Bumped on every disconnect: work started for an older session stops.
let generation = 0;
const deniedListeners = new Set<(error: ChatAccessError) => void>();

/**
 * Called when the token route refuses (401 signed out, 403 deactivated), on the first connect or a
 * later refresh. Chat is already disconnected then; nothing retries until connectStaffChat() runs
 * again. Returns an unsubscribe.
 */
export function onAccessDenied(listener: (error: ChatAccessError) => void): () => void {
  deniedListeners.add(listener);
  return () => void deniedListeners.delete(listener);
}

function denied(error: ChatAccessError) {
  void disconnectStaffChat();
  for (const listener of deniedListeners) listener(error);
}

/**
 * Stream's token provider for one connection: the first token, then a fresh one per refresh.
 * A refusal calls `onDenied` once; after that (or once `isCurrent()` is false) it throws without
 * another token call.
 */
export function createTokenProvider({
  initial,
  userId,
  isCurrent,
  load = () => loadChatToken({ isCurrent }),
  onDenied,
}: {
  initial: string;
  userId: string;
  isCurrent: () => boolean;
  load?: () => Promise<ChatToken>;
  onDenied: (error: ChatAccessError) => void;
}): () => Promise<string> {
  let first: string | null = initial;
  return async () => {
    if (first) {
      const token = first;
      first = null;
      return token;
    }
    if (!isCurrent()) throw new ChatAccessError(401);
    let fresh: ChatToken;
    try {
      fresh = await load();
      // Another account signed in on this browser: never hand its token to this client.
      if (fresh.userId !== userId) throw new ChatAccessError(401);
    } catch (error) {
      if (error instanceof ChatAccessError && isCurrent()) onDenied(error);
      throw error;
    }
    return fresh.token;
  };
}

/** The connected client, or null before connect / after sign-out. */
export const getStaffChat = () => client;

/**
 * Connects the signed-in staff member (idempotent; concurrent calls share one connect). Throws
 * ChatAccessError when the token route refuses (listeners of onAccessDenied hear it too). A
 * different user than the connected one (account switch) disconnects the old client first.
 */
export function connectStaffChat(): Promise<StreamChat> {
  connecting ??= (async () => {
    const session = generation;
    const isCurrent = () => session === generation;
    let first: ChatToken;
    try {
      first = await loadChatToken({ isCurrent });
    } catch (error) {
      if (error instanceof ChatAccessError && isCurrent()) denied(error);
      throw error;
    }
    if (client?.userID === first.userId) return client;
    if (client) {
      // Account switch: close the old user's connection without ending this connect.
      const old = client;
      client = null;
      await old.disconnectUser();
    }
    const next = new StreamChat(first.apiKey);
    await next.connectUser(
      { id: first.userId },
      createTokenProvider({ initial: first.token, userId: first.userId, isCurrent, onDenied: denied }),
    );
    if (!isCurrent()) {
      await next.disconnectUser();
      throw new ChatAccessError(401);
    }
    client = next;
    return next;
  })().finally(() => {
    connecting = null;
  });
  return connecting;
}

/** Sign-out or account switch: closes the connection and drops the client and its state. */
export async function disconnectStaffChat() {
  generation += 1;
  connecting = null;
  const old = client;
  client = null;
  await old?.disconnectUser();
}
