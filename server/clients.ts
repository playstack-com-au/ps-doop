import { eq } from 'drizzle-orm'
import { db } from './db/index.ts'
import * as authSchema from './db/auth-schema.ts'

/**
 * Client accounts: people invited to a canvas to review it. A client is an account, not a
 * role: `user.client` is set when the account is made from a canvas invite (server/auth.ts)
 * and never by anything a browser sends. Clients get no canvas of their own, join no
 * workspace, connect no agent, and reach only the routes `server/clientGate.ts` lists.
 *
 * A browser session carries the flag (`req.user.client`). This read is for the paths that
 * have only a user id: an agent key, an OAuth grant, an invite about to be honoured.
 */

const KEPT_MS = 30_000
const known = new Map<string, { client: boolean; at: number }>()

export async function isClient(userId: string): Promise<boolean> {
  const kept = known.get(userId)
  if (kept && Date.now() - kept.at < KEPT_MS) return kept.client
  const [row] = await db
    .select({ client: authSchema.user.client })
    .from(authSchema.user)
    .where(eq(authSchema.user.id, userId))
  const client = row?.client === true
  known.set(userId, { client, at: Date.now() })
  if (known.size > 5000) for (const [id, entry] of known) if (Date.now() - entry.at >= KEPT_MS) known.delete(id)
  return client
}

/** What a refused client is told, wherever it is refused. */
export const CLIENT_REFUSAL = 'not available to client accounts'
