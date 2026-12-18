// Area 39 follow-up (user's call 2026-12-18, "Seed all copy"): moves the fixed app copy that
// meetta-v3 e57c126 removed from the mobile app into the Task templates DRAFT, as staff-editable
// guidance. Text recovered from meetta-v3 `e57c126^` (en.json, mm.json, areas/visa.*.json,
// areas/long-term.*.json). Korean is not seeded: template text holds en and mm only.
//
// Fills EMPTY fields only (never staff text), idempotent (a second run adds nothing), validates
// the whole tree with templateTreeSchema + withinLimits, and checks that every old value is kept.
//
// Dry run (default; one transaction that always rolls back; prints the planned fields):
//   node --env-file=.env.local --conditions=react-server --import tsx scripts/seed-guide-copy.ts
// Apply (creates the draft like the admin's Start draft, never publishes):
//   node --env-file=.env.local --conditions=react-server --import tsx scripts/seed-guide-copy.ts --apply
// Apply refuses when a draft already exists. The new draft row: revision NULL (a draft, as the
// admin's start() makes it), version from the id sequence, updated_by = the UAT_ADMIN_EMAIL
// staff user, tree = the latest published tree plus the seeded fields.
//
// Undo: Discard draft in Task templates (admin), or this guarded delete of that one row:
//   DELETE FROM task_template_revisions
//   WHERE revision IS NULL AND published_at IS NULL AND id = <id printed by --apply>;
// Never touches: published revisions, *_template tables, student copies, any field staff filled.
// Note: a dry run takes one value from the revisions id sequence (sequences don't roll back).
import { readFileSync } from "node:fs";

type Text = { en: string; mm: string };
type Obj = Record<string, unknown>;

/** Where one piece of removed copy lands. */
type Target =
  | { kind: "paper"; stepKey: string; code: string }
  /** Every paper of the step whose slots are exactly front + back (the bundled NRC text). */
  | { kind: "frontBackPapers"; stepKey: string }
  /** Visa `.default`: papers of the step with no specific text. */
  | { kind: "otherPapers"; stepKey: string }
  | { kind: "stepPreparation"; stepKey: string }
  | { kind: "guidanceLine"; stepKey: string };

type SeedItem = { source: string; target: Target; text: Text };

const ORIGINALS = "legalized-papers:stage-originals";
const BANK = "bank-balance:upload";
const VISA = "visa-papers";

/** Myanmar that only repeats the English counts as no Myanmar (the app shows English then anyway). */
const t = (en: string, mm: string): Text => ({ en, mm: mm === en ? "" : mm });

const visaPaper = (code: string, text: Text): SeedItem => ({
  source: `visaActive.paperDetails.${code}`,
  target: { kind: "paper", stepKey: VISA, code },
  text,
});

export const SEED_ITEMS: SeedItem[] = [
  {
    source: "documents.paperManager.guidance.nrcPreparation",
    target: { kind: "frontBackPapers", stepKey: ORIGINALS },
    text: t(
      "Photograph both sides on a flat table. All four corners must show.",
      "စားပွဲပြင်ညီပေါ်တွင် မှတ်ပုံတင်၏ နှစ်ဖက်စလုံးကို ဓာတ်ပုံရိုက်ပါ။ ထောင့်လေးထောင့်လုံး မြင်ရပါမည်။",
    ),
  },
  {
    source: "documents.paperManager.guidance.hints.household-list",
    target: { kind: "paper", stepKey: ORIGINALS, code: "household-list" },
    text: t("Include all pages.", "စာမျက်နှာအားလုံး ထည့်ပါ။"),
  },
  {
    source: "documents.paperManager.guidance.hints.family-relation-letter",
    target: { kind: "paper", stepKey: ORIGINALS, code: "family-relation-letter" },
    text: t("Get the letter from your ward office.", "ရပ်ကွက်ရုံးမှ ထောက်ခံစာ ရယူပါ။"),
  },
  {
    source: "documents.paperManager.guidance.hints.employment-letter",
    target: { kind: "paper", stepKey: ORIGINALS, code: "employment-letter" },
    text: t("Get the letter from his employer.", "ဖခင်၏ အလုပ်ရှင်ထံမှ ထောက်ခံစာ ရယူပါ။"),
  },
  {
    source: "task.bankBalanceDetail.paperHints.bank-certificate",
    target: { kind: "paper", stepKey: BANK, code: "bank-certificate" },
    text: t(
      "Ask your bank for the certificate about 1 week before you hand it in. It shows the account name, the balance and the date.",
      "ဘဏ်ထောက်ခံစာကို မတင်သွင်းမီ ၁ ပတ်ခန့်အလိုတွင် ဘဏ်မှ တောင်းပါ။ စာရင်းပိုင်ရှင်အမည်၊ လက်ကျန်ငွေနှင့် ရက်စွဲ ပါရမည်။",
    ),
  },
  {
    source: "task.bankBalanceDetail.paperHints.bank-statement",
    target: { kind: "paper", stepKey: BANK, code: "bank-statement" },
    text: t("Every page of the statement from your bank.", "ဘဏ်မှ ရရှိသော ငွေစာရင်းရှင်းတမ်း၏ စာမျက်နှာအားလုံး။"),
  },
  {
    source: "task.bankBalanceDetail.paperHints.parent-support",
    target: { kind: "paper", stepKey: BANK, code: "parent-support" },
    text: t(
      "Your parent’s business licence, tax papers or other proof of a job or assets.",
      "မိဘ၏ လုပ်ငန်းလိုင်စင်၊ အခွန်စာရွက် သို့မဟုတ် အလုပ်၊ ပိုင်ဆိုင်မှု အထောက်အထား။",
    ),
  },
  visaPaper("form", t("Prepare your visa application form and photo for review.", "ဗီဇာလျှောက်လွှာနှင့် ဓာတ်ပုံကို စစ်ဆေးရန် ပြင်ဆင်ပါ။")),
  visaPaper("admission", t("Upload the Certificate of Admission your school gave you.", "Upload the Certificate of Admission your school gave you.")),
  visaPaper("tuition", t("Upload your tuition invoice and payment receipt.", "Upload your tuition invoice and payment receipt.")),
  visaPaper("plan", t("Upload your study plan.", "Upload your study plan.")),
  visaPaper("passport", t("Upload a color copy of your passport photo page.", "Upload a color copy of your passport photo page.")),
  visaPaper("school", t("Upload your notarized school papers.", "Upload your notarized school papers.")),
  visaPaper("identity", t("Upload your NRC and household list.", "Upload your NRC and household list.")),
  visaPaper(
    "bank",
    t(
      "Add a bank certificate with a new issue date for your visa application.",
      "ဗီဇာလျှောက်လွှာအတွက် ထုတ်ပေးသည့်ရက်စွဲအသစ်ပါသော ဘဏ်ထောက်ခံစာကို ထည့်ပါ။",
    ),
  ),
  visaPaper(
    "bank-statement",
    t(
      "Prepare every page of the bank statement for your visa application.",
      "ဗီဇာလျှောက်လွှာအတွက် ဘဏ်ငွေစာရင်းရှင်းတမ်း စာမျက်နှာအားလုံးကို ပြင်ဆင်ပါ။",
    ),
  ),
  visaPaper("tb", t("Upload your TB certificate and keep the original with your visa papers.", "Upload your TB certificate and keep the original with your visa papers.")),
  visaPaper("topik", t("Upload your TOPIK certificate.", "Upload your TOPIK certificate.")),
  visaPaper(
    "fee",
    t(
      "Prepare the USD 60 application fee for your Embassy appointment.",
      "သံရုံးချိန်းဆိုရက်အတွက် လျှောက်လွှာကြေး အမေရိကန်ဒေါ်လာ ၆၀ ကို ပြင်ဆင်ပါ။",
    ),
  ),
  {
    source: "visaActive.paperDetails.default",
    target: { kind: "otherPapers", stepKey: VISA },
    text: t("Upload every page of this paper for Meetta to check.", "Upload every page of this paper for Meetta to check."),
  },
  {
    source: "visaActive.bringPapers + visaActive.papers.passport + visaActive.feeCash",
    target: { kind: "stepPreparation", stepKey: "embassy-submit" },
    text: t(
      "All visa papers · originals and copies\nPassport\nUSD 60 in cash for the fee",
      "ဗီဇာစာရွက်စာတမ်းအားလုံး · မူရင်းနှင့် မိတ္တူများ\nနိုင်ငံကူးလက်မှတ်\nအခကြေးငွေအတွက် အမေရိကန်ဒေါ်လာ ၆၀ ငွေသား",
    ),
  },
  {
    source: "visaActive.bringItems.nrc/passport/photos",
    target: { kind: "stepPreparation", stepKey: "tb-test" },
    text: t(
      "NRC · original + color copy\nPassport · original + color copy\n5 photos · 3.5 × 4.5 cm",
      "မှတ်ပုံတင် · မူရင်းနှင့် ရောင်စုံမိတ္တူ\nနိုင်ငံကူးလက်မှတ် · မူရင်းနှင့် ရောင်စုံမိတ္တူ\nဓာတ်ပုံ ၅ ပုံ · ၃.၅ × ၄.၅ စင်တီမီတာ",
    ),
  },
  {
    source: "arrivalFlow.guidance.items.checkedBags",
    target: { kind: "guidanceLine", stepKey: "before-flight" },
    text: t("Never put original papers in checked bags", "မူရင်းစာရွက်စာတမ်းများကို လက်ဆွဲအိတ်ထဲတွင် ထည့်ထားပါ။"),
  },
];

export type Planned = { path: string; source: string; en: string; mm: string };
export type Plan = {
  tree: Obj;
  added: Planned[];
  /** Fields that already hold text (kept as they are). */
  skipped: { path: string; source: string }[];
  /** Targets the tree doesn't have. */
  unmapped: { target: string; source: string }[];
};

const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): Obj[] => (Array.isArray(value) ? value.filter(isObj) : []);
const hasText = (value: unknown) => isObj(value) && typeof value.en === "string" && value.en.trim() !== "";
const child = (parent: Obj, key: string): Obj => {
  if (!isObj(parent[key])) parent[key] = {};
  return parent[key] as Obj;
};

/** The planned tree (a deep copy; `input` is never changed) and what it adds. */
export function planSeed(input: unknown, items: readonly SeedItem[] = SEED_ITEMS): Plan {
  const tree = JSON.parse(JSON.stringify(input)) as Obj;
  const plan: Plan = { tree, added: [], skipped: [], unmapped: [] };
  const steps = new Map<string, { step: Obj; path: string }>();
  list(tree.tasks).forEach((task, ti) =>
    list(task.steps).forEach((step, si) => {
      if (typeof step.key === "string") steps.set(step.key, { step, path: `tasks[${ti}].steps[${si}]` });
    }),
  );
  const papersOf = (step: Obj) =>
    list(step.papers).map((paper, pi) => ({ paper, code: String(paper.code), index: pi }));
  const specificCodes = new Set(
    items.flatMap((item) => (item.target.kind === "paper" ? [`${item.target.stepKey}/${item.target.code}`] : [])),
  );

  const fillPreparation = (config: Obj, path: string, item: SeedItem) => {
    const guide = isObj(config.guide) ? config.guide : undefined;
    if (hasText(guide?.preparation)) return plan.skipped.push({ path, source: item.source });
    child(config, "guide").preparation = { ...item.text };
    plan.added.push({ path, source: item.source, ...item.text });
  };
  const fillPaper = (stepKey: string, stepPath: string, paper: { paper: Obj; code: string; index: number }, item: SeedItem) =>
    fillPreparation(
      child(paper.paper, "config"),
      `${stepPath}.papers[${paper.index}] (${stepKey}/${paper.code}).config.guide.preparation`,
      item,
    );

  for (const item of items) {
    const { target } = item;
    const found = steps.get(target.stepKey);
    const label = target.kind === "paper" ? `${target.stepKey}/${target.code}` : target.stepKey;
    if (!found) {
      plan.unmapped.push({ target: label, source: item.source });
      continue;
    }
    const { step, path } = found;
    if (target.kind === "paper") {
      const paper = papersOf(step).find((p) => p.code === target.code);
      if (!paper) plan.unmapped.push({ target: label, source: item.source });
      else fillPaper(target.stepKey, path, paper, item);
    } else if (target.kind === "frontBackPapers" || target.kind === "otherPapers") {
      const matches = papersOf(step).filter((p) => {
        if (target.kind === "otherPapers") return !specificCodes.has(`${target.stepKey}/${p.code}`);
        const slots = isObj(p.paper.config) ? p.paper.config.slots : undefined;
        return Array.isArray(slots) && slots.join() === "front,back";
      });
      if (!matches.length) plan.unmapped.push({ target: `${label} (no matching paper)`, source: item.source });
      for (const paper of matches) fillPaper(target.stepKey, path, paper, item);
    } else if (target.kind === "stepPreparation") {
      fillPreparation(child(step, "config"), `${path} (${target.stepKey}).config.guide.preparation`, item);
    } else {
      const content = child(step, "content");
      const lines = Array.isArray(content.guidance) ? content.guidance : (content.guidance = []);
      const same = (line: unknown) =>
        isObj(line) && String(line.en).trim().toLowerCase() === item.text.en.trim().toLowerCase();
      const linePath = `${path} (${target.stepKey}).content.guidance[${lines.length}]`;
      if (lines.some(same)) plan.skipped.push({ path: linePath, source: item.source });
      else {
        lines.push({ ...item.text });
        plan.added.push({ path: linePath, source: item.source, ...item.text });
      }
    }
  }
  return plan;
}

/** Paths of every leaf value in `before` that `after` lost or changed (empty = all kept). */
export function changedLeaves(before: unknown, after: unknown, path = ""): string[] {
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) return [path];
    return before.flatMap((v, i) => changedLeaves(v, after[i], `${path}[${i}]`));
  }
  if (isObj(before)) {
    if (!isObj(after)) return [path];
    return Object.keys(before).flatMap((k) => changedLeaves(before[k], after[k], `${path}.${k}`));
  }
  return before === after ? [] : [path];
}

class DryRunRollback extends Error {}

async function main() {
  const apply = process.argv.includes("--apply");
  // The dry-run path must never hold a commit statement (memory rule: SQL dry runs never COMMIT).
  if (/\bCOMMIT\b/.test(readFileSync(new URL(import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "")))
    throw new Error("refusing: the script text holds a commit statement");
  const { db } = await import("../src/lib/server/db");
  const { templateTreeSchema, withinLimits } = await import("../src/features/task-templates/tree-schema");
  const adminEmail = process.env.UAT_ADMIN_EMAIL;
  if (!adminEmail) throw new Error("UAT_ADMIN_EMAIL is empty: stop and tell the lead");

  try {
    await db.$transaction(
      async (tx) => {
        const drafts = await tx.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM task_template_revisions WHERE revision IS NULL`;
        if (Number(drafts[0]?.n) > 0) throw new Error("refusing: a draft already exists (Discard or publish it first)");
        const staff = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM users WHERE email = ${adminEmail} AND role IN ('admin', 'super_admin')`;
        const userId = staff[0]?.id;
        if (userId === undefined) throw new Error("refusing: the UAT_ADMIN login is not a staff user");
        const [source] = await tx.$queryRaw<{ revision: number; tree: unknown }[]>`
          SELECT revision, tree FROM task_template_revisions
          WHERE revision = (SELECT max(revision) FROM task_template_revisions)`;
        if (!source) throw new Error("nothing published");

        const plan = planSeed(source.tree);
        const checked = templateTreeSchema.safeParse(plan.tree);
        if (!checked.success) throw new Error(`planned tree is INVALID: ${checked.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
        if (!withinLimits(checked.data)) throw new Error("planned tree is TOO_LARGE");
        const lost = changedLeaves(source.tree, plan.tree);
        if (lost.length) throw new Error(`planned tree changes existing values: ${lost.join(", ")}`);
        if (planSeed(plan.tree).added.length) throw new Error("not idempotent: a second run would add more");

        console.log(`${apply ? "APPLY" : "DRY RUN"} from published revision ${source.revision} (staff user id ${userId})`);
        console.log(`\nAdded (${plan.added.length}):`);
        for (const a of plan.added) console.log(`  ${a.path}\n    source: ${a.source}\n    en: ${JSON.stringify(a.en)}\n    mm: ${JSON.stringify(a.mm)}`);
        console.log(`\nKept, already filled by staff (${plan.skipped.length}):`);
        for (const s of plan.skipped) console.log(`  ${s.path}  <- ${s.source}`);
        console.log(`\nUnmapped (${plan.unmapped.length}):`);
        for (const u of plan.unmapped) console.log(`  ${u.target}  <- ${u.source}`);

        if (plan.added.length === 0) throw new Error("nothing to add");
        // As the admin's start(): the one-draft unique index turns a racing second draft into no row.
        const inserted = await tx.$queryRaw<{ id: bigint; version: number; tree: unknown }[]>`
          INSERT INTO task_template_revisions (tree, updated_by, version)
          VALUES (${JSON.stringify(plan.tree)}::text::jsonb, ${userId}::int,
            nextval(pg_get_serial_sequence('task_template_revisions', 'id'))::int)
          ON CONFLICT DO NOTHING
          RETURNING id, version, tree`;
        const row = inserted[0];
        if (!row) throw new Error("refusing: a draft appeared meanwhile");
        const stored = changedLeaves(plan.tree, row.tree).concat(changedLeaves(row.tree, plan.tree));
        if (stored.length) throw new Error(`stored draft differs from the plan: ${stored.join(", ")}`);
        console.log(`\nDraft row ${apply ? "created" : "written and rolled back"}: id ${row.id}, version ${row.version}, revision NULL`);
        if (!apply) throw new DryRunRollback();
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
  } catch (error) {
    if (!(error instanceof DryRunRollback)) throw error;
    const after = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM task_template_revisions WHERE revision IS NULL`;
    console.log(`Rolled back. Drafts in the database now: ${after[0]?.n}`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1]?.endsWith("seed-guide-copy.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "failed");
    process.exitCode = 1;
  });
}
