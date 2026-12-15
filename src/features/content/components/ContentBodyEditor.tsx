"use client";

import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import FileHandler from "@tiptap/extension-file-handler";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/providers/locale-provider";
import { IMAGE_TYPES, uploadImage } from "../image-upload";
import {
  contentEditorFrameClass,
  contentProseClass,
  contentToolbarButtonClass,
  contentToolbarClass,
} from "./contentProse";

/** The post body: Bold, Italic, H2, Bullet list, https Link, Image (uploaded to the content bucket, never base64). */
export function ContentBodyEditor({
  id,
  value,
  onChange,
  onBusyChange,
  disabled,
  invalid,
  describedBy,
}: {
  id: string;
  /** Tiptap JSON, or null for an empty body. Read once: remount (key) to replace it. */
  value: unknown;
  onChange: (json: unknown) => void;
  /** True while at least one image uploads (Save and Publish stay off). */
  onBusyChange: (busy: boolean) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const t = useLocale().dictionary.content.body;
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("https://");
  const [linkError, setLinkError] = useState(false);
  const [running, setRunning] = useState(0);
  useEffect(() => onBusyChange(running > 0), [running, onBusyChange]);
  // An unmount mid-upload never leaves the form busy.
  useEffect(() => () => onBusyChange(false), [onBusyChange]);
  const file = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    content: (value ?? undefined) as Record<string, unknown> | undefined,
    extensions: [
      StarterKit.configure({
        hardBreak: false,
        strike: false,
        code: false,
        codeBlock: false,
        blockquote: false,
        orderedList: false,
        horizontalRule: false,
        heading: { levels: [2] },
        link: false,
        underline: false,
      }),
      Link.configure({
        openOnClick: false,
        autolink: false,
        HTMLAttributes: { target: null, rel: null, class: null },
        protocols: [],
        isAllowedUri: (url) => url.startsWith("https://"),
      }),
      Image.configure({ allowBase64: false }),
      FileHandler.configure({
        allowedMimeTypes: [...IMAGE_TYPES],
        onDrop: (current, files, pos) =>
          files.forEach((f) => void insertImage(current, f, pos)),
        onPaste: (current, files) =>
          files.forEach(
            (f) => void insertImage(current, f, current.state.selection.anchor),
          ),
      }),
    ],
    editorProps: {
      attributes: {
        id,
        class: contentProseClass,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": t.label,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
      },
    },
    onUpdate: ({ editor: current }) =>
      onChange(current.isEmpty ? null : current.getJSON()),
  });

  useEffect(() => {
    editor?.setEditable(!disabled, false);
  }, [editor, disabled]);

  async function insertImage(current: Editor, picked: File, pos: number) {
    setRunning((n) => n + 1);
    setUploadError(null);
    const result = await uploadImage(picked);
    setRunning((n) => n - 1);
    if (!result.ok) {
      setUploadError(
        result.reason === "type"
          ? t.wrongType
          : result.reason === "large"
            ? t.tooLarge
            : t.uploadFailed,
      );
      return;
    }
    if (current.isDestroyed) return;
    current
      .chain()
      .focus()
      .insertContentAt(Math.min(pos, current.state.doc.content.size), {
        type: "image",
        attrs: { src: result.url, alt: "" },
      })
      .run();
  }

  if (!editor) return <div className={contentEditorFrameClass} />;

  function applyLink() {
    if (!editor) return;
    if (!href.startsWith("https://") || href.length < 12) return setLinkError(true);
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    setLinkOpen(false);
    setLinkError(false);
  }

  return (
    <div>
      <div className={contentEditorFrameClass} aria-invalid={invalid || undefined}>
        {!disabled && (
          <div role="toolbar" aria-label={t.toolbar} className={contentToolbarClass}>
            <ToolButton
              label={t.bold}
              text="B"
              active={editor.isActive("bold")}
              onRun={() => editor.chain().focus().toggleBold().run()}
            />
            <ToolButton
              label={t.italic}
              text="I"
              active={editor.isActive("italic")}
              onRun={() => editor.chain().focus().toggleItalic().run()}
            />
            <ToolButton
              label={t.heading}
              text="H2"
              active={editor.isActive("heading", { level: 2 })}
              onRun={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            />
            <ToolButton
              label={t.bullets}
              text="•"
              active={editor.isActive("bulletList")}
              onRun={() => editor.chain().focus().toggleBulletList().run()}
            />
            <ToolButton
              label={t.link}
              text={t.link}
              active={editor.isActive("link")}
              onRun={() => {
                setHref(
                  (editor.getAttributes("link").href as string | undefined) ??
                    "https://",
                );
                setLinkError(false);
                setLinkOpen((open) => !open);
              }}
            />
            <ToolButton
              label={t.image}
              text={t.image}
              active={false}
              onRun={() => file.current?.click()}
            />
            <input
              ref={file}
              type="file"
              accept={IMAGE_TYPES.join(",")}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (picked)
                  void insertImage(editor, picked, editor.state.selection.anchor);
              }}
            />
          </div>
        )}
        {linkOpen && !disabled && (
          <div className="flex flex-wrap items-center gap-2 border-b p-1.5">
            <label className="sr-only" htmlFor={`${id}-href`}>
              {t.linkAddress}
            </label>
            <Input
              id={`${id}-href`}
              type="url"
              value={href}
              autoComplete="off"
              aria-invalid={linkError}
              className="h-8 min-w-0 flex-1 rounded-lg px-3 text-sm"
              onChange={(event) => {
                setHref(event.target.value);
                setLinkError(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  applyLink();
                }
              }}
            />
            <Button type="button" size="sm" onClick={applyLink}>
              {t.linkApply}
            </Button>
            {editor.isActive("link") && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setLinkOpen(false);
                }}
              >
                {t.linkRemove}
              </Button>
            )}
            {linkError && (
              <p role="alert" className="w-full text-xs text-destructive">
                {t.linkInvalid}
              </p>
            )}
          </div>
        )}
        <EditorContent editor={editor} />
      </div>
      {uploadError && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {uploadError}
        </p>
      )}
    </div>
  );
}

function ToolButton({
  label,
  text,
  active,
  onRun,
}: {
  label: string;
  text: string;
  active: boolean;
  onRun: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={contentToolbarButtonClass(active)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onRun}
    >
      {text}
    </button>
  );
}
