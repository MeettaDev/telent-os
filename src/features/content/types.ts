import type { DeadlineStatus } from "./deadline-status";
import type {
  ContentCategory,
  ContentChecklist,
  ContentCta,
  ContentEventAction,
  ContentFieldKey,
  ContentGoal,
  ContentKind,
  ContentLanguage,
  ContentStatus,
} from "./schemas";

// 30.1 content: what the routes return and what the actions answer (docs/features/30-content.md, Server).

/** List "Trust" column: the first that applies, else null. */
export type ContentTrust =
  | { kind: "source_missing" }
  | { kind: "consent" }
  | { kind: "deadline"; date: string }
  | { kind: "closed" }
  | null;

/** One row of GET /api/content. */
export type ContentListItem = {
  id: string;
  kind: ContentKind;
  status: ContentStatus;
  language: ContentLanguage;
  category: ContentCategory;
  title: string;
  updatedAt: string;
  updatedByName: string;
  /** featured_until is today (Yangon) or later. */
  featured: boolean;
  /** Linked route names (name_en, else the route code), by name. */
  routes: string[];
  goals: ContentGoal[];
  universityName: string | null;
  trust: ContentTrust;
  version: number;
};

/** GET /api/content?page&q&kind&status. Counts follow the search only; total follows the search, kind and status. */
export type ContentList = {
  total: number;
  page: number;
  pageSize: number;
  counts: { all: number; video: number; short: number; post: number; inReview: number };
  items: ContentListItem[];
};

export type ContentItem = {
  id: string;
  version: number;
  kind: ContentKind;
  status: ContentStatus;
  language: ContentLanguage;
  category: ContentCategory;
  title: string;
  summary: string | null;
  coverKey: string | null;
  /** Public URL of the cover; null without a cover or while R2_CONTENT_PUBLIC_URL is unset. */
  coverUrl: string | null;
  videoUrl: string | null;
  videoMinutes: number | null;
  /** Tiptap JSON (posts). */
  body: unknown;
  universityId: string | null;
  routeIds: string[];
  showForGoals: ContentGoal[];
  cta: ContentCta | null;
  featuredUntil: string | null;
  sourceUrl: string | null;
  applicationsOpenOn: string | null;
  deadlineOn: string | null;
  /** Deadline status today (Yangon), same rule as the website. */
  deadlineStatus: DeadlineStatus | null;
  studentShown: string | null;
  consentSignedOn: string | null;
  /** 31.1: shown in the website's Paths cards while published; the lines are kept when unticked. */
  showInPaths: boolean;
  /** "Was considering", 1–80 characters, one line. */
  pathBefore: string | null;
  /** "Found with Meetta", 1–80 characters, one line. */
  pathAfter: string | null;
  createdAt: string;
  createdByName: string;
  updatedAt: string;
  updatedByName: string;
  /** Latest move to published; drafts show "On publish" whatever this holds (a restored item keeps it). */
  publishedAt: string | null;
  publishedByName: string | null;
  /** Ever published: can't switch to or from a post, can't be deleted. */
  everPublished: boolean;
  /** A draft never published: Delete draft shows. */
  canDelete: boolean;
};

export type { ContentEventAction };

export type ContentEvent = {
  id: string;
  action: ContentEventAction;
  actorName: string;
  version: number;
  comment: string | null;
  checklist: ContentChecklist | null;
  createdAt: string;
};

/** A staff member as the review page and the draft note show them. */
type ContentActor = { id: number; name: string };

/** GET /api/content/[id]: history newest first. */
export type ContentDetail = {
  item: ContentItem;
  history: ContentEvent[];
  /** 30.2: while in review, the latest sent_to_review event; else null. */
  review: { sentBy: ContentActor; sentAt: string } | null;
  /** 30.2: the latest changes_requested event while its version is the item's version (gone after the next save). */
  changesNote: { comment: string; by: ContentActor; at: string } | null;
};

/** GET /api/content/options?item=<id>: active routes plus the item's linked ones (inactive marked). */
export type ContentOptions = {
  routes: { id: string; name: string; active: boolean }[];
  universities: { id: string; name: string }[];
};

type ContentErrorCode = "UNAUTHORIZED" | "INVALID" | "NOT_READY" | "STALE" | "NOT_FOUND" | "FAILED";

/** Field (or "checklist", or requestChanges' "comment") → content.errors key. INVALID: a field rule; NOT_READY: a publish rule. */
export type ContentFieldErrors = Partial<Record<ContentFieldKey | "checklist" | "comment", string>>;

export type ContentFailure = { ok: false; error: ContentErrorCode; fields?: ContentFieldErrors };
export type ContentWriteResult = { ok: true; id: string; version: number } | ContentFailure;
/** created: false when the createKey already made an item (a retry): the form then saves its current values. */
export type ContentCreateResult = { ok: true; id: string; version: number; created: boolean } | ContentFailure;
export type ContentDeleteResult = { ok: true } | ContentFailure;
export type ContentUploadResult = { ok: true; key: string; url: string } | ContentFailure;
