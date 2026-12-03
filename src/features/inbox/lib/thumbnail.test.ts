import assert from "node:assert/strict";
import { test } from "node:test";
import { thumbnailUrl } from "./thumbnail";

test("a CDN link gets w, h and resize=crop; other links give null", () => {
  const url = new URL(thumbnailUrl("https://a.stream-io-cdn.com/i/x.png?Signature=abc", 320, 200) ?? "");
  assert.deepEqual([url.searchParams.get("w"), url.searchParams.get("h"), url.searchParams.get("resize"), url.searchParams.get("Signature")], ["320", "200", "crop", "abc"]);
  assert.equal(thumbnailUrl("https://evil.example/x.png", 320, 200), null);
});
