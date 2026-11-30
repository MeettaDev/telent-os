import assert from "node:assert/strict";
import { before, test } from "node:test";

const valid = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/meetta",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
};
let parseEnv: typeof import("./env").parseEnv;

before(async () => {
  // env.ts validates process.env on import, so load it after the values exist.
  Object.assign(process.env, valid);
  ({ parseEnv } = await import("./env"));
});

test("accepts a complete server env", () => {
  assert.deepEqual(parseEnv({ ...valid, UNRELATED: "1" }), valid);
});

test("rejects a missing or malformed value, naming the variable", () => {
  for (const [key, value] of [
    ["DATABASE_URL", undefined],
    ["DATABASE_URL", "not a url"],
    ["BETTER_AUTH_SECRET", "x".repeat(31)],
    ["BETTER_AUTH_URL", undefined],
    ["BETTER_AUTH_URL", "localhost"],
  ] as const) {
    assert.throws(() => parseEnv({ ...valid, [key]: value }), new RegExp(key));
  }
});
