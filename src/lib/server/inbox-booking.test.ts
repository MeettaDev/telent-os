import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import { inboxBookingSchema } from "@/features/inbox/queries";

// GET /api/inbox/bookings/[bookingId] (13.3): the read-only admin booking card's current state.
let mod: typeof import("./inbox-booking");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox-booking");
});

const ID = "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b";
let staff: { userId: number } | null;
let reads: string[];
let row: unknown;

beforeEach(() => {
  staff = { userId: 1 };
  reads = [];
  row = {
    id: ID,
    status: "scheduled",
    startsAt: new Date("2026-12-09T03:00:00.000Z"),
    mode: "online",
    meetingLink: "https://meet.example.com/abc",
  };
});

async function get(id = ID) {
  const response = await mod.inboxBookingResponse(id, {
    getStaff: async () => staff,
    find: async (bookingId) => {
      reads.push(bookingId);
      return row;
    },
  });
  return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
}

test("signed out or inactive staff: 401, nothing read", async () => {
  staff = null;
  const { status, cache, body } = await get();
  assert.equal(status, 401);
  assert.equal(cache, "no-store");
  assert.deepEqual(body, { error: "unauthorized" });
  assert.deepEqual(reads, []);
});

test("a bad id is a 400 without a read", async () => {
  for (const id of ["nope", "1", `${ID}x`, "' OR 1=1 --"]) {
    const { status, body } = await get(id);
    assert.equal(status, 400, id);
    assert.deepEqual(body, { error: "invalid" });
  }
  assert.deepEqual(reads, []);
});

test("a missing booking is a 404", async () => {
  row = null;
  const { status, body } = await get();
  assert.equal(status, 404);
  assert.deepEqual(body, { error: "not_found" });
  assert.deepEqual(reads, [ID]);
});

test("returns the booking's current state; the body parses against the client schema", async () => {
  const { status, cache, body } = await get(ID.toUpperCase());
  assert.equal(status, 200);
  assert.equal(cache, "no-store");
  assert.deepEqual(body, {
    id: ID,
    status: "scheduled",
    startsAt: "2026-12-09T03:00:00.000Z",
    mode: "online",
    meetingLink: "https://meet.example.com/abc",
  });
  assert.deepEqual(reads, [ID]);
  assert.ok(inboxBookingSchema.safeParse(body).success);
});

test("only https meeting links are served; office bookings carry none", async () => {
  row = { ...(row as object), meetingLink: "javascript:alert(1)" };
  assert.equal((await get()).body.meetingLink, null);
  row = { ...(row as object), mode: "office", meetingLink: null, status: "cancelled" };
  const { body } = await get();
  assert.equal(body.meetingLink, null);
  assert.equal(body.status, "cancelled");
});
