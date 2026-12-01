import assert from "node:assert/strict";
import { test } from "node:test";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config } from "./proxy";

const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url });

test("proxy: the Expo confirm-plan endpoint alone skips the staff cookie check", () => {
  assert.equal(runs("/api/internal/consultation/confirm-plan"), false);
  for (const url of [
    "/api/internal/consultation/confirm-plan/x",
    "/api/internal/consultation/confirm-planx",
    "/api/internal/other",
    "/api/students/1/plan",
    "/students",
  ])
    assert.equal(runs(url), true, url);
  assert.equal(runs("/login"), false);
});
