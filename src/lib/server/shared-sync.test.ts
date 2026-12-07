import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { stageSchema } from "@/features/task-templates/schemas";
import { JOURNEY_STAGES } from "@/shared/checklist/status";

// 09.0 (+12.1 arrival): the shared rule modules are byte copies of meetta-v3/shared (same rule as matching).
// shortcut: only enforced in this workspace, move to a shared package if the repos split
for (const dir of ["goals", "checklist", "steps", "visa", "arrival"]) {
  const here = resolve(import.meta.dirname, "../../shared", dir);
  const mobile = resolve(import.meta.dirname, "../../../../meetta-v3/shared", dir);
  test(
    `src/shared/${dir} is byte-identical to the meetta-v3 copy`,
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
}

test("shared JOURNEY_STAGES matches the admin stage enum (order matters for currentStageOf)", () => {
  assert.deepEqual([...JOURNEY_STAGES], [...stageSchema.options]);
});
