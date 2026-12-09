import assert from "node:assert/strict";
import test from "node:test";
import { employersHref, parseEmployerParams } from "./table-params";

const params = (query: string) => new URLSearchParams(query);
const defaults = {
  page: 1,
  pageSize: 5,
  q: "",
  route: "all",
  retired: false,
} as const;

test("missing, invalid or unknown values fall back to the defaults", () => {
  assert.deepEqual(parseEmployerParams(params("")), defaults);
  assert.deepEqual(
    parseEmployerParams(params("page=-2&pageSize=9&route=d4&retired=true")),
    defaults,
  );
});

test("valid values are read", () => {
  assert.deepEqual(
    parseEmployerParams(
      params("page=2&pageSize=10&q=weld&route=root&retired=1"),
    ),
    { page: 2, pageSize: 10, q: "weld", route: "root", retired: true },
  );
});

test("employersHref leaves defaults out and round-trips", () => {
  assert.equal(employersHref("/employers", defaults), "/employers");
  const state = {
    page: 3,
    pageSize: 25,
    q: "a b",
    route: "care",
    retired: true,
  } as const;
  const href = employersHref("/employers", state);
  assert.equal(
    href,
    "/employers?page=3&pageSize=25&q=a+b&route=care&retired=1",
  );
  assert.deepEqual(
    parseEmployerParams(new URL(href, "http://x").searchParams),
    state,
  );
});
