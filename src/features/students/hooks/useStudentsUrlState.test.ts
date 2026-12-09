import assert from "node:assert/strict";
import { test } from "node:test";
import { nextStudentsQuery } from "./useStudentsUrlState";

test("a filter change goes back to page 1, the view switch keeps the page", () => {
  assert.equal(nextStudentsQuery("page=3&view=list", { route: "e7m" }), "view=list&route=e7m");
  assert.equal(nextStudentsQuery("page=3", { view: "list" }), "page=3&view=list");
  assert.equal(nextStudentsQuery("view=list", { view: "board" }), "");
});

test("status chips clear each other", () => {
  assert.equal(nextStudentsQuery("filter=meetta", { attention: true }), "attention=1");
  assert.equal(nextStudentsQuery("attention=1", { turn: "office" }), "filter=office");
  assert.equal(nextStudentsQuery("attention=1&filter=meetta", { attention: true }), "attention=1");
  assert.equal(nextStudentsQuery("route=root&owner=me", { route: undefined }), "owner=me");
});

test("turn all drops filter=noOne and filter=meetta", () => {
  assert.equal(nextStudentsQuery("filter=noOne&route=root", { turn: "all" }), "route=root");
  assert.equal(nextStudentsQuery("attention=1&filter=meetta", { turn: "all" }), "attention=1");
});
