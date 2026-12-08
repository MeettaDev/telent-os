import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { testEnv } from "./auth-test-utils";
import type { ChatDirectory, ChatGateway, ChatUser } from "./chat";
import { staffFileRequestMessage, staffGuideMessage } from "@/features/inbox/lib/chat-actions.fixtures";

// The Stream rules of 13.1 (members, staff membership, tokens) over a fake Stream and a fake Neon
// directory. The node-sdk adapter itself is checked against the dev Stream app during UAT.
let mod: typeof import("./chat");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./chat");
});

// A Stream user as the fake keeps it: a full upsert replaces the record (dropping deactivation and
// token revocation); a partial update sets name and role only.
type FakeUser = ChatUser & { deactivated?: true; revokedBefore?: number };
type Fake = {
  users: Map<string, FakeUser>;
  channels: Map<string, Set<string>>;
  /** 16.1: channel ids frozen on Stream. */
  frozen: Set<string>;
  calls: string[];
  fail: Set<string>;
};

let fake: Fake;
let students: Map<number, { id: number; name: string; deactivated: boolean }>;
let staff: Map<number, { id: number; name: string; active: boolean }>;
let logged: string[];
let nowMs: number;

function fakeGateway(): ChatGateway {
  const step = (name: string) => {
    fake.calls.push(name);
    if (fake.fail.has(name.split(" ")[0])) throw Object.assign(new Error("stream down"), { code: 99 });
  };
  return {
    apiKey: "test-key",
    async upsertUsers(users) {
      step(`upsertUsers ${users.map((u) => `${u.id}:${u.role}`).join(",")}`);
      for (const user of users) fake.users.set(user.id, { ...user });
    },
    async findUsers(ids) {
      step(`findUsers ${ids.join(",")}`);
      return ids.flatMap((id) => {
        const user = fake.users.get(id);
        return user ? [{ id, deactivated: user.deactivated === true }] : [];
      });
    },
    async updateUsersPartial(users) {
      step(`updateUsersPartial ${users.map((u) => u.id).join(",")}`);
      for (const { id, name, role } of users) {
        const user = fake.users.get(id);
        // Stream answers code 16 "target ID not found" for a deactivated user.
        if (!user || user.deactivated) throw Object.assign(new Error("target ID not found"), { code: 16 });
        fake.users.set(id, { ...user, name, role });
      }
    },
    async getOrCreateChannel(channelId, memberIds) {
      step(`getOrCreateChannel ${channelId}`);
      if (!fake.channels.has(channelId)) fake.channels.set(channelId, new Set(memberIds));
      return { memberIds: [...fake.channels.get(channelId)!], frozen: fake.frozen.has(channelId) };
    },
    async setChannelFrozen(channelId, frozen) {
      step(`setChannelFrozen ${channelId} ${frozen}`);
      if (frozen) fake.frozen.add(channelId);
      else fake.frozen.delete(channelId);
    },
    async addMembers(channelId, ids) {
      step(`addMembers ${channelId} ${ids.join(",")}`);
      for (const id of ids) fake.channels.get(channelId)?.add(id);
    },
    async removeMembers(channelId, ids) {
      step(`removeMembers ${channelId} ${ids.join(",")}`);
      for (const id of ids) fake.channels.get(channelId)?.delete(id);
    },
    async listChannelIds(memberId) {
      step(`listChannelIds ${memberId ?? "all"}`);
      return [...fake.channels]
        .filter(([, members]) => memberId === undefined || members.has(memberId))
        .map(([id]) => id);
    },
    async channelThreads() {
      step("channelThreads");
      return [];
    },
    async sendSystemMessage(channelId, message) {
      step(`sendSystemMessage ${channelId} ${message.id}`);
      return "sent";
    },
    mintToken(userId, exp, iat) {
      return `token:${userId}:${iat}:${exp}`;
    },
    async revokeTokens(userId) {
      step(`revokeTokens ${userId}`);
      const user = fake.users.get(userId);
      if (user) user.revokedBefore = nowMs;
    },
    async deactivateUser(userId) {
      step(`deactivateUser ${userId}`);
      const user = fake.users.get(userId);
      if (user) user.deactivated = true;
    },
    async reactivateUser(userId) {
      step(`reactivateUser ${userId}`);
      const user = fake.users.get(userId);
      if (user) delete user.deactivated;
    },
  };
}

const directory: ChatDirectory = {
  async student(id) {
    return students.get(id) ?? null;
  },
  async activeStaff() {
    return [...staff.values()].filter((s) => s.active).map(({ id, name }) => ({ id, name }));
  },
  async staff(id) {
    return staff.get(id) ?? null;
  },
};

let chat: ReturnType<typeof import("./chat").createChat>;

beforeEach(() => {
  fake = { users: new Map(), channels: new Map(), frozen: new Set(), calls: [], fail: new Set() };
  students = new Map([
    [7, { id: 7, name: "Nang Mya", deactivated: false }],
    [8, { id: 8, name: "Ko Aung", deactivated: false }],
  ]);
  staff = new Map([
    [1, { id: 1, name: "Hsu Wai", active: true }],
    [2, { id: 2, name: "Min Thu", active: true }],
    [3, { id: 3, name: "Gone", active: false }],
  ]);
  logged = [];
  nowMs = Date.parse("2026-12-03T09:00:00.000Z");
  chat = mod.createChat({ gateway: fakeGateway, directory, log: (line) => void logged.push(line), now: () => nowMs });
});

const members = (channelId: string) => [...(fake.channels.get(channelId) ?? [])].sort();

test("ensureStudentChannel creates student-<id> with the student and every active staff member", async () => {
  assert.deepEqual(await chat.ensureStudentChannel(7), { channelId: "student-7" });
  assert.deepEqual(members("student-7"), ["1", "2", "7"]);
  // Names only, staff as `staff`, the student as `user`.
  assert.deepEqual(fake.users.get("7"), { id: "7", name: "Nang Mya", role: "user" });
  assert.deepEqual(fake.users.get("1"), { id: "1", name: "Hsu Wai", role: "staff" });
  assert.equal(fake.users.has("3"), false);
});

test("ensureStudentChannel reconciles: adds missing active staff and removes inactive members", async () => {
  fake.channels.set("student-7", new Set(["7", "1", "3", "meetta"]));
  await chat.ensureStudentChannel(7);
  assert.deepEqual(members("student-7"), ["1", "2", "7"]);
  assert.ok(fake.calls.includes("addMembers student-7 2"));
  assert.ok(fake.calls.includes("removeMembers student-7 3,meetta"));
});

test("ensureStudentChannel creates the channel with the student only, then adds staff the same way as a repair", async () => {
  await chat.ensureStudentChannel(7);
  assert.deepEqual(fake.calls, [
    "upsertUsers 7:user",
    "getOrCreateChannel student-7",
    "findUsers 1,2",
    "upsertUsers 1:staff,2:staff",
    "addMembers student-7 1,2",
  ]);
});

test("ensureStudentChannel twice: the second call upserts only the student and reads the channel", async () => {
  await chat.ensureStudentChannel(7);
  fake.calls = [];
  await chat.ensureStudentChannel(7);
  assert.deepEqual(fake.calls, ["upsertUsers 7:user", "getOrCreateChannel student-7"]);
});

test("re-adding an existing staff user updates name and role only, keeping token revocation", async () => {
  await chat.ensureStudentChannel(7);
  fake.channels.get("student-7")!.delete("2");
  fake.users.set("2", { id: "2", name: "Old", role: "staff", revokedBefore: 123 });
  await chat.ensureStudentChannel(7);
  assert.deepEqual(fake.users.get("2"), { id: "2", name: "Min Thu", role: "staff", revokedBefore: 123 });
  assert.deepEqual(members("student-7"), ["1", "2", "7"]);
});

test("a stale staff list naming a Stream-deactivated user neither fails nor re-adds them", async () => {
  await chat.ensureStudentChannel(7);
  fake.channels.get("student-7")!.delete("2");
  fake.users.set("2", { id: "2", name: "Min Thu", role: "staff", deactivated: true });
  assert.deepEqual(await chat.ensureStudentChannel(7), { channelId: "student-7" });
  assert.deepEqual(fake.users.get("2"), { id: "2", name: "Min Thu", role: "staff", deactivated: true });
  assert.deepEqual(members("student-7"), ["1", "7"]);
});

test("ensureStudentChannel for a non-student id does nothing and returns null", async () => {
  assert.equal(await chat.ensureStudentChannel(1), null);
  assert.deepEqual(fake.calls, []);
});

test("studentCreated never throws on a Stream failure and logs ids only", async () => {
  fake.fail.add("getOrCreateChannel");
  await chat.studentCreated(7);
  assert.deepEqual(logged, ["chat.ensure_channel_failed student=7 error=Error code=99"]);
});

test("staffCreated adds the new staff member to every existing student channel", async () => {
  await chat.ensureStudentChannel(7);
  await chat.ensureStudentChannel(8);
  staff.set(4, { id: 4, name: "New Staff", active: true });
  await chat.staffCreated(4);
  assert.deepEqual(fake.users.get("4"), { id: "4", name: "New Staff", role: "staff" });
  assert.deepEqual(members("student-7"), ["1", "2", "4", "7"]);
  assert.deepEqual(members("student-8"), ["1", "2", "4", "8"]);
  assert.deepEqual(logged, []);
});

test("staffCreated logs and continues on a Stream failure, never throws", async () => {
  await chat.ensureStudentChannel(7);
  staff.set(4, { id: 4, name: "New Staff", active: true });
  fake.fail.add("addMembers");
  await chat.staffCreated(4);
  assert.deepEqual(logged, ["chat.staff_add_failed user=4 failed=1 error=Error code=99"]);
});

test("staffDeactivated removes from every channel, revokes tokens and deactivates the Stream user", async () => {
  await chat.ensureStudentChannel(7);
  await chat.ensureStudentChannel(8);
  staff.get(2)!.active = false;
  await chat.staffDeactivated(2);
  assert.deepEqual(members("student-7"), ["1", "7"]);
  assert.deepEqual(members("student-8"), ["1", "8"]);
  assert.equal(fake.users.get("2")?.revokedBefore, nowMs);
  assert.equal(fake.users.get("2")?.deactivated, true);
  assert.deepEqual(logged, []);
});

test("staffDeactivated keeps going when one part fails: removal failing still revokes and deactivates", async () => {
  await chat.ensureStudentChannel(7);
  fake.fail.add("removeMembers");
  await chat.staffDeactivated(2);
  assert.equal(fake.users.get("2")?.revokedBefore, nowMs);
  assert.equal(fake.users.get("2")?.deactivated, true);
  assert.deepEqual(logged, ["chat.staff_remove_failed user=2 failed=1 error=Error code=99"]);
});

test("staffReactivated reactivates the Stream user before adding them back", async () => {
  await chat.ensureStudentChannel(7);
  staff.get(2)!.active = false;
  await chat.staffDeactivated(2);
  staff.get(2)!.active = true;
  fake.calls = [];
  await chat.staffReactivated(2);
  assert.equal(fake.users.get("2")?.deactivated, undefined);
  assert.equal(fake.users.get("2")?.revokedBefore, nowMs); // a partial update, not a replace
  assert.deepEqual(members("student-7"), ["1", "2", "7"]);
  const reactivated = fake.calls.indexOf("reactivateUser 2");
  const added = fake.calls.indexOf("addMembers student-7 2");
  assert.ok(reactivated >= 0 && added > reactivated);
});

test("staffCreated skips a deactivated or unknown user", async () => {
  await chat.ensureStudentChannel(7);
  fake.calls = [];
  await chat.staffCreated(3);
  await chat.staffCreated(99);
  assert.deepEqual(fake.calls, []);
});

test("mintStaffToken upserts the staff user and returns a 1-hour token with iat", async () => {
  const minted = await chat.mintStaffToken({ userId: 1, name: "Hsu Wai" });
  const iat = Math.floor(nowMs / 1000);
  assert.deepEqual(minted, {
    apiKey: "test-key",
    userId: "1",
    token: `token:1:${iat}:${iat + 3600}`,
    expiresAt: new Date((iat + 3600) * 1000).toISOString(),
  });
  assert.deepEqual(fake.users.get("1"), { id: "1", name: "Hsu Wai", role: "staff" });
});

test("chatMessageOf: an event with an actorId is a staff event; one without, or a plain message, is not", () => {
  const base = { id: "m1", text: "hi", created_at: 1_700_000_000_000 * 1_000_000, type: "regular", attachments: [], custom: {} };
  const of = (userId: string, custom: Record<string, unknown>) =>
    mod.chatMessageOf({ ...base, user: { id: userId }, custom });
  const booked = { kind: "consultation_booked", bookingId: "b1", startsAt: "2026-12-10T03:00:00Z", mode: "online" };
  assert.equal(of("meetta", { meetta_event: { ...booked, actorId: 7 } }).staffEvent, true);
  assert.equal(of("meetta", { meetta_event: booked }).staffEvent, undefined);
  assert.equal(of("meetta", { meetta_event: { kind: "from_the_future", actorId: 7 } }).staffEvent, undefined);
  assert.equal(of("7", { meetta_event: { ...booked, actorId: 7 } }).staffEvent, undefined);
});

test("chatMessageOf (13.3): only a `meetta` message with meetta_event present is an event, parsed or not; `silent` never decides", () => {
  const base = { id: "m1", text: "hi", created_at: 1_700_000_000_000 * 1_000_000, type: "regular", attachments: [], custom: {} };
  const of = (userId: string, custom: Record<string, unknown>, extra: { silent?: boolean } = {}) =>
    mod.chatMessageOf({ ...base, ...extra, user: { id: userId }, custom });
  // A student's silent message carrying event data is still a plain student message.
  assert.equal(of("7", { meetta_event: { kind: "plan_sent" } }, { silent: true }).event, false);
  assert.equal(of("1", { meetta_event: { kind: "plan_sent" } }).event, false);
  // meetta with the field: an event, even with a kind this build can't parse.
  assert.equal(of("meetta", { meetta_event: { kind: "consultation_booked", bookingId: "b" } }).event, true);
  assert.equal(of("meetta", { meetta_event: { kind: "from_the_future" } }).event, true);
  // The 13.1 welcome (meetta, no field) is not an event.
  const welcome = of("meetta", {});
  assert.equal(welcome.event, false);
  assert.deepEqual(welcome, {
    id: "m1",
    userId: "meetta",
    text: "hi",
    at: 1_700_000_000_000,
    deleted: false,
    attachments: { images: 0, files: 0, firstFileName: null },
    event: false,
  });
});

test("chatMessageOf: a staff author's valid card previews as 📎 <paper> (13.4) or 📘 <guide> (13.5); any other author does not", () => {
  const base = { id: "m2", text: "Please add the back side too", created_at: 1_700_000_000_000 * 1_000_000, type: "regular", attachments: [] };
  const custom = { meetta_action: staffFileRequestMessage.custom.meetta_action };
  assert.equal(mod.chatMessageOf({ ...base, user: { id: "12", role: "staff" }, custom }).actionPreview, "📎 Father's NRC");
  assert.equal(
    mod.chatMessageOf({ ...base, user: { id: "12", role: "staff" }, custom: staffGuideMessage.custom }).actionPreview,
    "📘 How to legalize your papers",
  );
  assert.equal(mod.chatMessageOf({ ...base, user: { id: "7", role: "user" }, custom }).actionPreview, undefined);
  assert.equal(mod.chatMessageOf({ ...base, user: { id: "7", role: "user" }, custom: staffGuideMessage.custom }).actionPreview, undefined);
  assert.equal(mod.chatMessageOf({ ...base, user: { id: "12", role: "staff" }, custom: { meetta_action: { kind: "x" } } }).actionPreview, undefined);
});

// 16.1: mirror of meetta-v3 ensureStudentChannel's `frozen`: written only when it differs, so a
// failed freeze or unfreeze repairs itself on the next staff chat open.
test("ensureStudentChannel freezes a deactivated student's channel and unfreezes a restored one, writing only a change", async () => {
  await chat.ensureStudentChannel(7);
  assert.ok(!fake.calls.some((c) => c.startsWith("setChannelFrozen")), "an active student's open channel is left alone");
  students.set(7, { id: 7, name: "Nang Mya", deactivated: true });
  fake.calls = [];
  await chat.ensureStudentChannel(7);
  assert.deepEqual(fake.calls.filter((c) => c.startsWith("setChannelFrozen")), ["setChannelFrozen student-7 true"]);
  assert.equal(fake.frozen.has("student-7"), true);
  fake.calls = [];
  await chat.ensureStudentChannel(7);
  assert.ok(!fake.calls.some((c) => c.startsWith("setChannelFrozen")), "already frozen: no write");
  students.set(7, { id: 7, name: "Nang Mya", deactivated: false });
  await chat.ensureStudentChannel(7);
  assert.equal(fake.frozen.has("student-7"), false);
});

test("16.1 ensureStudentChannel re-reads the student right before the freeze: a delete during the Stream calls still freezes", async () => {
  let reads = 0;
  const racing = mod.createChat({
    gateway: fakeGateway,
    directory: {
      ...directory,
      async student(id) {
        reads += 1;
        const s = students.get(id);
        // Active at the first read; the delete commits while the members are reconciled.
        return s ? { ...s, deactivated: reads > 1 } : null;
      },
    },
    log: (line) => void logged.push(line),
    now: () => nowMs,
  });
  await racing.ensureStudentChannel(7);
  assert.equal(reads, 2);
  assert.equal(fake.frozen.has("student-7"), true);
});
