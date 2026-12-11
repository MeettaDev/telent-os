import "server-only";
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getMessaging } from "firebase-admin/messaging";
import type { FcmSender } from "./announcement-push";

// 22.1: the Firebase Admin app for announcement pushes, from FIREBASE_SERVICE_ACCOUNT_JSON (server env
// only). Initialised once per server; a missing or unreadable key gives no sender. Errors are never
// logged or rethrown here: a JSON.parse or cert message can quote the key.

const APP_NAME = "meetta-announcements";

function app(key: string): App {
  if (getApps().some((existing) => existing.name === APP_NAME)) return getApp(APP_NAME);
  const parsed: unknown = JSON.parse(key);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("bad key");
  // cert() reads project_id, client_email and private_key (and throws when one is missing).
  return initializeApp({ credential: cert(parsed) }, APP_NAME);
}

/** A sendEach sender for this key, or null when it is missing or unreadable. */
export function fcmSenderFromKey(key: string | undefined): FcmSender | null {
  if (!key?.trim()) return null;
  try {
    const messaging = getMessaging(app(key));
    return (messages) => messaging.sendEach(messages);
  } catch {
    return null;
  }
}

/** The sender for this server's key (read when a send needs it). */
export const fcmSender = () => fcmSenderFromKey(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
