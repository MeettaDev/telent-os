import assert from "node:assert/strict";
import { test } from "node:test";
import { linkAt } from "./fresh-link";

test("a link on Stream's CDN is returned; anything else is null", () => {
  assert.equal(linkAt([{ asset_url: "https://a.stream-io-cdn.com/x.pdf" }], 0), "https://a.stream-io-cdn.com/x.pdf");
  assert.equal(linkAt([{ asset_url: "javascript:alert(1)" }], 0), null);
  assert.equal(linkAt([{ image_url: "https://evil.example/a.jpg" }], 0), null);
  assert.equal(linkAt([], 0), null);
});
