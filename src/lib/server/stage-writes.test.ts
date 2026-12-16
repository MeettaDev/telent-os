import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// 35.5 guard: every write of student_journeys.current_stage (the host) also writes current_stage_key
// in the same SET, so the two never disagree.

const dir = import.meta.dirname;
const writers = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.includes(".test."));

/** Each `current_stage = <value>` assignment (comparisons cast with ::text and don't match) and the SET text after it. */
const assignments = (source: string) =>
  [...source.matchAll(/\bcurrent_stage\s*=(?!=)/g)].map((m) => source.slice(m.index, m.index + 200));

test("35.5: every SET current_stage in src/lib/server also sets current_stage_key", () => {
  let seen = 0;
  for (const file of writers) {
    for (const set of assignments(readFileSync(join(dir, file), "utf8"))) {
      seen++;
      assert.match(set, /current_stage_key\s*=/, `${file}: ${set.split("\n")[0]}`);
    }
  }
  // step-records, evidence-review-tx and plan-confirmation write it today.
  assert.ok(seen >= 3, `found ${seen} writes`);
});

test("35.5 guard self-check: a write without the key is caught", () => {
  const [bad] = assignments("UPDATE student_journeys SET current_stage = ${x}::journey_stage WHERE id = ${id}");
  assert.doesNotMatch(bad, /current_stage_key\s*=/);
  assert.deepEqual(assignments("WHERE j.current_stage::text = ${stage}"), []);
});
