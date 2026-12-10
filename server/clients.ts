import { eq } from 'drizzle-orm'
import { db } from './db/index.ts'
import * as authSchema from './db/auth-schema.ts'
import { env } from './env.ts'
import { isAdmin } from './access.ts'
import { isStaffEmail } from '../shared/clients.ts'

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

/* ---- the studio's client portal (shared/clients.ts) ---- */

const STAFF_DOMAINS = env.STAFF_EMAIL_DOMAINS.map((d) => d.toLowerCase().replace(/^@/, '')).filter(Boolean)

/** Is the client portal on (STAFF_EMAIL_DOMAINS set)? Off, Admin → Clients is an instance
 *  admin's tool and sign-in is upstream's. */
export function clientPortalOn(): boolean {
  return STAFF_DOMAINS.length > 0
}

export function staffDomains(): readonly string[] {
  return STAFF_DOMAINS
}

/** Staff, who keep the list of clients: an instance admin, or (portal on) a team account on a
 *  staff domain. A client account is never staff, whatever its address. */
export function isStaff(user: { email?: string | null; role?: string | null; client?: boolean | null } | undefined) {
  if (!user) return false
  if (isAdmin(user)) return true
  return clientPortalOn() && !user.client && !!user.email && isStaffEmail(user.email, STAFF_DOMAINS)
}
