import assert from "node:assert/strict";
import { test } from "node:test";
import { toPlainDoc } from "./plain-doc";

test("toPlainDoc: null-prototype attrs come out as plain objects, content unchanged", () => {
  const attrs = Object.assign(Object.create(null), { level: 2 });
  const doc = {
    type: "doc",
    content: [
      { type: "heading", attrs, content: [{ type: "text", text: "Hi" }] },
    ],
  };
  assert.equal(Object.getPrototypeOf(doc.content[0]!.attrs), null);
  const plain = toPlainDoc(doc);
  assert.equal(
    Object.getPrototypeOf(plain.content[0]!.attrs),
    Object.prototype,
  );
  assert.deepEqual(plain, JSON.parse(JSON.stringify(doc)));
});
