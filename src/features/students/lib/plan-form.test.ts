import assert from "node:assert/strict";
import test from "node:test";
import { whyLines } from "../types/plan";
import {
  emptyPlanValues,
  isPlanComplete,
  normalizePlanValues,
  parsePlanDraft,
  samePlanValues,
} from "./plan-form";

const full = {
  ...emptyPlanValues,
  routeId: "r",
  programId: "p",
  visaId: "v",
  schedule: "Mar 2027",
  topik: "TOPIK 2",
  why: "Fits",
};

test("a plan needs route, program, visa, start, TOPIK target and why", () => {
  assert.equal(isPlanComplete(full), true);
  for (const key of [
    "routeId",
    "programId",
    "visaId",
    "schedule",
    "topik",
    "why",
  ] as const)
    assert.equal(
      isPlanComplete({ ...full, [key]: key.endsWith("Id") ? "" : " " }),
      false,
      key,
    );
  assert.equal(isPlanComplete({ ...full, note: "", switchIf: "" }), true);
});

test("why lines drop bullets and blank lines", () => {
  assert.deepEqual(whyLines("• One\n\n- Two \r\n*Three"), [
    "One",
    "Two",
    "Three",
  ]);
});

test("a stored draft round-trips with its base version; malformed or foreign data is dropped", () => {
  const draft = {
    baseVersion: 2,
    values: { ...full, backupIds: ["a", "b", "c"] },
  };
  const back = parsePlanDraft(JSON.stringify(draft));
  assert.equal(back?.baseVersion, 2);
  assert.deepEqual(back?.values.backupIds, ["a", "b"]);
  assert.equal(
    parsePlanDraft(JSON.stringify({ ...draft, baseVersion: null }))
      ?.baseVersion,
    null,
  );
  assert.equal(parsePlanDraft(null), null);
  assert.equal(parsePlanDraft("{"), null);
  assert.equal(parsePlanDraft(JSON.stringify({ values: full })), null);
  assert.equal(
    parsePlanDraft(
      JSON.stringify({ baseVersion: 1, values: { ...full, topik: 3 } }),
    ),
    null,
  );
  assert.equal(
    parsePlanDraft(
      JSON.stringify({ baseVersion: 1, values: { ...full, backupIds: [1] } }),
    ),
    null,
  );
});

test("values compare trimmed, so a sent plan matches what was typed", () => {
  assert.equal(
    samePlanValues(full, { ...full, why: "• Fits\n", note: " " }),
    true,
  );
  assert.equal(samePlanValues(full, { ...full, why: "Fits\n" }), true);
});

test("ids that left the catalog are blanked and flagged", () => {
  const options = {
    routes: [{ id: "r" }],
    programs: [{ id: "p" }],
    visas: [{ id: "v" }],
  };
  assert.deepEqual(normalizePlanValues(full, options), {
    gone: { route: false, program: false },
    values: full,
  });
  const out = normalizePlanValues(
    { ...full, routeId: "x", programId: "y", visaId: "z" },
    options,
  );
  assert.deepEqual(out.gone, { route: true, program: true });
  assert.deepEqual(
    [out.values.routeId, out.values.programId, out.values.visaId],
    ["", "", ""],
  );
});
