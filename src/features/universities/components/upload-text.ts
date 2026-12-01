import type { Dictionary } from "@/common/i18n/dictionaries";
import { fill } from "../history";
import type { ImportColumnKey } from "../import/columns";
import type {
  ImportFileError,
  ImportIssue,
  ImportIssueCode,
  ImportWarning,
} from "../import/types";

type Import = Dictionary["universityWorkspace"]["import"];

// Every code the server can send has a message; a missing dictionary key breaks the typecheck.
type FailureKey = ImportFileError | "NAME_EXISTS" | "WRITE_FAILED" | "generic";
type IssueKey = ImportIssueCode | ImportWarning["code"];

/** Message for a failed action (a whole-file problem or a write problem). */
export function failureText(
  imp: Import,
  result: { error: string; missing?: ImportColumnKey[]; name?: string },
): string {
  const failures: Record<string, string> = imp.failures satisfies Record<
    FailureKey,
    string
  >;
  const names: Record<string, string> = imp.columns;
  return fill(failures[result.error] ?? imp.failures.generic, {
    fields: (result.missing ?? []).map((key) => names[key]).join(", "),
    name: result.name ?? "",
  });
}

/** One row problem or warning in words. A missing value gets a variant without the quoted value. */
export function issueText(
  imp: Import,
  issue: ImportIssue | ImportWarning,
): string {
  const issues: Record<string, string> = imp.issues satisfies Record<
    IssueKey,
    string
  >;
  const names: Record<string, string> = imp.columns;
  const value = ("value" in issue ? (issue.value ?? "") : "").trim();
  const limit =
    "limit" in issue && typeof issue.limit === "number" ? issue.limit : null;
  const column = issue.column ? names[issue.column] : "";
  const key =
    issue.code === "INVALID_VALUE" && limit !== null
      ? "INVALID_VALUE_LIMIT"
      : value || !(issue.code + "_NO_VALUE" in issues)
        ? issue.code
        : issue.code + "_NO_VALUE";
  let text = fill(issues[key] ?? imp.failures.generic, {
    row: String(issue.row),
    column,
    value,
    limit: String(limit ?? ""),
  });
  if ("hint" in issue && issue.code === "UNKNOWN_FIELD" && issue.hint)
    text += " " + fill(imp.issues.didYouMean, { hint: issue.hint });
  if (issue.code === "INVALID_VALUE" && issue.column === "deadline")
    text += " " + imp.issues.deadlineHint;
  return text;
}
