// npm run staff:create -- --email a@b.c --name "Full Name" --role super_admin|admin
// Creates a staff account, or resets the password of an existing staff email (role never changes).
// A deactivated account is refused: a super admin reactivates it in the app first.
// Both write a staff_audit_events row with source cli and no actor.
import { stdin, stdout } from "node:process";
import { parseArgs } from "node:util";
import { ZodError } from "zod";
import { STAFF_ROLES, staffRoleSchema } from "../src/lib/staff-role";
import { db } from "../src/lib/server/db";
import {
  createStaffAccount,
  findUserByEmail,
  resetStaffPassword,
  StaffAccountError,
} from "../src/lib/server/staff-accounts";

// English for the copy keys in src/lib/staff-schemas.ts.
const COPY: Record<string, string> = {
  required: "Name is required.",
  nameLength: "Name must be at most 100 characters.",
  invalidEmail: "Enter a valid email address.",
  passwordLength: "Password must be 8 to 128 characters.",
  invalidCharacters: "Password can't contain control characters.",
};

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY) return reject(new StaffAccountError("Run this in a terminal: the password prompt needs a TTY."));
    let value = "";
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return finish(), resolve(value);
        if (char === "\u0003") return finish(), reject(new StaffAccountError("Cancelled."));
        value = char === "\u007f" || char === "\b" ? value.slice(0, -1) : value + char;
      }
    };
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdin.resume();
  });
}

async function main() {
  const { values } = parseArgs({
    options: { email: { type: "string" }, name: { type: "string" }, role: { type: "string" } },
  });
  const role = staffRoleSchema.safeParse(values.role);
  if (!values.email || !role.success) {
    throw new StaffAccountError(`Usage: npm run staff:create -- --email <email> --name <name> --role ${STAFF_ROLES.join("|")}`);
  }
  // Refuse a student email before asking for anything else.
  const existing = await findUserByEmail(values.email);
  if (existing && !existing.staffRole) throw new StaffAccountError("This email can't be used for a staff account.");
  if (existing?.deactivated) {
    throw new StaffAccountError(`Staff ${existing.id} is deactivated. A super admin reactivates them on the Staffs page first.`);
  }
  if (!existing && !values.name) throw new StaffAccountError("--name is required for a new staff account.");

  const password = await promptHidden("Password (8 to 128 characters): ");
  if ((await promptHidden("Repeat password: ")) !== password) throw new StaffAccountError("Passwords don't match.");

  if (existing?.staffRole) {
    await resetStaffPassword(existing.id, password, { source: "cli" });
    console.log(`Password reset for staff ${existing.id}; their sessions were ended.`);
    if (existing.staffRole !== role.data) {
      console.log(`Role not changed: this account stays ${existing.staffRole}. Role changes are not supported here.`);
    }
    return;
  }
  const { id } = await createStaffAccount(
    { name: values.name ?? "", email: values.email, password, role: role.data },
    { source: "cli" },
  );
  // IDs only: scripts never print emails.
  console.log(`Created ${role.data} account ${id}.`);
}

main()
  .catch((error: unknown) => {
    process.exitCode = 1;
    // Only our own and validation messages are printed; other errors may carry input.
    if (error instanceof StaffAccountError) console.error(error.message);
    else if (error instanceof ZodError) console.error(error.issues.map((issue) => COPY[issue.message] ?? issue.message).join("\n"));
    else console.error(`Failed: ${error instanceof Error ? error.name : "unknown error"}`);
    if (!(error instanceof StaffAccountError) && process.env.DEBUG_STAFF_CREATE && error instanceof Error) {
      // Message and code only: a full database error can carry query args such as the password hash.
      console.error(error.message, Reflect.get(error, "code") ?? "");
    }
  })
  .finally(() => db.$disconnect());
