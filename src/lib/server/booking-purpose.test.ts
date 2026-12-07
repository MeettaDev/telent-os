import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

// Guard (09.0, Security B2): booking holds consultations and interview practice. Every booking read
// or update in src/** (generated code and tests aside) names `purpose`, filtering to one purpose or
// to both on purpose, so a practice never counts as a consultation by accident.
//
// Scope of one read: SQL `FROM booking` / `JOIN booking` / `UPDATE booking` up to the end of its
// own (sub)query (the closing parenthesis, the next booking source, or the end of the enclosing
// template literal); a `sql\`booking b\`` source passed to a select helper: the rest of the
// enclosing template; a Prisma call `db.booking.find*|count|aggregate|groupBy|update*(...)`: its
// arguments.

const SQL_SOURCE = /\b(?:FROM|JOIN|UPDATE)\s+booking\b/g;
const FRAGMENT_SOURCE = /sql`booking b`/g;
const PRISMA_CALL = /\b\w+\.booking\.(?:find\w*|count|aggregate|groupBy|update\w*)\s*\(/g;
const NAMES_PURPOSE = /purpose|ANY_PURPOSE/;

/** Spans [start, end) of the outermost template literals (nested `${ sql`...` }` included). */
function templateSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  // Stack of contexts: "t" inside a template's text, "e" inside a `${ }` expression (with brace depth).
  const stack: { kind: "t" | "e"; braces: number }[] = [];
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const top = stack.at(-1);
    if (top?.kind === "t") {
      if (c === "\\") i++;
      else if (c === "`") {
        stack.pop();
        if (stack.length === 0) spans.push([start, i + 1]);
      } else if (c === "$" && text[i + 1] === "{") {
        stack.push({ kind: "e", braces: 0 });
        i++;
      }
      continue;
    }
    // Code (top level or inside `${ }`): skip strings and comments, track templates and braces.
    if (c === "/" && text[i + 1] === "/") i = text.indexOf("\n", i) === -1 ? text.length : text.indexOf("\n", i);
    else if (c === "/" && text[i + 1] === "*") i = text.indexOf("*/", i + 2) + 1;
    else if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "`") {
      if (stack.length === 0) start = i;
      stack.push({ kind: "t", braces: 0 });
    } else if (top?.kind === "e" && c === "{") top.braces++;
    else if (top?.kind === "e" && c === "}") {
      if (top.braces === 0) stack.pop();
      else top.braces--;
    }
  }
  return spans;
}

/** From `at`, the text of the (sub)query it opens: up to its closing parenthesis or `stop`. */
function queryWindow(text: string, at: number, stop: number) {
  let depth = 0;
  for (let i = at; i < stop; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && --depth < 0) return text.slice(at, i);
  }
  return text.slice(at, stop);
}

/** Booking reads in `text` that don't name purpose, as 1-based line numbers. */
export function unfilteredBookingReads(text: string): number[] {
  const lineOf = (at: number) => text.slice(0, at).split("\n").length;
  const missing: number[] = [];
  for (const [start, end] of templateSpans(text)) {
    const body = text.slice(start, end);
    const sources = [...body.matchAll(SQL_SOURCE)].map((m) => m.index);
    sources.forEach((at, i) => {
      if (!NAMES_PURPOSE.test(queryWindow(body, at, sources[i + 1] ?? body.length)))
        missing.push(lineOf(start + at));
    });
    for (const m of body.matchAll(FRAGMENT_SOURCE))
      if (!NAMES_PURPOSE.test(body.slice(m.index))) missing.push(lineOf(start + m.index));
  }
  for (const m of text.matchAll(PRISMA_CALL)) {
    const open = m.index + m[0].length - 1;
    if (!NAMES_PURPOSE.test(queryWindow(text, open + 1, text.length))) missing.push(lineOf(m.index));
  }
  return [...new Set(missing)].sort((a, b) => a - b);
}

const root = join(import.meta.dirname, "..", "..");
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "generated" || e.name === "node_modules" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

test("the checker: an unfiltered read beside a filtered one in one template, and a bare Prisma count, are caught", () => {
  const sample = [
    "const a = sql`SELECT 1 FROM booking b WHERE b.status = 'completed'",
    "  UNION ALL SELECT 1 FROM booking b WHERE b.purpose = 'consultation'`;",
    "const n = db.booking.count({});",
    "const ok = db.booking.findMany({ where: { purpose: 'consultation' } });",
    "const sub = sql`SELECT EXISTS (SELECT 1 FROM booking b WHERE b.id = x) AND purpose_of_other = 1`;",
    "const up = sql`UPDATE booking SET status = 'no_show' WHERE id = ${id}`;",
    "const frag = sql`${select(sql`booking b`)} WHERE b.id = ${id}`;",
    "const fine = sql`${select(sql`booking b`)} WHERE b.id = ${id} AND ${ANY_PURPOSE}`;",
  ].join("\n");
  assert.deepEqual(unfilteredBookingReads(sample), [1, 3, 5, 6, 7]);
});

test("every booking read and update in src/** names purpose", () => {
  const files = sourceFiles(root);
  assert.ok(files.length > 100, "src scan found too few files");
  const missing = files.flatMap((file) =>
    unfilteredBookingReads(readFileSync(file, "utf8")).map((line) => `${relative(root, file)}:${line}`),
  );
  assert.deepEqual(missing, []);
});
