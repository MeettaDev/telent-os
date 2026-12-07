"use server";

import { requireStaff } from "@/lib/server/staff";
import { createTopikSessionActions, dbTopikSessionStore } from "@/lib/server/topik-sessions";
import type {
  TopikActionResult,
  TopikSessionForm,
  TopikSessionIdInput,
  UpdateTopikSessionInput,
} from "./schema";

const run = createTopikSessionActions({
  requireStaff,
  store: dbTopikSessionStore,
  log: (line) => console.info(line),
});

/** Any staff member. DUPLICATE_TEST_DATE when an active session has that test date. */
export async function createTopikSession(input: TopikSessionForm): Promise<TopikActionResult> {
  return run.createTopikSession(input);
}

/** Any staff member. DATES_LOCKED once a student picked it; STALE_VERSION when it changed since expectedVersion. */
export async function updateTopikSession(input: UpdateTopikSessionInput): Promise<TopikActionResult> {
  return run.updateTopikSession(input);
}

/** Any staff member. Students who picked it keep their dates; retiring a retired session is ok. */
export async function retireTopikSession(input: TopikSessionIdInput): Promise<TopikActionResult> {
  return run.retireTopikSession(input);
}

/** Any staff member. DUPLICATE_TEST_DATE while another active session has the same test date. */
export async function restoreTopikSession(input: TopikSessionIdInput): Promise<TopikActionResult> {
  return run.restoreTopikSession(input);
}
