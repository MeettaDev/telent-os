// Runs after `prisma db pull`. Introspection reads five composite foreign keys as one-to-one
// and writes a schema `prisma generate` rejects (P1012). meetta-v3 models them as one-to-many;
// these edits make the back-relations lists to match. Fails loudly if the pulled text changes.
import { readFileSync, writeFileSync } from "node:fs";

const path = "prisma/schema.prisma";
// [model, back-relation field, related model]: `field Related?` becomes `field Related[]`.
const edits = [
  ["booking", "student_plans", "student_plans"],
  ["student_checklists", "student_journeys_student_journeys_active_checklist_id_idTostudent_checklists", "student_journeys"],
  ["student_checklists", "student_journeys_student_journeys_previous_checklist_id_idTostudent_checklists", "student_journeys"],
  ["submission_file", "submission_file_paper", "submission_file_paper"],
  ["topik_past_exam_files", "topik_past_exams", "topik_past_exams"],
] as const;

let schema = readFileSync(path, "utf8");
const pending = edits.filter(([model, field, related]) => blockOf(model)?.match(fieldLine(field, related, "?")));
// All already lists: the pull wrote nothing new, so it failed (connection or pull error above).
if (pending.length === 0 && edits.every(([model, field, related]) => blockOf(model)?.match(fieldLine(field, related, "[]")))) {
  console.error("fix-pulled-schema: schema unchanged. Did `prisma db pull` fail above (connection or pull error)?");
  process.exit(1);
}
for (const [model, field, related] of edits) {
  const block = blockOf(model);
  if (!block?.match(fieldLine(field, related, "?"))) {
    console.error(`fix-pulled-schema: \`${model}.${field} ${related}?\` not found. Check the pull by hand.`);
    process.exit(1);
  }
  schema = schema.replace(block, block.replace(fieldLine(field, related, "?"), "$1[]"));
}
writeFileSync(path, schema);
console.log(`fix-pulled-schema: applied ${edits.length} back-relation edits.`);

function blockOf(model: string) {
  return schema.match(new RegExp(`^model ${model} \\{[^}]*^\\}`, "m"))?.[0];
}

function fieldLine(field: string, related: string, suffix: "?" | "[]") {
  return new RegExp(`^(  ${field}\\s+${related})${suffix === "?" ? "\\?" : "\\[\\]"}(?=\\s)`, "m");
}
