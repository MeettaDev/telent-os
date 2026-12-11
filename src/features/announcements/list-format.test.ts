import assert from "node:assert/strict";
import test from "node:test";
import { phonesText } from "./list-format";
import type { AnnouncementListItem } from "./schemas";

const copy = { phones: "{reached} of {targeted}", sending: "Sending…", unfinished: "Alerts didn't finish" };
const item = (patch: Partial<AnnouncementListItem>): AnnouncementListItem => ({
  id: "1", title: "t", body: "b", sentByName: "s", sentAt: "2026-12-11T05:00:00Z", recipients: 16,
  phonesTargeted: 3, phonesReached: 2, finishedAt: "2026-12-11T05:00:02Z", status: "done", ...patch,
});

test("done shows the counts", () => {
  assert.deepEqual(phonesText(item({}), copy), { text: "2 of 3", warn: false });
});
test("sending and unfinished", () => {
  assert.deepEqual(phonesText(item({ status: "sending", phonesReached: null, phonesTargeted: null }), copy), { text: "Sending…", warn: false });
  assert.deepEqual(phonesText(item({ status: "unfinished", phonesReached: null, phonesTargeted: null }), copy), { text: "Alerts didn't finish", warn: true });
});
