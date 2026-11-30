import assert from "node:assert/strict";
import test from "node:test";
import {
  listHref,
  parseRouteParams,
  parseUniversityParams,
} from "./table-params";

const params = (query: string) => new URLSearchParams(query);

test("missing or invalid values fall back to the defaults", () => {
  const defaults = { page: 1, pageSize: 5, q: "", filter: "all" };
  assert.deepEqual(parseUniversityParams(params("")), defaults);
  assert.deepEqual(
    parseUniversityParams(params("page=0&pageSize=7&filter=nope")),
    defaults,
  );
  assert.deepEqual(parseRouteParams(params("page=x&pageSize=50")), {
    page: 1,
    pageSize: 5,
  });
});

test("valid values are read", () => {
  assert.deepEqual(
    parseUniversityParams(
      params("page=3&pageSize=25&q=yonsei&filter=needsCheck"),
    ),
    { page: 3, pageSize: 25, q: "yonsei", filter: "needsCheck" },
  );
});

test("listHref leaves defaults out and round-trips", () => {
  assert.equal(
    listHref("/universities", { page: 1, pageSize: 5, q: "", filter: "all" }),
    "/universities",
  );
  const href = listHref("/universities", {
    page: 2,
    pageSize: 25,
    q: "a b",
    filter: "noFields",
  });
  assert.equal(href, "/universities?page=2&pageSize=25&q=a+b&filter=noFields");
  assert.deepEqual(
    parseUniversityParams(new URL(href, "http://x").searchParams),
    {
      page: 2,
      pageSize: 25,
      q: "a b",
      filter: "noFields",
    },
  );
});
