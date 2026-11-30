import assert from "node:assert/strict";
import test from "node:test";
import { dictionaries } from "@/common/i18n/dictionaries";
import { fill, historyLines } from "./history";

const dict = dictionaries.en;
const d = dict.universityWorkspace.detail;
const row = (before: Record<string, unknown> | null, after: object) => ({
  before,
  after: { version: 2, ...after },
});
const labels = (lines: ReturnType<typeof historyLines>) =>
  lines.map((l) => (l.kind === "change" ? l.label : l.text));

test("lines follow the dialog order, not the row's key order", () => {
  const lines = historyLines(
    row(
      { guidelineUrl: null, city: "A", name: "X" },
      {
        guidelineUrl: "https://a.b",
        city: "B",
        name: "Y",
      },
    ),
    dict,
  );
  assert.deepEqual(labels(lines), [
    d.historyFields.name,
    d.historyFields.city,
    d.historyFields.guidelineUrl,
  ]);
});

test("values show exactly as entered", () => {
  const [line] = historyLines(
    row({ note: "a" }, { note: "$& {after} $1" }),
    dict,
  );
  assert.equal(line.kind === "change" && line.after, "$& {after} $1");
  assert.equal(
    fill("{name} · {date}", { name: "$&{date}", date: "d" }),
    "$&{date} · d",
  );
});

test("an empty fields list reads All fields", () => {
  const [line] = historyLines(row({ fields: ["a"] }, { fields: [] }), dict);
  assert.equal(
    line.kind === "change" && line.after,
    dict.universityWorkspace.allFields,
  );
});

test("a created record reads Created", () => {
  assert.deepEqual(historyLines(row(null, { name: "X" }), dict), [
    { kind: "text", text: d.historyCreated },
  ]);
});

test("retire and restore", () => {
  assert.deepEqual(
    historyLines(
      row({ retiredAt: null }, { retiredAt: "2026-11-30T00:00:00Z" }),
      dict,
    ),
    [{ kind: "text", text: d.historyRetired }],
  );
  assert.deepEqual(
    historyLines(
      row({ retiredAt: "2026-11-30T00:00:00Z" }, { retiredAt: null }),
      dict,
    ),
    [{ kind: "text", text: d.historyRestored }],
  );
});

test("unknown keys, ids and version are skipped; amounts and dates format", () => {
  const lines = historyLines(
    row(
      {
        secret: 1,
        universityId: "1",
        bankProofKrw: 15000000,
        deadline: "2026-09-25",
      },
      {
        secret: 2,
        universityId: "2",
        bankProofKrw: 16000000,
        deadline: "2026-10-01",
      },
    ),
    dict,
  );
  assert.deepEqual(lines, [
    {
      kind: "change",
      label: d.historyFields.bankProofKrw,
      before: "₩15,000,000",
      after: "₩16,000,000",
    },
    {
      kind: "change",
      label: d.historyFields.deadline,
      before: "25 Sep 2026",
      after: "1 Oct 2026",
    },
  ]);
});
