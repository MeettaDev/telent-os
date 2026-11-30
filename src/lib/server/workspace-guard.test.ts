import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import test from "node:test";

// RSC navigations can render a page or nested layout without re-running the (workspace) layout,
// so each server page and layout must call the guard itself. This fails when a new one forgets.
const root = join(process.cwd(), "src/app/(workspace)");
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => join(root, file));
const guarded = (source: string) =>
  /from "@\/lib\/server\/staff"/.test(source) && /await require(Staff|SuperAdmin)\(\)/.test(source);
// A client layout cannot read server data itself; its server calls carry their own guards.
const isClient = (source: string) => /^["']use client["']/.test(source.trimStart());

test("every (workspace) page awaits requireStaff or requireSuperAdmin", () => {
  const pages = files.filter((file) => file.endsWith("page.tsx"));
  assert.ok(pages.length > 0);
  assert.deepEqual(pages.filter((file) => !guarded(readFileSync(file, "utf8"))), []);
});

test("every server layout under (workspace) awaits requireStaff or requireSuperAdmin", () => {
  const layouts = files.filter((file) => file.endsWith("layout.tsx"));
  assert.ok(layouts.length > 0);
  const unguarded = layouts.filter((file) => {
    const source = readFileSync(file, "utf8");
    return !isClient(source) && !guarded(source);
  });
  assert.deepEqual(unguarded, []);
});

test("every page under (workspace)/staffs is for super admins only", () => {
  const staffPages = files.filter((file) => file.startsWith(join(root, "staffs") + sep) && file.endsWith("page.tsx"));
  assert.ok(staffPages.length > 0);
  assert.deepEqual(staffPages.filter((file) => !/await requireSuperAdmin\(\)/.test(readFileSync(file, "utf8"))), []);
});
