import assert from "node:assert/strict";
import { test } from "node:test";
import { fcmSenderFromKey } from "./firebase-admin";

// 22.1: a missing or unreadable FIREBASE_SERVICE_ACCOUNT_JSON gives no sender and never throws
// (the push then logs only "announcement push: no Firebase key").

test("missing, blank, unparsable or incomplete key: no sender, no throw", () => {
  for (const key of [undefined, "", "   ", "{not json", "[]", "null", '"text"', '{"project_id":"p"}'])
    assert.equal(fcmSenderFromKey(key), null, String(key));
});
