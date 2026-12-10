import type { CanvasRole } from './canvasRole.ts'

/**
 * The studio's client portal (server/clients.ts, server/clientCompanies.ts, Admin → Clients).
 * With STAFF_EMAIL_DOMAINS set, accounts on those domains are staff: they sign in with
 * Microsoft or SSO and keep a list of clients, each a company with canvases and the people
 * who review them. Those people are client accounts (`user.client`, server/auth.ts): they
 * view, play the prototype and comment on what they were put on, and nothing else. The rules
 * here are pure, so the server and the tests read the same ones.
 */

/** One canvas a client's people are put on. */
export interface ClientCanvas {
  id: string
  name: string
}

/** One person of a client. `joined` once an account holds the address and is a member of the
 *  client's canvases; until then they hold an invite, whose link (`inviteUrl`) staff pass on. */
export interface ClientPerson {
  id: string
  email: string
  role: CanvasRole
  joined: boolean
  name?: string
  invitedAt: number
  /** the invite page for the client's first canvas, while the person has not joined */
  inviteUrl?: string
}

export interface ClientSummary {
  id: string
  name: string
  createdAt: number
  canvases: ClientCanvas[]
  people: ClientPerson[]
}

/** The roles staff may give a client's people, least first. A client account never holds the
 *  edit role (`capClientRole` in server/access.ts), so it is not offered. */
export const CLIENT_ROLES: readonly CanvasRole[] = ['view', 'comment']
export const DEFAULT_CLIENT_ROLE: CanvasRole = 'comment'

export const MAX_CLIENT_NAME = 80
/** People added in one go, so one paste cannot make hundreds of invites. */
export const MAX_PEOPLE_PER_ADD = 50

/** The part after the last @, lowercased. */
function emailDomain(email: string): string {
  const lowered = email.trim().toLowerCase()
  return lowered.slice(lowered.lastIndexOf('@') + 1)
}

/** A plausible address, lowercased, or null. Enough to catch a typo; the invite is the real
 *  check. */
export function cleanEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null
}

/** Addresses out of pasted text: commas, semicolons, spaces or new lines between them,
 *  "Name <address>" forms included. Invalid pieces come back separately. */
export function parseEmailList(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = []
  const invalid: string[] = []
  for (const piece of text.split(/[\s,;]+/)) {
    const bare = piece.replace(/^<|>$/g, '').trim()
    if (!bare) continue
    const email = cleanEmail(bare)
    if (email) {
      if (!emails.includes(email)) emails.push(email)
    } else if (bare.includes('@')) invalid.push(bare)
  }
  return { emails, invalid }
}

export function isStaffEmail(email: string, staffDomains: readonly string[]): boolean {
  return staffDomains.includes(emailDomain(email))
}

/** How an account is being made or signed in to: 'credential' (email and password),
 *  'email-otp' (a code by email), a provider id ('microsoft', 'oidc', 'google'…), 'admin'
 *  (an instance admin's create-user call), or another better-auth method's own name. */
export type SignInMethod = string

/** Providers that prove a staff address: Microsoft, and an OIDC provider an operator
 *  configured (Entra ID behind generic SSO). */
const STAFF_PROVIDERS = new Set(['microsoft', 'oidc'])
/** How a client signs in: a code by email (what an invite's page sends), a password, or
 *  Microsoft for a company on Microsoft 365. */
const CLIENT_METHODS = new Set(['email-otp', 'credential', 'microsoft'])

export interface SignInRefusal {
  code: 'STAFF_USE_MICROSOFT' | 'SIGNUP_METHOD_NOT_ALLOWED'
  message: string
}

const STAFF_USE_MICROSOFT: SignInRefusal = {
  code: 'STAFF_USE_MICROSOFT',
  message: 'Playstack staff sign in with Microsoft.',
}

const METHOD_NOT_ALLOWED: SignInRefusal = {
  code: 'SIGNUP_METHOD_NOT_ALLOWED',
  message: 'Sign in with a code sent to your email, or with Microsoft.',
}

/**
 * Why an account may not be made or signed in to this way, or null, with the portal on. Who
 * may have an account at all is decided apart (`newAccountKind` in server/auth.ts: invite
 * only). Staff come in through Microsoft or SSO, which prove the address (a typed-in staff
 * address proves nothing), unless neither is set up yet, when a password or a code will do so
 * the studio is not locked out. Everyone else comes in by a code, a password or Microsoft.
 * Google, GitHub, Apple and anything else are refused for everyone.
 */
export function signInRefusal(input: {
  email: string
  method: SignInMethod
  staffDomains: readonly string[]
  /** is Microsoft or SSO sign-in configured? */
  staffProviderReady: boolean
}): SignInRefusal | null {
  const { email, method, staffDomains, staffProviderReady } = input
  if (method === 'admin') return null
  if (email && isStaffEmail(email, staffDomains)) {
    if (STAFF_PROVIDERS.has(method)) return null
    if (!staffProviderReady && CLIENT_METHODS.has(method)) return null
    return CLIENT_METHODS.has(method) ? STAFF_USE_MICROSOFT : METHOD_NOT_ALLOWED
  }
  if (CLIENT_METHODS.has(method)) return null
  /* SSO is the studio's own identity provider: before an address is known (a provider
     button), it may go ahead and the address it brings back is judged then */
  if (method === 'oidc' && !email) return null
  return METHOD_NOT_ALLOWED
}

/** Why an account may not move its sign-in email to `to`, or null: a client may not take a
 *  staff address (a staff address is proven by Microsoft, not by a change of email), and staff
 *  may not leave the staff domains (a leaver could keep the account after the mailbox goes). */
export function emailChangeRefusal(input: {
  from: string
  to: string
  client: boolean
  staffDomains: readonly string[]
}): SignInRefusal | null {
  const { from, to, client, staffDomains } = input
  const toStaff = isStaffEmail(to, staffDomains)
  if (client) return toStaff ? STAFF_USE_MICROSOFT : null
  if (isStaffEmail(from, staffDomains) && !toStaff)
    return { code: 'STAFF_USE_MICROSOFT', message: 'Playstack staff keep a Playstack email address.' }
  return null
}
