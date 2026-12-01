import assert from "node:assert/strict";
import { test } from "node:test";
import { readImportFile, writeCsv, writeXlsx } from "./sheet-io";
import { IMPORT_MAX_ROWS } from "./types";

const utf8 = (text: string) => new TextEncoder().encode(text);

test("csv: BOM, quoted commas and new lines, Korean, blank rows skipped, sheet row numbers kept", async () => {
  const csv =
    '\uFEFFUniversity name,Korean name,Rounds,Deadline\r\nHanbit,한빛대학교,"1st, 2nd\nlate",2027-01-15\r\n,,,\r\n"Daeyang ""Poly""",대양,,007\r\n';
  assert.deepEqual(await readImportFile("unis.CSV", utf8(csv)), {
    ok: true,
    sheet: {
      headers: ["University name", "Korean name", "Rounds", "Deadline"],
      rows: [
        {
          row: 2,
          cells: ["Hanbit", "한빛대학교", "1st, 2nd\nlate", "2027-01-15"],
        },
        { row: 4, cells: ['Daeyang "Poly"', "대양", "", "007"] },
      ],
    },
  });
});

test("xlsx round trip: what writeXlsx writes, readImportFile reads (numbers as text, dates as YYYY-MM-DD, an export's ' dropped)", async () => {
  const bytes = await writeXlsx([
    ["University name", "Seats", "Deadline", "Note"],
    ["한빛대학교", 30, "2027-01-15", "'=x"],
  ]);
  assert.deepEqual(await readImportFile("a.xlsx", bytes), {
    ok: true,
    sheet: {
      headers: ["University name", "Seats", "Deadline", "Note"],
      rows: [{ row: 2, cells: ["한빛대학교", "30", "2027-01-15", "=x"] }],
    },
  });
});

test("xlsx: a real date cell reads as its calendar day", async () => {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Universities");
  sheet.addRow(["Deadline"]);
  sheet.addRow([new Date(Date.UTC(2027, 0, 15))]);
  const bytes = new Uint8Array(await book.xlsx.writeBuffer());
  const read = await readImportFile("a.xlsx", bytes);
  assert.ok(read.ok);
  assert.deepEqual(read.sheet.rows, [{ row: 2, cells: ["2027-01-15"] }]);
});

test("json: an array of objects; keys become columns in first-seen order, arrays stay lists", async () => {
  const json = JSON.stringify([
    { "University name": "Hanbit", Departments: ["A", "B"], Seats: 30 },
    { "University name": "Daeyang", "Regional visa": true, Note: null },
  ]);
  assert.deepEqual(await readImportFile("x.json", utf8(json)), {
    ok: true,
    sheet: {
      headers: [
        "University name",
        "Departments",
        "Seats",
        "Regional visa",
        "Note",
      ],
      rows: [
        { row: 1, cells: ["Hanbit", ["A", "B"], "30", "", ""] },
        { row: 2, cells: ["Daeyang", "", "", "true", ""] },
      ],
    },
  });
});

test("rejects other types, unreadable files, JSON that is not an array of objects, and empty files", async () => {
  assert.deepEqual(await readImportFile("a.xls", utf8("x")), {
    ok: false,
    error: "FILE_TYPE",
  });
  assert.deepEqual(await readImportFile("a.json", utf8("{bad")), {
    ok: false,
    error: "FILE_UNREADABLE",
  });
  assert.deepEqual(await readImportFile("a.xlsx", utf8("not a zip")), {
    ok: false,
    error: "FILE_UNREADABLE",
  });
  for (const json of ['{"a":1}', "[1,2]", '[{"a":{"b":1}}]', "[[1]]"])
    assert.deepEqual(
      await readImportFile("a.json", utf8(json)),
      { ok: false, error: "JSON_NOT_ARRAY" },
      json,
    );
  assert.deepEqual(await readImportFile("a.json", utf8("[]")), {
    ok: false,
    error: "EMPTY_FILE",
  });
  assert.deepEqual(await readImportFile("a.csv", utf8("University name\n")), {
    ok: false,
    error: "EMPTY_FILE",
  });
  assert.deepEqual(await readImportFile("a.csv", utf8("")), {
    ok: false,
    error: "EMPTY_FILE",
  });
});

test("writeCsv starts with a UTF-8 BOM and quotes commas, quotes and new lines", async () => {
  const bytes = await writeCsv([
    ["University name", "Rounds"],
    ["한빛", 'a, "b"\nc'],
  ]);
  assert.equal(
    new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
    '\uFEFFUniversity name,Rounds\n한빛,"a, ""b""\nc"',
  );
  const read = await readImportFile("x.csv", bytes);
  assert.ok(read.ok);
  assert.deepEqual(read.sheet.rows[0].cells, ["한빛", 'a, "b"\nc']);
});

// ---- hostile files (security B1): each is refused quickly without the server's memory growing ----

async function xlsxOf(fill: (sheet: import("exceljs").Worksheet) => void) {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  fill(book.addWorksheet("U"));
  return new Uint8Array(await book.xlsx.writeBuffer());
}

async function refusedFast(name: string, bytes: Uint8Array, error: string) {
  global.gc?.();
  const rss = process.memoryUsage().rss;
  const started = Date.now();
  assert.deepEqual(
    await readImportFile(name, bytes),
    { ok: false, error },
    name,
  );
  const ms = Date.now() - started;
  const grewMb = (process.memoryUsage().rss - rss) / 1e6;
  // Typically 0.2–1 s; the bound leaves room for a loaded test machine (the child's own limit is 10 s).
  assert.ok(ms < 5_000, `${name}: ${ms} ms`);
  assert.ok(grewMb < 300, `${name}: RSS grew ${Math.round(grewMb)} MB`);
}

test("a csv with 16,000 columns and 60,000 lines is TOO_MANY_COLUMNS", async () => {
  const csv = ",".repeat(16_000) + "\n" + "x\n".repeat(60_000);
  await refusedFast("wide.csv", utf8(csv), "TOO_MANY_COLUMNS");
});

test("a csv over IMPORT_MAX_ROWS data rows is TOO_MANY_ROWS; exactly the max is fine", async () => {
  const rows = (n: number) => "University name\n" + "U\n".repeat(n);
  await refusedFast("long.csv", utf8(rows(IMPORT_MAX_ROWS + 1)), "TOO_MANY_ROWS");
  const ok = await readImportFile("ok.csv", utf8(rows(IMPORT_MAX_ROWS)));
  assert.ok(ok.ok && ok.sheet.rows.length === IMPORT_MAX_ROWS);
});

test("an xlsx with one cell at XFD1048576 is TOO_MANY_COLUMNS", async () => {
  const bytes = await xlsxOf((sheet) => {
    sheet.getCell("A1").value = "University name";
    sheet.getCell("XFD1048576").value = "x";
  });
  await refusedFast("far.xlsx", bytes, "TOO_MANY_COLUMNS");
});

test("an xlsx under 2 MB that unzips to over 100 MB is refused or cut, within the time and memory bounds", async () => {
  const bytes = await xlsxOf((sheet) => {
    sheet.getCell("A1").value = "University name";
    sheet.getCell("A2").value = "a".repeat(105_000_000);
  });
  assert.ok(bytes.length < 2 * 1024 * 1024, `${bytes.length} bytes`);
  global.gc?.();
  const rss = process.memoryUsage().rss;
  const started = Date.now();
  const read = await readImportFile("bomb.xlsx", bytes);
  assert.ok(Date.now() - started < 5_000);
  assert.ok((process.memoryUsage().rss - rss) / 1e6 < 300);
  // Near the child's heap cap it either runs out (FILE_UNREADABLE) or finishes; then the cell comes
  // back cut to 5,001 characters, which the checks report as INVALID_VALUE.
  if (read.ok) assert.equal(read.sheet.rows[0].cells[0].length, 5_001);
  else assert.equal(read.error, "FILE_UNREADABLE");
});

test("an xlsx with 230,000 rows under 2 MB is refused", async () => {
  const bytes = await xlsxOf((sheet) => {
    sheet.addRow(["University name", "Region"]);
    for (let i = 0; i < 230_000; i++)
      sheet.addRow(["aaaaaaaaaaaaaaaaaaaa", "regional"]);
  });
  assert.ok(bytes.length < 2 * 1024 * 1024, `${bytes.length} bytes`);
  const read = await readImportFile("rows.xlsx", bytes);
  assert.ok(
    !read.ok && ["TOO_MANY_ROWS", "FILE_UNREADABLE"].includes(read.error),
  );
  await refusedFast("rows.xlsx", bytes, read.ok ? "" : read.error);
});

test("json: 50,000 keys + 50,000 empty objects, 50,000 keys in one object, 500 different keys: all refused", async () => {
  const wide = JSON.stringify([
    Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`k${i}`, ""])),
    ...Array.from({ length: 50_000 }, () => ({})),
  ]);
  await refusedFast("wide.json", utf8(wide), "TOO_MANY_ROWS");
  const keys = JSON.stringify([
    Object.fromEntries(Array.from({ length: 50_000 }, (_, i) => [`k${i}`, ""])),
  ]);
  await refusedFast("keys.json", utf8(keys), "TOO_MANY_COLUMNS");
  const spread = JSON.stringify(
    Array.from({ length: 500 }, (_, i) => ({ [`k${i}`]: "x" })),
  );
  await refusedFast("spread.json", utf8(spread), "TOO_MANY_COLUMNS");
});

test("at most two files parse at once; a third caller gets BUSY, and slots free up afterwards", async () => {
  const bytes = await xlsxOf((sheet) => {
    sheet.addRow(["University name", "Region"]);
    for (let i = 0; i < 230_000; i++)
      sheet.addRow(["aaaaaaaaaaaaaaaaaaaa", "regional"]);
  });
  const results = await Promise.all(
    Array.from({ length: 5 }, () => readImportFile("rows.xlsx", bytes)),
  );
  assert.deepEqual(
    results.map((r) => (r.ok ? "ok" : r.error)),
    ["FILE_UNREADABLE", "FILE_UNREADABLE", "BUSY", "BUSY", "BUSY"],
  );
  const after = await readImportFile("a.csv", utf8("University name\nA\n"));
  assert.ok(after.ok);
});

// ---- blank lines never cost rows (edge-cases B1) ----

test("csv: 20 empty lines before 500 rows still gives all 500 rows", async () => {
  const csv =
    "University name\n" +
    "\n".repeat(20) +
    Array.from({ length: 500 }, (_, i) => `U${i}`).join("\n");
  const read = await readImportFile("gaps.csv", utf8(csv));
  assert.ok(read.ok);
  assert.equal(read.sheet.rows.length, 500);
  assert.equal(read.sheet.rows[0].row, 22);
});

test("csv: 10 rows followed by 600 comma-only lines is 10 rows, not TOO_MANY_ROWS", async () => {
  const csv =
    "University name,Region,Note\n" +
    "U,capital,x\n".repeat(10) +
    ",,\n".repeat(600);
  const read = await readImportFile("commas.csv", utf8(csv));
  assert.ok(read.ok);
  assert.equal(read.sheet.rows.length, 10);
});

test("xlsx: rows of empty strings do not count; 10 real rows among 600 blank ones", async () => {
  const bytes = await xlsxOf((sheet) => {
    sheet.addRow(["University name", "Region"]);
    for (let i = 0; i < 600; i++)
      sheet.addRow(i % 60 === 0 ? ["U", "capital"] : ["", " "]);
  });
  const read = await readImportFile("blanks.xlsx", bytes);
  assert.ok(read.ok);
  assert.equal(read.sheet.rows.length, 10);
});

test("past the 5,000-line safety cap the file is TOO_MANY_ROWS, never a shorter ok", async () => {
  const csv = "University name\nU\n" + ",\n".repeat(5_100);
  assert.deepEqual(await readImportFile("cap.csv", utf8(csv)), {
    ok: false,
    error: "TOO_MANY_ROWS",
  });
});

// ---- export prefix round trip (edge-cases B3) ----

test("csv and xlsx exports read back exactly: '-', '+x', '@x', '=Name' lose the csv prefix on read", async () => {
  const { exportRecords, sheetRows, exampleUniversities } =
    await import("./export-rows");
  const [example] = exampleUniversities("D-2-1");
  const names = ["-", "+x", "@x", "=Name"];
  const records = exportRecords(
    names.map((name) => ({ ...example, name, nameKo: name })),
  );
  const csvBytes = await writeCsv(sheetRows(records, { escape: true }));
  assert.match(new TextDecoder().decode(csvBytes), /\n'=Name,'=Name,/);
  for (const [file, bytes] of [
    ["x.csv", csvBytes],
    ["x.xlsx", await writeXlsx(sheetRows(records, { escape: false }))],
  ] as const) {
    const read = await readImportFile(file, bytes);
    assert.ok(read.ok, file);
    assert.deepEqual(
      read.sheet.rows.map((r) => r.cells.slice(0, 2)),
      names.map((n) => [n, n]),
      file,
    );
  }
});

test("a department with / round-trips in csv, xlsx and json", async () => {
  const { exportRecords, sheetRows, jsonRows, exampleUniversities } =
    await import("./export-rows");
  const [example] = exampleUniversities("D-2-1");
  const records = exportRecords([
    {
      ...example,
      programs: [
        {
          ...example.programs[0],
          departments: ["Department of Smart CAD/CAM", "Nursing"],
        },
      ],
    },
  ]);
  const { listItems } = await import("./values");
  for (const [file, bytes] of [
    ["x.csv", await writeCsv(sheetRows(records, { escape: true }))],
    ["x.xlsx", await writeXlsx(sheetRows(records, { escape: false }))],
    ["x.json", utf8(JSON.stringify(jsonRows(records)))],
  ] as const) {
    const read = await readImportFile(file, bytes);
    assert.ok(read.ok, file);
    assert.deepEqual(
      listItems(read.sheet.rows[0].cells[10]),
      ["Department of Smart CAD/CAM", "Nursing"],
      file,
    );
  }
});
