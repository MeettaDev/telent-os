import "server-only";
import { z } from "zod";
import { jsonSafe } from "@/features/chat-content/lib/contract";
import { chatActionSchema, type ChatAction } from "@/features/inbox/lib/chat-actions";
import { channelIdOf, chat } from "./chat";
import { chatActionMessageId, streamActionGateway, type ActionGateway, type CardMessage, type StoredCard } from "./chat-actions";
import { isNotFound } from "./chat-attachments";
import { storedText } from "./chat-content";
import { Prisma } from "./generated/prisma/client";
import { prop } from "./pg-errors";
import { runDb, type RunSql } from "./sql";

// Share a guide (13.5): the staff member's own message carrying the guide card (title and summary as
// shared; Read › opens the live guide). Fixed id from requestId, so a retry posts nothing twice.

type GetStaff = () => Promise<{ userId: number } | null>;
type Text = { en: string; mm: string };

export type ShareGuideStore = {
  /** null: not a student. */
  student(studentId: number): Promise<"active" | "deactivated" | null>;
  /** null: no such guide. */
  guide(guideId: string): Promise<{ title: Text; summary: Text; archived: boolean } | null>;
};

const shareInput = z.strictObject({
  studentId: z.number().int().positive().max(2147483647),
  guideId: z.uuid(),
  /** The card's message text (Stream's 1000-character chat limit); blank sends the default line. */
  note: z.string().max(1000).refine(jsonSafe),
  requestId: z.uuid(),
});
export type ShareGuideInput = z.input<typeof shareInput>;
export type ShareGuideResult =
  | { ok: true; messageId: string }
  | { ok: false; code: "FORBIDDEN" | "INVALID" | "NOT_FOUND" | "ARCHIVED" | "STUDENT_DEACTIVATED" | "CHAT_FAILED" };

type Deps = {
  getStaff: GetStaff;
  store: ShareGuideStore;
  /** Called on first use, so a missing env fails inside the try. */
  gateway: () => ActionGateway;
  ensureChannel: (studentId: number) => Promise<{ channelId: string } | null>;
  secret: () => string;
  log: (line: string) => void;
};

/** The card keeps Myanmar only when staff wrote one (blank shows English). */
const cardText = ({ en, mm }: Text) => (mm.trim() ? { en, mm } : { en });
const errorTag = (error: unknown) => `error=${String(prop(error, "name") ?? "unknown")} code=${String(prop(error, "code") ?? "none")}`;

export function createShareGuide(deps: Deps) {
  return async function shareGuide(raw: unknown): Promise<ShareGuideResult> {
    const staff = await deps.getStaff();
    if (!staff) return { ok: false, code: "FORBIDDEN" };
    const parsed = shareInput.safeParse(raw);
    if (!parsed.success) return { ok: false, code: "INVALID" };
    const { studentId, guideId, note, requestId } = parsed.data;
    const student = await deps.store.student(studentId);
    if (!student) return { ok: false, code: "NOT_FOUND" };
    // Before any Stream call: no card and no channel for a deactivated student.
    if (student === "deactivated") return { ok: false, code: "STUDENT_DEACTIVATED" };
    const messageId = chatActionMessageId(requestId, deps.secret(), "guide");
    const author = String(staff.userId);
    const ok: ShareGuideResult = { ok: true, messageId };
    /** The card already under this id: ok only when it is this same live share. */
    const same = (existing: StoredCard | null) => {
      const prior = chatActionSchema.safeParse(existing?.action);
      return (
        existing !== null &&
        !existing.deleted &&
        existing.userId === author &&
        existing.cid === `student_chat:${channelIdOf(studentId)}` &&
        prior.success &&
        prior.data.kind === "guide" &&
        prior.data.guideId === guideId
      );
    };
    try {
      const stream = deps.gateway();
      // A retry whose card is already in the thread is ok, even if the guide was archived since.
      if (same(await stream.getCard(messageId))) return ok;
      const guide = await deps.store.guide(guideId);
      if (!guide) return { ok: false, code: "NOT_FOUND" };
      if (guide.archived) return { ok: false, code: "ARCHIVED" };
      const action: ChatAction = { kind: "guide", requestId, guideId, title: cardText(guide.title), summary: cardText(guide.summary) };
      const card: CardMessage = { id: messageId, text: note.trim() ? note : `📘 ${guide.title.en}`, userId: author, action };
      let sent: "sent" | "duplicate";
      try {
        sent = await stream.sendCard(channelIdOf(studentId), card);
      } catch (error) {
        // A student whose channel was never created: ensure it, retry once.
        if (!isNotFound(error)) throw error;
        const channel = await deps.ensureChannel(studentId);
        if (!channel) throw new Error("no student channel");
        sent = await stream.sendCard(channel.channelId, card);
      }
      // A duplicate here is a raced click (same card: ok) or a requestId reused for something else.
      if (sent === "sent" || same(await stream.getCard(messageId))) return ok;
      return { ok: false, code: "INVALID" };
    } catch (error) {
      deps.log(`inbox.share_guide_failed student=${studentId} by=${staff.userId} ${errorTag(error)}`);
      return { ok: false, code: "CHAT_FAILED" };
    }
  };
}

const sql = Prisma.sql;
const guideRow = z.object({ title: storedText, summary: storedText, archived: z.boolean() });

export const sqlShareGuideStore = (run: RunSql): ShareGuideStore => ({
  async student(studentId) {
    const [row] = await run(sql`
      SELECT ("deactivatedAt" IS NULL) AS active FROM users WHERE id = ${studentId}::int AND role = 'student'`);
    return row ? (z.object({ active: z.boolean() }).parse(row).active ? "active" : "deactivated") : null;
  },
  async guide(guideId) {
    const [row] = await run(sql`
      SELECT title, summary, (archived_at IS NOT NULL) AS archived FROM chat_guides WHERE id = ${guideId}::uuid`);
    return row ? guideRow.parse(row) : null;
  },
});

const secret = () => {
  const value = process.env.STREAM_API_SECRET;
  if (!value) throw new Error("STREAM_API_SECRET is required");
  return value;
};
let gateway: ActionGateway | null = null;

/** The app's wiring: Neon, Stream from env. */
export const shareGuideDeps = (getStaff: GetStaff): Deps => ({
  getStaff,
  store: sqlShareGuideStore(runDb),
  gateway: () => (gateway ??= streamActionGateway()),
  ensureChannel: (studentId) => chat.ensureStudentChannel(studentId),
  secret,
  log: (line) => console.error(line),
});
