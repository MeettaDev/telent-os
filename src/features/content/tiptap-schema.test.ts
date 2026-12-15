import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyBytes, tiptapIsEmpty, tiptapProblem } from "./tiptap-schema";

const BASE = "https://content.example.com";
const KEY = "content/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.webp";
const text = (t: string, marks?: unknown[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const doc = (...content: unknown[]) => ({ type: "doc", content });
const check = (d: unknown) => tiptapProblem(d, BASE);

test("accepts every allowed node, mark and attribute", () => {
  const full = doc(
    { type: "heading", attrs: { level: 2 }, content: [text("GKS 2027")] },
    p(text("Bold", [{ type: "bold" }]), text(" and "), text("italic", [{ type: "italic" }])),
    p(text("Source", [{ type: "link", attrs: { href: "https://www.studyinkorea.go.kr/gks" } }])),
    { type: "bulletList", content: [{ type: "listItem", content: [p(text("One"))] }] },
    { type: "image", attrs: { src: `${BASE}/${KEY}`, alt: "Campus" } },
    { type: "paragraph" },
  );
  assert.equal(check(full), null);
});

test("tolerates the editor's null default attributes", () => {
  assert.equal(
    check(doc(
      { type: "image", attrs: { src: `${BASE}/${KEY}`, alt: null, title: null, width: null, height: null } },
      p(text("x", [{ type: "link", attrs: { href: "https://a.com", target: null, rel: null, class: null } }])),
    )),
    null,
  );
});

test("refuses unknown nodes, marks and attributes", () => {
  for (const bad of [
    doc({ type: "codeBlock", content: [text("x")] }),
    doc({ type: "orderedList", content: [{ type: "listItem", content: [p(text("x"))] }] }),
    doc(p({ type: "hardBreak" })),
    doc(p(text("x", [{ type: "strike" }]))),
    doc(p(text("x", [{ type: "bold", attrs: { style: "x" } }]))),
    doc({ type: "heading", attrs: { level: 1 }, content: [text("x")] }),
    doc({ type: "heading", attrs: { level: 2, id: "h" }, content: [text("x")] }),
    doc({ type: "paragraph", attrs: { style: "color:red" }, content: [text("x")] }),
    doc(p(text("x", [{ type: "link", attrs: { href: "https://a.com", target: "_blank" } }]))),
    doc({ type: "image", attrs: { src: `${BASE}/${KEY}`, alt: "a", onerror: "x" } }),
    doc(p(text(""))),
    doc(p({ type: "text" })),
    doc(p(text("x"), { type: "image", attrs: { src: `${BASE}/${KEY}` } })),
    { type: "doc" },
    { type: "paragraph", content: [] },
    doc(doc()),
    "not json",
    null,
  ])
    assert.equal(check(bad), "bodyInvalid", JSON.stringify(bad));
});

test("prototype names are not node, mark or attribute names", () => {
  for (const type of ["toString", "constructor", "__proto__", "hasOwnProperty", "valueOf"]) {
    assert.equal(check(doc(p(text("x", [{ type }])))), "bodyInvalid", `mark ${type}`);
    assert.equal(check(doc({ type, content: [text("x")] })), "bodyInvalid", `node ${type}`);
  }
  // A required attribute must be the node's own, not inherited.
  const inherited = Object.create({ level: 2 });
  assert.equal(check(doc({ type: "heading", attrs: inherited, content: [text("x")] })), "bodyInvalid");
});

test("links must be https", () => {
  for (const href of ["javascript:alert(1)", "http://a.com", "data:text/html,x", "//a.com", "https://", "https://a b.com", " https://a.com", "HTTPS://a.com"])
    assert.equal(check(doc(p(text("x", [{ type: "link", attrs: { href } }])))), "linkNotHttps", href);
});

test("image src must be the content bucket URL plus a generated key, exactly", () => {
  for (const src of [
    "https://evil.example.com/" + KEY,
    `${BASE}/${KEY}?x=1`,
    `${BASE}/${KEY}#x`,
    `${BASE}/content/../secret.jpg`,
    `${BASE}/universities/1/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.jpg`,
    `${BASE}/content/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.png`,
    `${BASE}.evil.com/${KEY}`,
    `${BASE}//${KEY}`,
    "data:image/png;base64,AAAA",
    `prefix${BASE}/${KEY}`,
  ])
    assert.equal(check(doc({ type: "image", attrs: { src } })), "imageNotOurs", src);
  // Without the public URL (env missing) no image passes.
  assert.equal(tiptapProblem(doc({ type: "image", attrs: { src: `${BASE}/${KEY}` } }), null), "imageNotOurs");
  assert.equal(tiptapProblem(doc(p(text("x"))), null), null);
});

test("deep nesting is refused, not a stack overflow", () => {
  let list: unknown = p(text("x"));
  for (let i = 0; i < 200; i++) list = { type: "bulletList", content: [{ type: "listItem", content: [list] }] };
  assert.equal(check(doc(list)), "bodyInvalid");
});

test("empty: no text and no image", () => {
  assert.equal(tiptapIsEmpty(doc({ type: "paragraph" })), true);
  assert.equal(tiptapIsEmpty(doc(p(text("   ")))), true);
  assert.equal(tiptapIsEmpty(doc()), true);
  assert.equal(tiptapIsEmpty(doc(p(text("Hi")))), false);
  assert.equal(tiptapIsEmpty(doc({ type: "image", attrs: { src: `${BASE}/${KEY}` } })), false);
});

test("bodyBytes counts UTF-8 bytes of the JSON", () => {
  assert.equal(bodyBytes({ a: "ကက" }), JSON.stringify({ a: "ကက" }).length + 4);
});
