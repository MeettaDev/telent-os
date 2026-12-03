import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "./generated/prisma/client";
import { withOwnerHistory } from "./owner-history";

test("withOwnerHistory: the history row comes only from RETURNING old.owner_id, only on a real change", () => {
  const query = withOwnerHistory(
    Prisma.sql`UPDATE student_journeys SET owner_id = NULL WHERE owner_id = ${7}`,
    "deactivation",
    3,
    Prisma.sql`SELECT journey_id FROM h`,
  );
  const text = query.sql.replace(/\s+/g, " ").trim();
  assert.equal(
    text,
    "WITH c AS (UPDATE student_journeys SET owner_id = NULL WHERE owner_id = ? RETURNING id, old.owner_id AS f, new.owner_id AS t), " +
      "h AS ( INSERT INTO student_owner_changes (journey_id, from_owner_id, to_owner_id, reason, changed_by) " +
      "SELECT id, f, t, ?::owner_change_reason, ?::int FROM c WHERE f IS DISTINCT FROM t RETURNING journey_id) " +
      "SELECT journey_id FROM h",
  );
  assert.deepEqual(query.values, [7, "deactivation", 3]);
});
