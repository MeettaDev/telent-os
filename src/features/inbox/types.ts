import { z } from "zod";
import { journeyStages } from "@/features/students/types/list";
import { actorSchema } from "@/features/students/types/student";
import { workflowStatuses } from "@/features/students/types/checklist";
import { textSchema } from "@/features/task-templates/schemas";

// Inbox contracts (feature doc 13.1). Client-safe: the route handlers build these shapes and the
// query hooks parse them.

export const inboxFilters = ["waiting", "all", "mine"] as const;
export type InboxFilter = (typeof inboxFilters)[number];

export const inboxThreadSchema = z.object({
  studentId: z.number().int(),
  /** `student-<studentId>`, of channel type `student_chat`. */
  channelId: z.string(),
  /** From Neon (users.name), never from Stream. */
  name: z.string(),
  /** Google profile photo (https, googleusercontent only) or null: the avatar falls back to initials. */
  image: z.string().nullable(),
  /** The newest non-deleted message; null when the student has none yet. `at` is ISO. */
  lastMessage: z
    .object({
      text: z.string(),
      at: z.iso.datetime(),
      fromStudent: z.boolean(),
      /** Counts for the row preview when the text is empty (13.2). */
      attachments: z.object({ images: z.number().int(), files: z.number().int(), firstFileName: z.string().nullable() }),
    })
    .nullable(),
  /** The student sent the newest non-deleted message. */
  waiting: z.boolean(),
  /** The active journey's owner (15.3); null when unassigned or no journey. */
  ownerId: z.number().int().nullable(),
  /** 13.6: the student's messages the viewer hasn't read (per staff member), counted in the newest 25 only. */
  unread: z.number().int(),
});

export const inboxThreadsPageSchema = z.object({
  threads: z.array(inboxThreadSchema),
  /** Waiting rows for the current search (the Waiting pill). */
  waitingCount: z.number().int(),
  /** Opaque; pass as `cursor` for the next 30. Null on the last page. */
  nextCursor: z.string().nullable(),
});

/** Conversation header and side panel of one thread. */
export const inboxThreadDetailSchema = z.object({
  studentId: z.number().int(),
  channelId: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  ownerId: z.number().int().nullable(),
  /** The active journey's stage; null without an active journey. */
  stage: z.enum(journeyStages).nullable(),
  /** 35.5: a staff stage's own title (the stage is then its host); null for a built-in: show the app's name. */
  stageTitle: textSchema.nullable(),
  /** The first open checklist task and its open step (titles filled; `mm` may be empty: show `en`). */
  step: z
    .object({
      task: textSchema,
      step: textSchema.nullable(),
      /** current / changes_requested: the student's turn; submitted: waiting for staff review. */
      status: z.enum(workflowStatuses),
    })
    .nullable(),
  /** The plan's university, program and start; else the first saved university; else null. */
  university: z
    .object({ name: z.string(), program: z.string().nullable(), intake: z.string().nullable() })
    .nullable(),
  /** The journey's next action (the student page's Next card); null without an active journey. */
  nextAction: z
    .object({
      text: z.string().nullable(),
      turn: actorSchema,
      /** YYYY-MM-DD or null. */
      nextCheck: z.string().nullable(),
      /** A review page waiting for staff: link `/students/<id>/review/<documentId>`. */
      reviewDocumentId: z.string().nullable(),
    })
    .nullable(),
});

export type InboxThread = z.infer<typeof inboxThreadSchema>;
export type InboxThreadsPage = z.infer<typeof inboxThreadsPageSchema>;
export type InboxThreadDetail = z.infer<typeof inboxThreadDetailSchema>;
