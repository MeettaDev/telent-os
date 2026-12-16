"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import {
  LoadingStatus,
  SkeletonBlock,
} from "@/common/components/RegionSkeleton";
import { WorkspacePageHeader } from "@/common/components/WorkspacePageHeader";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useLocale } from "@/providers/locale-provider";
import { yangonToday } from "@/shared/checklist/status";
import { formatTimestamp } from "@/features/universities/format";
import {
  archiveContent,
  createContent,
  deleteContentDraft,
  publishContent,
  requestChanges,
  restoreContent,
  saveContent,
  sendToReview,
} from "../actions";
import { deadlineStatus } from "../deadline-status";
import { publishProblems } from "../publish-rules";
import {
  contentKeys,
  ContentNotFoundError,
  invalidateContent,
  useContentItem,
  useContentOptions,
} from "../queries";
import {
  CONTENT_KINDS,
  contentFieldsSchema,
  type ContentChecklist,
  type ContentFieldKey,
  type ContentFields,
  type ContentFieldsInput,
  type ContentKind,
} from "../schemas";
import type {
  ContentDeleteResult,
  ContentDetail,
  ContentFailure,
  ContentItem,
  ContentWriteResult,
} from "../types";
import { BasicsSection } from "./editor/BasicsSection";
import { BodySection } from "./editor/BodySection";
import { ConsentSection } from "./editor/ConsentSection";
import { TopicSection } from "./editor/TopicSection";
import { TrustSection } from "./editor/TrustSection";
import { WhereSection } from "./editor/WhereSection";
import {
  ContentActionBar,
} from "./ContentFormSection";
import { ContentHistory } from "./ContentHistory";
import { ContentKindChips } from "./ContentKindChips";
import { ContentStatusBadge } from "./ContentStatusBadge";
import { ContentChangesNote } from "./ContentChangesNote";
import { ContentReviewHeader } from "./ContentReviewHeader";
import { ContentReviewPanel, REVIEW_CHECKLIST_ID } from "./ContentReviewPanel";
import {
  checklistReady,
  FULL_CHECKLIST,
  NO_TICKS,
  type ManualTicks,
} from "./PublishChecklist";
import { PublishDialog } from "./PublishDialog";

type Pending =
  | "save"
  | "publish"
  | "review"
  | "changes"
  | "archive"
  | "restore"
  | "delete"
  | null;
type Banner = "stale" | "failed" | "status" | "kindLocked" | null;

/** /content/new (no id) and /content/[id]. */
export function ContentEditor({ id }: { id?: string }) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const queryClient = useQueryClient();
  const { data, error, refetch } = useContentItem(id);
  const [reloadKey, setReloadKey] = useState(0);
  const [gone, setGone] = useState(false);
  const back = { href: "/content", label: dictionary.sidebar.content };

  // The item is only fetched for an existing one; "new" has no query.
  if (!id)
    return (
      <EditorForm
        key="new"
        detail={null}
        onReload={async () => {}}
        onGone={() => {}}
      />
    );

  if (gone || error instanceof ContentNotFoundError)
    return (
      <main id="main-content">
        <WorkspacePageHeader title={t.editor.editTitle} back={back} />
        <div className="px-4 pb-10 md:px-6 xl:px-8">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-3 px-4 py-6 md:px-5">
              <p role="alert" className="text-sm">
                {t.editor.gone}
              </p>
              <Link
                href="/content"
                className={buttonVariants({ size: "sm", variant: "outline" })}
              >
                {t.editor.backToContent}
              </Link>
            </CardContent>
          </Card>
        </div>
      </main>
    );

  if (!data)
    return (
      <main id="main-content">
        <WorkspacePageHeader
          title={<SkeletonBlock className="h-8 w-56 max-w-full" />}
          back={back}
        />
        <div aria-busy={!error} className="px-4 pb-10 md:px-6 xl:px-8">
          {error ? (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-3 px-4 py-6 md:px-5">
                <p role="alert" className="text-sm">
                  {t.editor.loadError}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void refetch()}
                >
                  {t.list.retry}
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              <LoadingStatus />
              <Card>
                <CardContent className="space-y-3 pt-6">
                  <SkeletonBlock className="h-4 w-1/2" />
                  <SkeletonBlock className="h-4 w-2/3" />
                  <SkeletonBlock className="h-4 w-1/3" />
                  <SkeletonBlock className="h-4 w-3/4" />
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </main>
    );

  return (
    <EditorForm
      key={`${id}:${reloadKey}`}
      detail={data}
      onGone={() => setGone(true)}
      onReload={async () => {
        // Replace the form with the latest saved item (also after Archive and Restore).
        await queryClient.refetchQueries({ queryKey: contentKeys.detail(id) });
        setReloadKey((k) => k + 1);
      }}
    />
  );
}

function EditorForm({
  detail,
  onReload,
  onGone,
}: {
  detail: ContentDetail | null;
  onReload: () => Promise<void>;
  onGone: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.content;
  const f = t.fields;
  const router = useRouter();
  const queryClient = useQueryClient();
  const prefix = useId();
  const today = yangonToday();
  const item: ContentItem | null = detail?.item ?? null;
  const id = item?.id;
  const options = useContentOptions(id ?? "new").data;

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    getValues,
    reset,
    formState: { errors, isDirty },
  } = useForm<ContentFieldsInput, unknown, ContentFields>({
    resolver: zodResolver(contentFieldsSchema),
    defaultValues: {
      kind: item?.kind ?? "video",
      language: item?.language ?? "my",
      category: item?.category,
      title: item?.title ?? "",
      summary: item?.summary ?? "",
      coverKey: item?.coverKey ?? null,
      videoUrl: item?.videoUrl ?? "",
      videoMinutes: item?.videoMinutes ?? null,
      body: item?.body ?? null,
      universityId: item?.universityId ?? "",
      routeIds: item?.routeIds ?? [],
      showForGoals: item?.showForGoals ?? [],
      cta: item?.cta ?? null,
      featuredUntil: item?.featuredUntil ?? "",
      sourceUrl: item?.sourceUrl ?? "",
      applicationsOpenOn: item?.applicationsOpenOn ?? "",
      deadlineOn: item?.deadlineOn ?? "",
      studentShown: item?.studentShown ?? "",
      consentSignedOn: item?.consentSignedOn ?? "",
    },
  });

  // The version this form was opened on (a save moves it); a stale one stays refused until Reload.
  const [version, setVersion] = useState(item?.version ?? 0);
  const createKey = useRef(crypto.randomUUID());
  const guard = useRef(false); // sync guard against a double click
  const leaving = useRef(false);
  const [pending, setPending] = useState<Pending>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [uploads, setUploads] = useState({ cover: false, body: false });
  const setCoverBusy = useCallback(
    (busy: boolean) => setUploads((u) => ({ ...u, cover: busy })),
    [],
  );
  const setBodyBusy = useCallback(
    (busy: boolean) => setUploads((u) => ({ ...u, body: busy })),
    [],
  );
  const uploading = uploads.cover || uploads.body;
  const [coverUrl, setCoverUrl] = useState(item?.coverUrl ?? null);
  const [bodyKey, setBodyKey] = useState(0);
  const [switchTo, setSwitchTo] = useState<ContentKind | null>(null);
  const [publishFields, setPublishFields] = useState<ContentFields | null>(null);
  const [publishSent, setPublishSent] = useState<ContentFieldsInput | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  const [ticks, setTicks] = useState<ManualTicks>(NO_TICKS);
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState<string | undefined>();

  const status = item?.status ?? "draft";
  const isNew = !item;
  const inReview = status === "in_review";
  const readOnly = status === "archived" || inReview;
  const everPublished = item?.everPublished ?? false;

  const kind = useWatch({ control, name: "kind" });
  const category = useWatch({ control, name: "category" });
  const coverKey = useWatch({ control, name: "coverKey" });
  const opensOn = useWatch({ control, name: "applicationsOpenOn" });
  const deadline = useWatch({ control, name: "deadlineOn" });
  const student = useWatch({ control, name: "studentShown" });
  const consentOn = useWatch({ control, name: "consentSignedOn" });
  const post = kind === "post";
  const needsSource =
    category === "scholarships" ||
    category === "study_guide" ||
    !!opensOn ||
    !!deadline;
  const consentOk = !student?.trim() || !!consentOn;
  const dates = {
    applicationsOpenOn: opensOn || null,
    deadlineOn: deadline || null,
  };
  const siteStatus = deadlineStatus(dates, today);

  // Leaving with unsaved changes (or a running upload) asks first.
  const guardOn =
    ((isDirty || uploading) && !readOnly) ||
    (inReview && comment.trim() !== "");
  useEffect(() => {
    if (!guardOn) return;
    const before = (event: BeforeUnloadEvent) => {
      if (!leaving.current) event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      if (leaving.current || event.defaultPrevented || event.button !== 0)
        return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank") return;
      if (link.origin !== window.location.origin) return;
      if (
        link.pathname === window.location.pathname &&
        link.search === window.location.search
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setLeaveHref(link.pathname + link.search + link.hash);
    };
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", before);
      document.removeEventListener("click", click, true);
    };
  }, [guardOn]);

  const message = (key: ContentFieldKey) => {
    const m = errors[key]?.message;
    return m
      ? ((t.errors as Record<string, string>)[m] ?? t.errors.invalid)
      : undefined;
  };
  const aria = (key: ContentFieldKey) => ({
    id: prefix + key,
    "aria-invalid": !!message(key),
    "aria-describedby": message(key) ? `${prefix + key}-error` : undefined,
  });

  /** Server (or publish-rule) field messages become inline errors; the first one gets focus. */
  function showFieldErrors(fields: Record<string, string | undefined>) {
    const keys = Object.keys(fields).filter(
      (k) => k !== "checklist" && fields[k],
    ) as ContentFieldKey[];
    keys.forEach((key) =>
      setError(key, { type: "server", message: fields[key] }),
    );
    // Kind has no field of its own: its message goes to the banner.
    const visible = keys.filter((k) => k !== "kind");
    if (visible.length === 0)
      setBanner(fields.kind === "kindLocked" ? "kindLocked" : "status");
    if (visible[0]) {
      try {
        setFocus(visible[0]);
      } catch {
        // custom controls (cover, body, cta) take no programmatic focus
      }
      // setFocus does nothing without a registered ref: focus the control by id.
      document.getElementById(prefix + visible[0])?.focus();
    }
  }

  function failed(result: ContentFailure) {
    if (result.error === "UNAUTHORIZED") {
      queryClient.clear();
      window.location.replace(
        `/login?next=${encodeURIComponent(window.location.pathname)}`,
      );
    } else if (result.fields?.comment) {
      const key = result.fields.comment === "tooLong" ? "commentTooLong" : "commentRequired";
      setCommentError(t.review[key]);
    } else if (result.error === "STALE") setBanner("stale");
    else if (result.error === "NOT_FOUND") onGone();
    else if (
      (result.error === "INVALID" || result.error === "NOT_READY") &&
      result.fields
    )
      showFieldErrors(result.fields);
    else if (result.error === "INVALID" || result.error === "NOT_READY")
      setBanner("status");
    else setBanner("failed");
  }

  async function act<R extends ContentWriteResult | ContentDeleteResult>(
    kindOfAction: Exclude<Pending, null>,
    call: () => Promise<R>,
    onOk: (result: Extract<R, { ok: true }>) => Promise<void> | void,
  ) {
    if (guard.current) return;
    guard.current = true;
    setPending(kindOfAction);
    setBanner(null);
    try {
      const result = await call().catch(
        (): ContentFailure => ({ ok: false, error: "FAILED" }),
      );
      if (result.ok) await onOk(result as Extract<R, { ok: true }>);
      else {
        failed(result);
        setPublishFields(null);
      }
    } finally {
      guard.current = false;
      setPending(null);
    }
  }

  // After a successful write the form is what was saved: not dirty, on the new version.
  // `sent` is what the call carried: edits typed while it ran stay, and keep the form unsaved.
  const saved = (next: number, sent: ContentFieldsInput) => {
    setVersion(next);
    reset(sent, { keepValues: true });
  };

  function onSave(values: ContentFields) {
    const sent = getValues();
    // A published item may not drop a publish rule.
    if (status === "published") {
      const problems = publishProblems(values);
      if (Object.keys(problems).length) return showFieldErrors(problems);
    }
    if (!id) {
      return act(
        "save",
        async () => {
          const created = await createContent({
            createKey: createKey.current,
            fields: values,
          });
          // A retry of a create that already went through: always save what the form holds now.
          if (created.ok && !created.created)
            return saveContent({
              id: created.id,
              version: created.version,
              fields: values,
            });
          return created;
        },
        async (result) => {
          leaving.current = true;
          void invalidateContent(queryClient);
          toast.success(t.messages.created);
          router.replace(`/content/${encodeURIComponent(result.id)}`);
        },
      );
    }
    return act(
      "save",
      () => saveContent({ id, version, fields: values }),
      async (result) => {
        saved(result.version, sent);
        await invalidateContent(queryClient, id);
        toast.success(
          status === "published" ? t.messages.savedChanges : t.messages.saved,
        );
      },
    );
  }
  const saveDraftOrChanges = () => handleSubmit(onSave)();

  function onPublish(values: ContentFields) {
    const problems = publishProblems(values);
    if (Object.keys(problems).length) return showFieldErrors(problems);
    setPublishSent(getValues());
    setPublishFields(values);
  }
  const startPublish = () => handleSubmit(onPublish)();

  function confirmPublish(checklist: ContentChecklist) {
    if (!id || !publishFields) return;
    const fields = publishFields;
    void act(
      "publish",
      () => publishContent({ id, version, checklist, fields }),
      async (result) => {
        saved(result.version, publishSent ?? fields);
        setPublishFields(null);
        await invalidateContent(queryClient, id);
        toast.success(t.messages.published);
      },
    );
  }

  /** Same publish rules as Publish, no checklist; the form is saved with the move. */
  function onSendToReview(values: ContentFields) {
    const problems = publishProblems(values);
    if (Object.keys(problems).length) return showFieldErrors(problems);
    if (!id) return;
    const sent = getValues();
    return act(
      "review",
      () => sendToReview({ id, version, fields: values }),
      async (result) => {
        saved(result.version, sent);
        await invalidateContent(queryClient, id);
        toast.success(t.review.sent);
        await onReload();
      },
    );
  }
  const startSendToReview = () => handleSubmit(onSendToReview)();

  function onRequestChanges() {
    if (!id) return;
    const text = comment.trim();
    if (!text) return setCommentError(t.review.commentRequired);
    if (text.length > 1000) return setCommentError(t.review.commentTooLong);
    setCommentError(undefined);
    void act(
      "changes",
      () => requestChanges({ id, version, comment: text }),
      async () => {
        await invalidateContent(queryClient, id);
        toast.success(t.review.changesRequested);
        await onReload();
      },
    );
  }

  function onPublishFromReview() {
    if (!id || !checklistReady(consentOk, ticks)) return;
    void act(
      "publish",
      () => publishContent({ id, version, checklist: FULL_CHECKLIST }),
      async () => {
        await invalidateContent(queryClient, id);
        toast.success(t.messages.published);
        await onReload();
      },
    );
  }

  const run = (
    which: "archive" | "restore",
    call: (input: { id: string; version: number }) => Promise<ContentWriteResult>,
    done: string,
  ) => {
    if (!id) return;
    void act(
      which,
      () => call({ id, version }),
      async () => {
        reset(getValues());
        await invalidateContent(queryClient, id);
        toast.success(done);
        await onReload();
      },
    ).finally(() => setArchiveOpen(false));
  };

  function removeDraft() {
    if (!id) return;
    void act(
      "delete",
      () => deleteContentDraft({ id, version }),
      () => {
        leaving.current = true;
        queryClient.removeQueries({ queryKey: contentKeys.detail(id) });
        void invalidateContent(queryClient);
        toast.success(t.messages.deleted);
        router.replace("/content");
      },
    ).finally(() => setDeleteOpen(false));
  }

  function applyKind(next: ContentKind) {
    const to = { shouldDirty: true } as const;
    if (next === "post") {
      setValue("videoUrl", "", to);
      setValue("videoMinutes", null, to);
    } else if (post) {
      setValue("body", null, to);
      setBodyKey((k) => k + 1);
    }
    setValue("kind", next, to);
    setSwitchTo(null);
  }
  function requestKind(next: ContentKind) {
    if (next === kind) return;
    const v = getValues();
    const removes =
      next === "post"
        ? Boolean(v.videoUrl) || v.videoMinutes !== null
        : post && v.body !== null;
    if (removes) setSwitchTo(next);
    else applyKind(next);
  }

  // Kinds the item may switch between; a published item never crosses post.
  const allowedKinds = CONTENT_KINDS.filter(
    (k) => !everPublished || (k === "post") === (item?.kind === "post"),
  );

  const busy = pending !== null || uploading;
  const sectionProps = {
    control,
    register,
    prefix,
    message,
    aria,
    disabled: readOnly || pending !== null,
  };
  const publishedRow =
    (status === "published" || status === "archived") && item?.publishedAt
      ? f.publishedBy
          .replace("{date}", () => formatTimestamp(item.publishedAt))
          .replace("{name}", () => item.publishedByName ?? "—")
      : f.onPublish;

  const actions = (
    <ContentActionBar>
      {inReview && (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onRequestChanges}
          >
            {pending === "changes" && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {pending === "changes" ? t.review.requesting : t.review.requestChanges}
          </Button>
          <Button
            type="button"
            aria-describedby={REVIEW_CHECKLIST_ID}
            disabled={busy || !checklistReady(consentOk, ticks)}
            onClick={onPublishFromReview}
          >
            {pending === "publish" && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {pending === "publish"
              ? t.publishDialog.publishing
              : t.buttons.publish}
          </Button>
        </>
      )}
      {!readOnly && (
        <Button
          type="button"
          variant={status === "published" ? "default" : "outline"}
          disabled={busy}
          onClick={() => void saveDraftOrChanges()}
        >
          {pending === "save" && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {pending === "save"
            ? t.buttons.saving
            : status === "published"
              ? t.buttons.saveChanges
              : t.buttons.saveDraft}
        </Button>
      )}
      {status === "draft" && !isNew && (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void startSendToReview()}
          >
            {pending === "review" && (
              <LoaderCircle className="animate-spin motion-reduce:animate-none" />
            )}
            {pending === "review" ? t.review.sending : t.review.sendToReview}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void startPublish()}>
            {t.buttons.publish}
          </Button>
        </>
      )}
      {status === "published" && (
        <Button
          type="button"
          variant="outline"
          disabled={busy || isDirty}
          onClick={() => setArchiveOpen(true)}
        >
          {t.buttons.archive}
        </Button>
      )}
      {status === "archived" && (
        <Button
          type="button"
          disabled={busy}
          onClick={() => run("restore", restoreContent, t.messages.restored)}
        >
          {pending === "restore" && (
            <LoaderCircle className="animate-spin motion-reduce:animate-none" />
          )}
          {t.buttons.restore}
        </Button>
      )}
    </ContentActionBar>
  );

  return (
    <main id="main-content">
      <WorkspacePageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {isNew
              ? t.editor.createTitle
              : inReview && item
                ? t.review.title.replace("{title}", () => item.title)
                : t.editor.editTitle}
            {item && !inReview && (
              <ContentStatusBadge
                status={item.status}
                label={t.status[item.status]}
              />
            )}
          </span>
        }
        back={{ href: "/content", label: dictionary.sidebar.content }}
        actions={actions}
      />
      <div className="space-y-5 px-4 pb-32 md:px-6 md:pb-10 xl:px-8">
        <div className="space-y-3">
          <ContentKindChips
            label={t.editor.kindLabel}
            chips={allowedKinds.map((k) => ({
              key: k,
              label: t.kinds[k],
              count: undefined,
            }))}
            value={kind}
            onChange={(next) => !readOnly && !busy && requestKind(next)}
          />
          {banner && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 bg-destructive-tint px-3 py-2 text-sm"
            >
              <span className="min-w-0">
                {banner === "stale"
                  ? t.editor.stale
                  : banner === "kindLocked"
                    ? t.errors.kindLocked
                    : banner === "status"
                    ? t.editor.wrongStatus
                    : t.editor.failed}
              </span>
              {banner !== "failed" && banner !== "kindLocked" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void onReload()}
                >
                  {t.editor.reload}
                </Button>
              )}
            </div>
          )}
          {inReview && item && (() => {
            const panel = (
              <ContentReviewPanel
                consentOk={consentOk}
                ticks={ticks}
                onTicks={setTicks}
                comment={comment}
                onComment={(next) => {
                  setComment(next);
                  setCommentError(undefined);
                }}
                commentError={commentError}
                disabled={pending !== null}
              />
            );
            return (
              <ContentReviewHeader
                senderName={detail?.review?.sentBy.name}
                sentAt={detail?.review?.sentAt}
                kind={item.kind}
                category={item.category}
                language={item.language}
              >
                {panel}
              </ContentReviewHeader>
            );
          })()}
          {status === "draft" && detail?.changesNote && (
            <ContentChangesNote
              comment={detail.changesNote.comment}
              byName={detail.changesNote.by.name}
              at={detail.changesNote.at}
            />
          )}
        </div>
        <Card>
          <CardContent className="px-4 pt-4 pb-4 md:px-5">
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (!readOnly && !busy) void saveDraftOrChanges();
              }}
            >
              <fieldset
                disabled={readOnly || pending !== null}
                className="min-w-0 space-y-5"
              >
                <BasicsSection
                  {...sectionProps}
                  post={post}
                  coverKey={coverKey}
                  coverUrl={coverUrl}
                  onCoverBusyChange={setCoverBusy}
                  onCoverUploaded={(image) => {
                    setCoverUrl(image.url);
                    setValue("coverKey", image.key, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                />
                <TopicSection {...sectionProps} options={options} />
                <WhereSection {...sectionProps} />
                <TrustSection
                  {...sectionProps}
                  needsSource={needsSource}
                  publishedRow={publishedRow}
                  opensOn={opensOn}
                  siteStatus={siteStatus}
                />
                <ConsentSection
                  {...sectionProps}
                  studentNamed={!!student?.trim()}
                  today={today}
                />
                {post && (
                  <BodySection
                    {...sectionProps}
                    bodyKey={bodyKey}
                    value={getValues("body")}
                    onChange={(json) =>
                      setValue("body", json as ContentFieldsInput["body"], {
                        shouldDirty: true,
                        shouldValidate: !!errors.body,
                      })
                    }
                    onBusyChange={setBodyBusy}
                  />
                )}
              </fieldset>
            </form>
          </CardContent>
        </Card>
        {detail && <ContentHistory history={detail.history} />}
        {status === "draft" && item?.canDelete && (
          <div>
            <Button
              type="button"
              variant="ghost"
              className="-ms-3 text-destructive hover:bg-destructive-tint hover:text-destructive"
              disabled={busy}
              onClick={() => setDeleteOpen(true)}
            >
              {t.buttons.deleteDraft}
            </Button>
          </div>
        )}
      </div>

      <PublishDialog
        key={publishFields ? "open" : "closed"}
        open={publishFields !== null}
        onOpenChange={(open) => !open && setPublishFields(null)}
        consentOk={consentOk}
        pending={pending === "publish"}
        onConfirm={confirmPublish}
      />
      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={t.archiveDialog.title}
        description={t.archiveDialog.body}
        cancelLabel={t.leave.cancel}
        confirmLabel={t.buttons.archive}
        pendingLabel={t.buttons.archiving}
        isPending={pending === "archive"}
        onConfirm={() => run("archive", archiveContent, t.messages.archived)}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t.deleteDialog.title}
        description={t.deleteDialog.body}
        cancelLabel={t.leave.cancel}
        confirmLabel={t.buttons.deleteDraft}
        pendingLabel={t.buttons.deleting}
        isPending={pending === "delete"}
        onConfirm={removeDraft}
      />
      <ConfirmDialog
        open={switchTo !== null}
        onOpenChange={(open) => !open && setSwitchTo(null)}
        title={t.editor.switchTitle.replace(
          "{kind}",
          switchTo ? t.kinds[switchTo] : "",
        )}
        description={
          switchTo === "post"
            ? t.editor.switchRemovesLink
            : t.editor.switchRemovesBody
        }
        cancelLabel={t.leave.cancel}
        confirmLabel={t.editor.switchConfirm}
        tone="default"
        onConfirm={() => switchTo && applyKind(switchTo)}
      />
      <ConfirmDialog
        open={leaveHref !== null}
        onOpenChange={(open) => !open && setLeaveHref(null)}
        title={t.leave.title}
        description={t.leave.body}
        cancelLabel={t.leave.stay}
        confirmLabel={t.leave.leave}
        onConfirm={() => {
          leaving.current = true;
          const href = leaveHref;
          setLeaveHref(null);
          if (href) router.push(href);
        }}
      />
    </main>
  );
}
