import assert from "node:assert/strict";
import test from "node:test";
import { sentMessage } from "./sent-message";

const copy = {
  sent: "Sent to {recipients} students · {reached} of {targeted} phones reached",
  sentNoPhones: "Sent to {recipients} students · alerts didn't reach any phone",
  sentPending: "Sent to {recipients} students · alerts still sending",
};

test("counts when the alerts finished", () => {
  assert.equal(
    sentMessage({ recipients: 16, phonesTargeted: 2, phonesReached: 2 }, copy),
    "Sent to 16 students · 2 of 2 phones reached",
  );
});

test("no phone reached", () => {
  assert.match(sentMessage({ recipients: 16, phonesTargeted: 3, phonesReached: 0 }, copy), /didn't reach any phone/);
});

test("null counts: alerts still sending (a replay of an unfinished send)", () => {
  assert.equal(
    sentMessage({ recipients: 16, phonesTargeted: null, phonesReached: null }, copy),
    "Sent to 16 students · alerts still sending",
  );
});
