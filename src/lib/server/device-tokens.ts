import "server-only";
import { z } from "zod";
import { Prisma } from "./generated/prisma/client";
import type { RunSql } from "./sql";

/**
 * Deletes the device_tokens rows of tokens FCM called dead; returns how many went. A dead token never
 * works again, so its row only inflates "phones targeted"; the app posts a new token on its next
 * launch. Stream drops its own copy when FCM refuses it.
 */
export async function removeGoneTokens(run: RunSql, tokens: string[]): Promise<number> {
  return z
    .array(z.object({ id: z.string() }))
    .parse(await run(Prisma.sql`DELETE FROM device_tokens WHERE token = ANY(${tokens}::text[]) RETURNING id::text AS id`))
    .length;
}
