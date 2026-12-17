import { sql } from 'drizzle-orm'
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { user } from './db/auth-schema.ts'
import { db } from './db/index.ts'
import { env } from './env.ts'

/* Playstack Control's front door: Control forwards a person's Doop tool calls
   through its own MCP with a short pass, an ES256 JWT from Control's sign-in
   issuer made out to this server's /mcp alone, naming the person's email and
   `via: "control"`. The account with that email is the caller, as an agent
   key's owner is. Off unless CONTROL_ISSUER is set. */

/* Control's passes live 60 seconds; this leaves room for a slow clock. */
const MAX_AGE_S = 120

const keysByIssuer = new Map<string, JWTVerifyGetKey>()
function keysOf(issuer: string): JWTVerifyGetKey {
  let keys = keysByIssuer.get(issuer)
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/jwks`))
    keysByIssuer.set(issuer, keys)
  }
  return keys
}

/** True when the bearer claims to come from Control (unverified: it only picks the check that follows). */
export function isControlPass(bearer: string): boolean {
  const issuer = env.CONTROL_ISSUER
  if (!issuer) return false
  try {
    return decodeJwt(bearer).iss === issuer
  } catch {
    return false
  }
}

/** The account a valid pass names, or null: a bad signature, issuer, audience or age, no `via`, or no such account. */
export async function verifyControlPass(bearer: string): Promise<{ userId: string; clientId: 'control' } | null> {
  const issuer = env.CONTROL_ISSUER
  if (!issuer) return null
  let email: string
  try {
    const { payload } = await jwtVerify(bearer, keysOf(issuer), {
      issuer,
      audience: `${env.BETTER_AUTH_URL}/mcp`,
      algorithms: ['ES256'],
      maxTokenAge: MAX_AGE_S,
    })
    if (payload.via !== 'control' || typeof payload.email !== 'string') return null
    email = payload.email.trim().toLowerCase()
  } catch {
    return null
  }
  const [found] = await db
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.email}) = ${email}`)
  return found ? { userId: found.id, clientId: 'control' } : null
}
