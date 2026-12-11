import assert from "node:assert/strict";
import test from "node:test";
import { canClose, flowReducer, initialFlow, type FlowAction, type FlowState } from "./send-flow";

const run = (...actions: FlowAction[]) => actions.reduce(flowReducer, initialFlow);

test("write, confirm, back keeps going", () => {
  assert.equal(run("continue").phase, "confirm");
  assert.equal(run("continue", "back").phase, "write");
});

test("a second send while sending changes nothing (double click)", () => {
  const sending = run("continue", "send");
  assert.equal(sending.phase, "sending");
  assert.equal(flowReducer(sending, "send"), sending);
  assert.equal(canClose(sending), false);
});

test("failed and invalid can be retried or go back", () => {
  assert.equal(run("continue", "send", "failed", "send").phase, "sending");
  assert.equal(run("continue", "send", "invalid", "back").phase, "write");
});

test("no answer: unconfirmed until an answer arrives", () => {
  const unknown = run("continue", "send", "unknown");
  assert.deepEqual(unknown, { phase: "unknown", unconfirmed: true });
  assert.equal(flowReducer(unknown, "back").unconfirmed, true);
  assert.equal(flowReducer(flowReducer(unknown, "send"), "failed").unconfirmed, true);
  assert.equal(flowReducer(flowReducer(unknown, "send"), "alreadySent").unconfirmed, false);
  assert.equal(flowReducer(flowReducer(unknown, "send"), "sent").unconfirmed, false);
});

test("already sent leaves only Close: no send, no back", () => {
  const done: FlowState = run("continue", "send", "alreadySent");
  assert.equal(flowReducer(done, "send"), done);
  assert.equal(flowReducer(done, "back"), done);
  assert.equal(canClose(done), true);
});

test("an answer outside sending is ignored", () => {
  assert.equal(run("failed"), initialFlow);
  assert.equal(run("continue", "unknown").unconfirmed, false);
});
