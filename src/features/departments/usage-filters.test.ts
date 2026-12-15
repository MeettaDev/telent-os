import assert from "node:assert/strict";
import test from "node:test";
import { pickProgram, pickRoute, routeOptions } from "./usage-filters";

const link = (routeId: string | null, program: string | null) => ({
  routeId,
  routeName: routeId && `Route ${routeId}`,
  programType: program ? { id: program } : null,
});
const links = [
  link("r1", "p1"),
  link("r2", "p1"),
  link("r3", "p2"),
  link(null, null),
];

test("route options follow the picked program", () => {
  assert.deepEqual(
    routeOptions(links, "", "No route").map((o) => o.value),
    ["r1", "r2", "r3", "none"],
  );
  assert.deepEqual(
    routeOptions(links, "p1", "No route").map((o) => o.value),
    ["r1", "r2"],
  );
  assert.deepEqual(
    routeOptions(links, "none", "No route").map((o) => o.value),
    ["none"],
  );
});

test("picking a program clears a route outside it", () => {
  assert.deepEqual(pickProgram(links, "p2", "r1"), {
    program: "p2",
    route: "",
  });
  assert.deepEqual(pickProgram(links, "p1", "r1"), {
    program: "p1",
    route: "r1",
  });
  assert.deepEqual(pickProgram(links, "", "r1"), { program: "", route: "r1" });
});

test("picking a route sets its program; none and clear leave it", () => {
  assert.deepEqual(pickRoute(links, "r3", ""), { route: "r3", program: "p2" });
  assert.deepEqual(pickRoute(links, "none", "p1"), {
    route: "none",
    program: "p1",
  });
  assert.deepEqual(pickRoute(links, "", "p1"), { route: "", program: "p1" });
});
