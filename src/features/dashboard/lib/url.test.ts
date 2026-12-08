import assert from "node:assert/strict";
import test from "node:test";
import { matchesName, withParam } from "./url";

test("withParam keeps the other param and drops an empty value", () => {
  const params = new URLSearchParams("owner=me");
  assert.equal(withParam(params, "q", "aung"), "?owner=me&q=aung");
  assert.equal(withParam(new URLSearchParams("owner=me&q=aung"), "q", ""), "?owner=me");
  assert.equal(withParam(new URLSearchParams("q=aung"), "q", ""), "/");
});

test("matchesName ignores case; an empty search matches everyone", () => {
  assert.ok(matchesName("UAT 02.6 Test", "uat 02"));
  assert.ok(matchesName("Ko Aung", ""));
  assert.ok(!matchesName("Ko Aung", "thiri"));
});
