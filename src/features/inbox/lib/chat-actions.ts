// Mirrored in meetta-v3 src/features/chat/ and telent-os src/features/inbox/lib/: keep both copies identical.
// Action cards (13.4 file requests, 13.5 guides): a staff member's own message carrying one typed payload under
// `custom.meetta_action` (posted by the admin server). `text` is the staff message as typed.
// The same payload from any non-staff author renders as plain text.
import { z } from 'zod';

export const chatActionField = 'meetta_action';
/** Stream user role of every staff member (students and the system user `meetta` are `user`). */
export const chatActionAuthorRole = 'staff';
const systemUserId = 'meetta';

const uuid = z.uuid();
const iso = z.iso.datetime({ offset: true });
/** Bilingual text as stored by staff; empty or missing `mm` shows the English. */
const bilingual = (max: number) => z.object({ en: z.string().min(1).max(max), mm: z.string().max(max).optional() });

export const chatActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('file_request'),
    requestId: uuid,
    taskId: uuid,
    taskStepId: uuid,
    /** task_papers.id (legalized and bank papers open /documents/paper by it); null for an upload step with no paper rows. */
    paperId: uuid.nullable(),
    /** The paper code, or the step_key when paperId is null. */
    paperCode: z.string().regex(/^[A-Za-z0-9_:-]{1,80}$/),
    /** Paper title as stored by staff/templates; empty or missing `mm` shows the English. */
    title: z.object({ en: z.string().min(1).max(200), mm: z.string().max(200).optional() }),
    /** 23:59:59 Asia/Yangon of the due day. */
    dueAt: iso,
    /** The step's due_at before this request; Undo puts it back. */
    previousDueAt: iso.nullable().optional(),
  }),
  z.object({
    kind: z.literal('guide'),
    requestId: uuid,
    /** chat_guides.id; Read › opens the live guide (GET /api/guides/:id). */
    guideId: uuid,
    /** Title and summary as they were when shared (chat_guides limits). */
    title: bilingual(120),
    summary: bilingual(240),
  }),
]);

export type ChatAction = z.infer<typeof chatActionSchema>;
export type FileRequestAction = Extract<ChatAction, { kind: 'file_request' }>;
export type GuideAction = Extract<ChatAction, { kind: 'guide' }>;

/** A Stream message as stream-chat v10 or the node-sdk returns it: custom fields sit under `custom`. */
export type ChatActionMessageLike = {
  user?: { id?: string; role?: string } | null;
  custom?: { [chatActionField]?: unknown } | null;
};

/** The parsed action only when a staff member authored it and the payload is valid; anything else renders as plain text. */
export function chatActionOf(message: ChatActionMessageLike): ChatAction | null {
  if (message.user?.role !== chatActionAuthorRole || message.user.id === systemUserId) return null;
  const parsed = chatActionSchema.safeParse(message.custom?.[chatActionField]);
  return parsed.success ? parsed.data : null;
}
