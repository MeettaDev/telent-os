import assert from "node:assert/strict";
import test from "node:test";
import {
  announcementListQuerySchema,
  sendAnnouncementInputSchema,
} from "./schemas";

const key = "6f1c2b0e-3a4d-4c8e-9f10-2b3c4d5e6f70";

/** The first issue message per path, as the form reads it. */
function messages(input: unknown) {
  const parsed = sendAnnouncementInputSchema.safeParse(input);
  assert.equal(parsed.success, false);
  const out: Record<string, string> = {};
  for (const issue of parsed.error!.issues)
    out[issue.path.join(".")] ??= issue.message;
  return out;
}

test("title and message are trimmed; line breaks inside the message are kept", () => {
  assert.deepEqual(
    sendAnnouncementInputSchema.parse({
      requestKey: key,
      title: "  Office closed on Friday \t",
      body: "\n Line one\n\nLine two  \r\n",
    }),
    { requestKey: key, title: "Office closed on Friday", body: "Line one\n\nLine two" },
  );
});

test("empty or blank title and message are required", () => {
  assert.deepEqual(messages({ requestKey: key, title: "   ", body: "\n\t " }), {
    title: "required",
    body: "required",
  });
  assert.deepEqual(messages({ requestKey: key }), { title: "required", body: "required" });
});

test("title 80 and message 1000 characters pass; 81 and 1001 are too long (counted after trimming)", () => {
  const ok = { requestKey: key, title: ` ${"a".repeat(80)} `, body: ` ${"b".repeat(1000)}\n` };
  assert.equal(sendAnnouncementInputSchema.safeParse(ok).success, true);
  assert.deepEqual(messages({ requestKey: key, title: "a".repeat(81), body: "b".repeat(1001) }), {
    title: "tooLong",
    body: "tooLong",
  });
});

test("length counts characters as Postgres does (code points), not UTF-16 units", () => {
  const emoji = "😀".repeat(80); // 160 UTF-16 units, 80 characters
  assert.equal(
    sendAnnouncementInputSchema.safeParse({ requestKey: key, title: emoji, body: "😀".repeat(1000) }).success,
    true,
  );
  assert.deepEqual(messages({ requestKey: key, title: `${emoji}😀`, body: "x" }), { title: "tooLong" });
});

test("a title with a line break inside is refused", () => {
  assert.deepEqual(messages({ requestKey: key, title: "Office\nclosed", body: "x" }), { title: "lineBreak" });
  assert.deepEqual(messages({ requestKey: key, title: "Office\rclosed", body: "x" }), { title: "lineBreak" });
});

test("requestKey must be a uuid; unknown keys are refused", () => {
  assert.equal(
    sendAnnouncementInputSchema.safeParse({ requestKey: "not-a-uuid", title: "t", body: "b" }).success,
    false,
  );
  assert.equal(sendAnnouncementInputSchema.safeParse({ title: "t", body: "b" }).success, false);
  assert.equal(
    sendAnnouncementInputSchema.safeParse({ requestKey: key, title: "t", body: "b", sentBy: 1 }).success,
    false,
  );
});

test("list query: page is a positive integer; anything else falls back to 1", () => {
  assert.deepEqual(announcementListQuerySchema.parse({ page: "3" }), { page: 3 });
  for (const page of [undefined, "0", "-1", "abc", "1.5", "99999999999999999999"])
    assert.deepEqual(announcementListQuerySchema.parse({ page }), { page: 1 }, String(page));
});
