import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

// shortcut: only enforced in this workspace, move to a shared package if the repos split
const here = resolve(import.meta.dirname, "../../shared/matching");
const copies = {
  "meetta-v3": resolve(import.meta.dirname, "../../../../meetta-v3/shared/matching"),
  "meetta-landing": resolve(import.meta.dirname, "../../../../meetta-landing/src/shared/matching"),
};

for (const [repo, copy] of Object.entries(copies))
  test(
    `src/shared/matching is byte-identical to the ${repo} copy`,
    {
      skip: existsSync(copy)
        ? false
        : `${repo} copy not found at ${copy}; checked only when the repos sit side by side`,
    },
    () => {
      const files = readdirSync(here).sort();
      assert.deepEqual(readdirSync(copy).sort(), files, "same file list");
      for (const file of files)
        assert.ok(
          readFileSync(join(here, file)).equals(readFileSync(join(copy, file))),
          `${file} differs from the ${repo} copy`,
        );
    },
  );
