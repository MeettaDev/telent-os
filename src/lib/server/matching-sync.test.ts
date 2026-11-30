import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

// shortcut: only enforced in this workspace, move to a shared package if the repos split
const here = resolve(import.meta.dirname, "../../shared/matching");
const mobile = resolve(
  import.meta.dirname,
  "../../../../meetta-v3/shared/matching",
);

test(
  "src/shared/matching is byte-identical to the meetta-v3 copy",
  {
    skip: existsSync(mobile)
      ? false
      : `meetta-v3 copy not found at ${mobile}; checked only when both repos sit side by side`,
  },
  () => {
    const files = readdirSync(here).sort();
    assert.deepEqual(readdirSync(mobile).sort(), files, "same file list");
    for (const file of files)
      assert.ok(
        readFileSync(join(here, file)).equals(readFileSync(join(mobile, file))),
        `${file} differs from the meetta-v3 copy`,
      );
  },
);
