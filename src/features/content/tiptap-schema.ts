// 30.1 post body: the strict Tiptap JSON allow-list (security B3). Only these nodes, marks and attributes; anything
// else is refused. The editor's null default attributes (image title/width/height, link target/rel/class) carry
// nothing and are tolerated; any other value on them is refused. Used by the form and, with the content bucket's
// public URL, by the server before any write.

export const BODY_MAX_BYTES = 262_144;
const MAX_DEPTH = 12;

/** Generated object keys in the public content bucket (same pattern as the SQL CHECK content_cover_key). */
export const CONTENT_KEY_PATTERN =
  /^content\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp)$/;

export type TiptapProblem = "bodyInvalid" | "linkNotHttps" | "imageNotOurs";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Required attributes, optional ones, and ones allowed only as null. */
type AttrRule = { required?: string[]; optional?: string[]; nullOnly?: string[] };
const BLOCKS = ["paragraph", "heading", "bulletList", "image"];
const NODES: Record<string, { content: string[] | null; attrs?: AttrRule }> = {
  paragraph: { content: ["text"] },
  heading: { content: ["text"], attrs: { required: ["level"] } },
  bulletList: { content: ["listItem"] },
  listItem: { content: ["paragraph", "bulletList"] },
  image: {
    content: null,
    attrs: { required: ["src"], optional: ["alt"], nullOnly: ["title", "width", "height"] },
  },
};
const MARKS: Record<string, AttrRule | undefined> = {
  bold: undefined,
  italic: undefined,
  link: { required: ["href"], nullOnly: ["target", "rel", "class", "title"] },
};

class Refused extends Error {
  constructor(readonly problem: TiptapProblem) {
    super(problem);
  }
}
const refuse = (problem: TiptapProblem = "bodyInvalid"): never => {
  throw new Refused(problem);
};

/** The attrs object checked against its rule; returns it ({} when absent and nothing is required). */
function attrsOf(value: Obj, rule: AttrRule | undefined): Obj {
  const attrs = value.attrs;
  if (attrs === undefined) {
    if (rule?.required?.length) refuse();
    return {};
  }
  if (!isObj(attrs) || !rule) return refuse();
  for (const [key, v] of Object.entries(attrs)) {
    if (rule.required?.includes(key) || rule.optional?.includes(key)) continue;
    if (rule.nullOnly?.includes(key) && v === null) continue;
    refuse();
  }
  for (const key of rule.required ?? []) if (!Object.hasOwn(attrs, key)) refuse();
  return attrs;
}

function onlyKeys(value: Obj, keys: string[]) {
  for (const key of Object.keys(value)) if (!keys.includes(key)) refuse();
}

function isHttps(href: unknown): boolean {
  if (typeof href !== "string" || href.length > 2000 || !href.startsWith("https://")) return false;
  if (/[\s<>"'\\\u0000-\u001f\u007f]/.test(href)) return false;
  try {
    const url = new URL(href);
    return url.protocol === "https:" && url.hostname.includes(".");
  } catch {
    return false;
  }
}

function checkText(node: Obj) {
  onlyKeys(node, ["type", "text", "marks"]);
  if (typeof node.text !== "string" || node.text.length === 0) refuse();
  if (node.marks === undefined) return;
  if (!Array.isArray(node.marks)) return refuse();
  const seen = new Set<string>();
  for (const mark of node.marks) {
    if (!isObj(mark) || typeof mark.type !== "string" || !Object.hasOwn(MARKS, mark.type)) return refuse();
    onlyKeys(mark, ["type", "attrs"]);
    if (seen.has(mark.type)) refuse();
    seen.add(mark.type);
    const attrs = attrsOf(mark, MARKS[mark.type]);
    if (mark.type === "link" && !isHttps(attrs.href)) refuse("linkNotHttps");
  }
}

function checkNode(node: unknown, allowed: string[], depth: number, imageBase: string | null) {
  if (depth > MAX_DEPTH || !isObj(node) || typeof node.type !== "string") return refuse();
  if (!allowed.includes(node.type)) refuse();
  if (node.type === "text") return checkText(node);
  const spec = Object.hasOwn(NODES, node.type) ? NODES[node.type] : undefined;
  if (!spec) return refuse();
  onlyKeys(node, ["type", "attrs", "content"]);
  const attrs = attrsOf(node, spec.attrs);
  if (node.type === "heading" && attrs.level !== 2) refuse();
  if (node.type === "image") {
    if (attrs.alt !== undefined && attrs.alt !== null && (typeof attrs.alt !== "string" || attrs.alt.length > 300))
      refuse();
    const src = attrs.src;
    const prefix = imageBase === null ? null : `${imageBase}/`;
    if (
      typeof src !== "string" ||
      prefix === null ||
      !src.startsWith(prefix) ||
      !CONTENT_KEY_PATTERN.test(src.slice(prefix.length))
    )
      refuse("imageNotOurs");
  }
  if (node.content === undefined) {
    // Lists need items; a paragraph or heading may be empty.
    if (node.type === "bulletList" || node.type === "listItem") refuse();
    return;
  }
  if (spec.content === null || !Array.isArray(node.content)) return refuse();
  if ((node.type === "bulletList" || node.type === "listItem") && node.content.length === 0) refuse();
  for (const child of node.content) checkNode(child, spec.content, depth + 1, imageBase);
}

/**
 * The first problem with a post body, or null when it passes. `imageBase` is R2_CONTENT_PUBLIC_URL without a
 * trailing slash; null (not configured) lets no image through.
 */
export function tiptapProblem(doc: unknown, imageBase: string | null): TiptapProblem | null {
  try {
    if (!isObj(doc) || doc.type !== "doc" || !Array.isArray(doc.content)) return "bodyInvalid";
    onlyKeys(doc, ["type", "content"]);
    for (const child of doc.content) checkNode(child, BLOCKS, 1, imageBase?.replace(/\/+$/, "") ?? null);
    return null;
  } catch (error) {
    if (error instanceof Refused) return error.problem;
    throw error;
  }
}

/** A body with no visible text and no image (the editor's empty doc counts as no body for publishing). */
export function tiptapIsEmpty(doc: unknown): boolean {
  const visible = (node: unknown): boolean => {
    if (!isObj(node)) return false;
    if (node.type === "image") return true;
    if (node.type === "text") return typeof node.text === "string" && node.text.trim() !== "";
    return Array.isArray(node.content) && node.content.some(visible);
  };
  return !visible(doc);
}

/** UTF-8 byte length of the body's JSON (the server's limit; SQL measures the compressed size). */
export const bodyBytes = (doc: unknown) => new TextEncoder().encode(JSON.stringify(doc)).length;
