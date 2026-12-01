import assert from "node:assert/strict";
import { test } from "node:test";
import { exportResponse, importTemplateResponse } from "./download-routes";
import type { ExportUniversity } from "./export-rows";
import { readImportFile } from "./sheet-io";

const staff = async () => ({ userId: 1 });
const nobody = async () => null;
const params = (format: string) =>
  new URLSearchParams(format ? { format } : {});

const program = (name: string): ExportUniversity["programs"][number] => ({
  name,
  routeId: "care",
  visa: "D-2-1",
  degree: "associate",
  departments: ["Nursing", "Elderly Care"],
  fields: ["care", "nurse"],
  topikRequirement: "-3 levels",
  minTopik: 2,
  bankProofKrw: 10000000,
  tuitionKrw: null,
  applicationFeeKrw: null,
  deadline: "2027-01-15",
  rounds: null,
  selection: null,
  length: null,
  seats: 30,
  source: null,
  note: null,
});
const catalog: ExportUniversity[] = [
  {
    name: "=HYPERLINK(1)",
    nameKo: "한빛대학교",
    city: "Gwangju",
    region: "regional",
    ownership: null,
    regionalVisa: true,
    programs: [program("A"), program("B")],
  },
  {
    name: "Empty College",
    nameKo: null,
    city: null,
    region: "capital",
    ownership: null,
    regionalVisa: false,
    programs: [],
  },
];
const now = () => new Date("2026-12-01T20:00:00.000Z"); // 2 Dec in Myanmar

test("both routes answer 401 JSON before reading anything for signed-out or non-staff callers", async () => {
  let reads = 0;
  for (const response of [
    await importTemplateResponse(params("csv"), {
      getStaff: nobody,
      visaCodes: async () => (reads++, []),
    }),
    await exportResponse(params("csv"), {
      getStaff: nobody,
      readCatalog: async () => (reads++, []),
      now,
    }),
  ]) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  assert.equal(reads, 0);
});

test("a missing or unknown format is a 400", async () => {
  for (const format of ["", "xls", "CSV"]) {
    const template = await importTemplateResponse(params(format), {
      getStaff: staff,
      visaCodes: async () => [],
    });
    const exported = await exportResponse(params(format), {
      getStaff: staff,
      readCatalog: async () => [],
      now,
    });
    assert.equal(template.status, 400, format);
    assert.equal(exported.status, 400, format);
    assert.deepEqual(await exported.json(), { error: "invalid_format" });
  }
});

test("export csv: BOM, one row per live program plus one per university with none, formulas prefixed in the file", async () => {
  const response = await exportResponse(params("csv"), {
    getStaff: staff,
    readCatalog: async () => catalog,
    now,
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Content-Type"), "text/csv; charset=utf-8");
  assert.equal(
    response.headers.get("Content-Disposition"),
    'attachment; filename="meetta-universities-2026-12-02.csv"',
  );
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  // The file itself holds the prefix; the reader drops it again.
  assert.match(new TextDecoder().decode(bytes), /\n'=HYPERLINK\(1\),/);
  assert.match(new TextDecoder().decode(bytes), /,'-3 levels,/);
  const read = await readImportFile("x.csv", bytes);
  assert.ok(read.ok);
  assert.equal(read.sheet.rows.length, 3);
  const [first, , empty] = read.sheet.rows.map((row) => row.cells);
  assert.equal(first[0], "=HYPERLINK(1)");
  assert.equal(first[1], "한빛대학교");
  assert.equal(first[5], "yes");
  assert.equal(first[10], "Nursing; Elderly Care");
  assert.equal(first[12], "-3 levels");
  assert.equal(first[14], "10000000");
  assert.deepEqual(empty.slice(0, 7), [
    "Empty College",
    "",
    "",
    "capital",
    "",
    "no",
    "",
  ]);
});

test("export xlsx reads back the same rows (no prefix); json keeps arrays and raw text", async () => {
  const xlsx = await exportResponse(params("xlsx"), {
    getStaff: staff,
    readCatalog: async () => catalog,
    now,
  });
  assert.equal(
    xlsx.headers.get("Content-Type"),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  const read = await readImportFile(
    "x.xlsx",
    new Uint8Array(await xlsx.arrayBuffer()),
  );
  assert.ok(read.ok);
  assert.equal(read.sheet.rows.length, 3);
  // xlsx string cells never run as formulas: no prefix written.
  assert.equal(read.sheet.rows[0].cells[0], "=HYPERLINK(1)");

  const json = await exportResponse(params("json"), {
    getStaff: staff,
    readCatalog: async () => catalog,
    now,
  });
  assert.equal(
    json.headers.get("Content-Disposition"),
    'attachment; filename="meetta-universities-2026-12-02.json"',
  );
  const rows = await json.json();
  assert.equal(rows.length, 3);
  assert.equal(rows[0]["University name"], "=HYPERLINK(1)");
  assert.deepEqual(rows[0].Departments, ["Nursing", "Elderly Care"]);
  assert.deepEqual(rows[2].Departments, []);
});

test("template: the two example rows in each format, with a live visa code", async () => {
  for (const format of ["csv", "xlsx", "json"] as const) {
    const response = await importTemplateResponse(params(format), {
      getStaff: staff,
      visaCodes: async () => ["D-2-1", "D-4-1"],
    });
    assert.equal(
      response.headers.get("Content-Disposition"),
      `attachment; filename="example.${format}"`,
    );
    const read = await readImportFile(
      `x.${format}`,
      new Uint8Array(await response.arrayBuffer()),
    );
    assert.ok(read.ok, format);
    assert.deepEqual(
      read.sheet.rows.map((row) => row.cells[0]),
      ["Hanbit University", "Daeyang Polytechnic College"],
    );
    assert.equal(read.sheet.headers.length, 24);
  }
  // D-2-1 gone from the table: the example uses the first live code instead.
  const swapped = await importTemplateResponse(params("json"), {
    getStaff: staff,
    visaCodes: async () => ["D-4-1"],
  });
  assert.equal((await swapped.json())[0].Visa, "D-4-1");
});

test("with a real session: a student is refused by both routes, an admin gets the file", async () => {
  const { createTestAuth, insertUser, signIn } =
    await import("@/lib/server/auth-test-utils");
  const t = await createTestAuth();
  const { createStaffGuards } = await import("@/lib/server/staff");
  let headers = new Headers();
  const { getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers }),
  );
  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
  headers = await signIn(t.auth, "admin@meetta.test", "correct-horse");
  const user = t.store.user.find((u) => u.email === "admin@meetta.test");
  assert.ok(user);
  // Students cannot sign in to the admin; a session whose user became a student is the case left.
  for (const role of ["admin", "student"]) {
    user.role = role;
    const template = await importTemplateResponse(params("csv"), {
      getStaff,
      visaCodes: async () => ["D-2-1"],
    });
    const exported = await exportResponse(params("csv"), {
      getStaff,
      readCatalog: async () => catalog,
      now,
    });
    assert.equal(template.status, role === "admin" ? 200 : 401, role);
    assert.equal(exported.status, role === "admin" ? 200 : 401, role);
  }
});
