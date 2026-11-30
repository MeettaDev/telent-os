import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  createTestAuth,
  insertUser,
  signIn,
} from "@/lib/server/auth-test-utils";
import type { CatalogReader } from "@/lib/server/catalog";
import {
  catalogRouteListSchema,
  catalogUniversityListSchema,
  catalogUniversitySchema,
} from "./catalog-schemas";

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let routes: typeof import("./catalog-routes");
let getStaff: () => Promise<{ userId: number } | null>;
let catalog: typeof import("@/lib/server/catalog");

// One university with one program on one route, as the reader's SQL returns them.
const reader: CatalogReader = {
  async universities(id) {
    const row = {
      id: "7",
      name: "Busan University",
      nameKo: null,
      city: "Busan",
      region: "regional",
      ownership: "public",
      regionalVisa: true,
    };
    return id === undefined || id === BigInt(7) ? [row] : [];
  },
  async programs(universityId) {
    const row = {
      id: "p1",
      universityId: "7",
      routeId: "root",
      degree: "bachelor",
      departments: ["Korean"],
      fields: [],
      topikRequirement: null,
      minTopik: "3.0",
      bankProofKrw: null,
      deadline: null,
      rounds: null,
      confirmed: false,
      checkedAt: "2026-09-25",
      source: null,
      note: null,
    };
    return universityId === undefined || universityId === BigInt(7)
      ? [row]
      : [];
  },
  async routes() {
    return [
      {
        id: "root",
        active: true,
        educationLevels: ["highSchool"],
        minTopik: "3.0",
        bankProofRegionalKrw: "16000000",
        bankProofCapitalKrw: null,
        sortOrder: 1,
      },
    ];
  },
};

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  const { createStaffGuards } = await import("@/lib/server/staff");
  catalog = await import("@/lib/server/catalog");
  routes = await import("./catalog-routes");
  ({ getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers: requestHeaders }),
  ));
  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
  await insertUser(t.auth, {
    email: "boss@meetta.test",
    role: "super_admin",
    password: "correct-horse",
  });
});

const listUniversities = () =>
  routes.universitiesResponse({
    getStaff,
    listUniversities: () => catalog.listUniversities(reader),
  });
const getUniversity = (id: string) =>
  routes.universityResponse(id, {
    getStaff,
    getUniversity: (value) => catalog.getUniversity(value, reader),
  });
const listRoutes = () =>
  routes.routesResponse({
    getStaff,
    listRoutes: () => catalog.listRoutes(reader),
  });
const all = () => [
  listUniversities(),
  getUniversity("7"),
  getUniversity("abc"),
  listRoutes(),
];

async function signInAs(email: string) {
  requestHeaders = await signIn(t.auth, email, "correct-horse");
}

test("signed out: every catalog route answers 401 JSON, never cached", async () => {
  for (const response of await Promise.all(all())) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "unauthorized" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});

// Students cannot sign in to the admin at all; a session whose user is now a student is the case left.
test("a session whose user is a student gets 401 on every catalog route", async () => {
  await signInAs("admin@meetta.test");
  const row = t.store.user.find(
    (candidate) => candidate.email === "admin@meetta.test",
  );
  assert.ok(row);
  row.role = "student";
  for (const response of await Promise.all(all()))
    assert.equal(response.status, 401);
});

test("staff get 200 with the catalog shapes, no-store", async () => {
  for (const email of ["admin@meetta.test", "boss@meetta.test"]) {
    await signInAs(email);
    const [list, detail, routeList] = await Promise.all([
      listUniversities(),
      getUniversity("7"),
      listRoutes(),
    ]);
    for (const response of [list, detail, routeList]) {
      assert.equal(response.status, 200, email);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
    const rows = catalogUniversityListSchema.parse(await list.json());
    assert.deepEqual(
      rows.map((row) => [row.id, row.needsCheckCount, row.noFieldsCount]),
      [["7", 1, 1]],
    );
    const university = catalogUniversitySchema.parse(await detail.json());
    assert.equal(university.programs[0]?.checkedAt, "2026-09-25");
    assert.equal(university.programs[0]?.routeBankProofKrw, 16000000);
    const routeRows = catalogRouteListSchema.parse(await routeList.json());
    assert.deepEqual(
      routeRows.map((row) => [row.id, row.programCount]),
      [["root", 1]],
    );
  }
});

test("staff get 404 for a bad or unknown university id", async () => {
  await signInAs("admin@meetta.test");
  for (const id of ["abc", "-1", "99999999999999999999", "999999"]) {
    const response = await getUniversity(id);
    assert.equal(response.status, 404, id);
    assert.deepEqual(await response.json(), { error: "not_found" });
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
});
