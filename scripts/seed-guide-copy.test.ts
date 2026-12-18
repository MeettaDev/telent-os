// node --import tsx --test scripts/seed-guide-copy.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { planSeed } from "./seed-guide-copy";

const ORIGINALS = "legalized-papers:stage-originals";
const NOTARY = "legalized-papers:stage-notary";

const paper = (code: string, extra: Record<string, unknown> = {}) => ({
  code,
  requirement: "required",
  config: { title: { en: code, mm: "" }, order: 1, minimumFiles: 1, ...extra },
  applicability: [],
});

function fixture() {
  return {
    revision: 11,
    tasks: [
      {
        key: "legalized-papers",
        steps: [
          {
            key: ORIGINALS,
            config: { phase: "originals-copies" },
            papers: [
              paper("your-nrc", {
                slots: ["front", "back"],
                guide: { samples: [], preparation: { en: "Staff text", mm: "" } },
              }),
              paper("mothers-nrc", { slots: ["front", "back"] }),
              paper("household-list"),
              paper("birth-certificate"),
            ],
          },
          { key: NOTARY, config: {}, papers: [paper("mothers-nrc", { slots: ["front", "back"] }), paper("household-list")] },
        ],
      },
      {
        key: "visa-application",
        steps: [
          { key: "visa-papers", config: {}, papers: [paper("admission"), paper("bank")] },
          { key: "embassy-submit", config: { attachment: "embassy-receipt" }, papers: [] },
        ],
      },
      {
        key: "arrival",
        steps: [
          {
            key: "before-flight",
            content: { title: { en: "Before you fly", mm: "" }, guidance: [{ en: "Passport with your visa", mm: "" }] },
            config: {},
            papers: [],
          },
        ],
      },
    ],
  };
}

const at = (tree: unknown, ...path: (string | number)[]) =>
  path.reduce<unknown>((node, key) => (node as Record<string | number, unknown>)[key], tree);

test("fills an empty paper preparation with English and Myanmar", () => {
  const { tree } = planSeed(fixture());
  assert.deepEqual(at(tree, "tasks", 0, "steps", 0, "papers", 2, "config", "guide"), {
    preparation: { en: "Include all pages.", mm: "စာမျက်နှာအားလုံး ထည့်ပါ။" },
  });
});

test("never overwrites staff text and leaves the input tree untouched", () => {
  const input = fixture();
  const before = JSON.stringify(input);
  const { tree, skipped } = planSeed(input);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(at(tree, "tasks", 0, "steps", 0, "papers", 0, "config", "guide", "preparation"), {
    en: "Staff text",
    mm: "",
  });
  assert.ok(skipped.some((s) => s.path.includes("your-nrc")));
});

test("the NRC text goes to front/back papers on the originals stage only", () => {
  const { tree } = planSeed(fixture());
  assert.equal(
    (at(tree, "tasks", 0, "steps", 0, "papers", 1, "config", "guide", "preparation") as { en: string }).en,
    "Photograph both sides on a flat table. All four corners must show.",
  );
  assert.equal(at(tree, "tasks", 0, "steps", 1, "papers", 0, "config", "guide"), undefined);
  assert.equal(at(tree, "tasks", 0, "steps", 1, "papers", 1, "config", "guide"), undefined);
  assert.equal(at(tree, "tasks", 0, "steps", 0, "papers", 3, "config", "guide"), undefined);
});

test("Myanmar that only repeats the English is stored empty", () => {
  const { tree } = planSeed(fixture());
  assert.deepEqual(at(tree, "tasks", 1, "steps", 0, "papers", 0, "config", "guide", "preparation"), {
    en: "Upload the Certificate of Admission your school gave you.",
    mm: "",
  });
});

test("the Embassy bring list becomes the step's preparation lines in order", () => {
  const { tree } = planSeed(fixture());
  assert.deepEqual(at(tree, "tasks", 1, "steps", 1, "config"), {
    attachment: "embassy-receipt",
    guide: {
      preparation: {
        en: "All visa papers · originals and copies\nPassport\nUSD 60 in cash for the fee",
        mm: "ဗီဇာစာရွက်စာတမ်းအားလုံး · မူရင်းနှင့် မိတ္တူများ\nနိုင်ငံကူးလက်မှတ်\nအခကြေးငွေအတွက် အမေရိကန်ဒေါ်လာ ၆၀ ငွေသား",
      },
    },
  });
});

test("appends the checked-bags line once; a second run adds nothing", () => {
  const first = planSeed(fixture());
  assert.deepEqual(at(first.tree, "tasks", 2, "steps", 0, "content", "guidance", 1), {
    en: "Never put original papers in checked bags",
    mm: "မူရင်းစာရွက်စာတမ်းများကို လက်ဆွဲအိတ်ထဲတွင် ထည့်ထားပါ။",
  });
  const second = planSeed(first.tree);
  assert.equal(second.added.length, 0);
  assert.equal(JSON.stringify(second.tree), JSON.stringify(first.tree));
});

test("lists targets missing from the tree as unmapped", () => {
  const { unmapped } = planSeed(fixture());
  const paths = unmapped.map((u) => u.target);
  assert.ok(paths.includes("visa-papers/fee"));
  assert.ok(paths.includes("tb-test"));
  assert.ok(paths.includes("bank-balance:upload/bank-certificate"));
});
