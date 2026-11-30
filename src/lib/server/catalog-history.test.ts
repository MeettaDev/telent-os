import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import { catalogUniversityHistoryPageSchema } from "@/features/universities/catalog-schemas";
import type { HistoryReader } from "./catalog-history";

let history: typeof import("./catalog-history");

before(async () => {
  Object.assign(process.env, testEnv);
  history = await import("./catalog-history");
});

const historyRows = [
  {
    id: "12",
    programId: "busan-ba",
    programName: "Business Administration",
    before: { name: "Business", version: 1 },
    after: { name: "Business Administration", version: 2 },
    changedByName: "Aye Chan",
    changedAt: new Date("2026-11-30T08:00:00.000Z"),
  },
  {
    id: "11",
    programId: null,
    programName: null,
    before: null,
    after: { name: "busan University", version: 1 },
    changedByName: null,
    changedAt: new Date("2026-11-30T07:00:00.000Z"),
  },
];

function historyReader(calls: string[] = [], found = true): HistoryReader {
  return {
    async summary(universityId) {
      calls.push(`summary:${universityId}`);
      return [{ found, total: found ? 23 : 0 }];
    },
    async rows(universityId, limit, offset) {
      calls.push(`rows:${universityId}:${limit}:${offset}`);
      return found ? historyRows : [];
    },
  };
}

test("listUniversityHistory returns one page of 10, newest first as SQL orders it, with the total", async () => {
  const calls: string[] = [];
  const page = await history.listUniversityHistory(
    "2",
    { page: 3 },
    historyReader(calls),
  );
  assert.deepEqual(calls.sort(), ["rows:2:10:20", "summary:2"]);
  assert.deepEqual(page, {
    rows: [
      { ...historyRows[0], changedAt: "2026-11-30T08:00:00.000Z" },
      { ...historyRows[1], changedAt: "2026-11-30T07:00:00.000Z" },
    ],
    total: 23,
    page: 3,
    pageSize: 10,
  });
  assert.ok(catalogUniversityHistoryPageSchema.safeParse(page).success);
});

test("listUniversityHistory: null for a bad id without querying, and for an unknown university", async () => {
  const calls: string[] = [];
  for (const id of ["abc", "0", "-1", "99999999999999999999"])
    assert.equal(
      await history.listUniversityHistory(
        id,
        { page: 1 },
        historyReader(calls),
      ),
      null,
    );
  assert.deepEqual(calls, []);
  assert.equal(
    await history.listUniversityHistory(
      "404",
      { page: 1 },
      historyReader([], false),
    ),
    null,
  );
});

test("listUniversityHistory fails loudly on a row without an after snapshot", async () => {
  await assert.rejects(
    history.listUniversityHistory(
      "2",
      { page: 1 },
      {
        ...historyReader(),
        rows: async () => [{ ...historyRows[0], after: null }],
      },
    ),
  );
});
