import type { CanvasRole } from './canvasRole.ts'

/**
 * The studio's client portal (server/clients.ts, Admin → Clients). With
 * STAFF_EMAIL_DOMAINS set, accounts on those domains are staff and every other
 * account is a client: a person a staff member put on one of a client's
 * canvases, who reviews it (view, play the prototype, comment, or edit when
 * staff allowed it) and does nothing else. No AI, no canvases of their own.
 * The rules here are pure, so the server and the tests read the same ones.
 */

/** One canvas a client's people are put on. */
export interface ClientCanvas {
  id: string
  name: string
}

/** One person of a client. `joined` once an account holds the address and
 *  has proven it; until then the row is a pending invite. */
export interface ClientPerson {
  id: string
  email: string
  role: CanvasRole
  joined: boolean
  name?: string
  invitedAt: number
  joinedAt?: number
}

export interface ClientSummary {
  id: string
  name: string
  createdAt: number
  canvases: ClientCanvas[]
  people: ClientPerson[]
}

/** The roles staff may give a client's people, least first. Comment is the default. */
export const CLIENT_ROLES: readonly CanvasRole[] = ['view', 'comment', 'edit']
export const DEFAULT_CLIENT_ROLE: CanvasRole = 'comment'

export const MAX_CLIENT_NAME = 80
/** People added in one go, so one paste cannot send hundreds of emails. */
export const MAX_PEOPLE_PER_ADD = 50

/** The part after the last @, lowercased. */
function emailDomain(email: string): string {
  const lowered = email.trim().toLowerCase()
  return lowered.slice(lowered.lastIndexOf('@') + 1)
}

/** A plausible address, lowercased, or null. Enough to catch a typo; the
 *  invite email and sign-up are the real check. */
export function cleanEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const email = value.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null
}

/** Addresses out of pasted text: commas, semicolons, spaces or new lines between
 *  them, "Name <address>" forms included. Invalid pieces come back separately. */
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

/** The query parameter of an invite link: `/c/<canvas>?invite=<address>`
 *  opens the sign-in page on sign-up with the address filled in. */
export const INVITE_PARAM = 'invite'

/** The invited address an invite link carries, or null. */
export function inviteEmailFrom(search: string): string | null {
  return cleanEmail(new URLSearchParams(search).get(INVITE_PARAM))
}

export function isStaffEmail(email: string, staffDomains: readonly string[]): boolean {
  return staffDomains.includes(emailDomain(email))
}

/** How an account is being made or signed in to, from better-auth's
 *  `validateUserInfo` source: 'credential' (email and password), a provider id
 *  ('microsoft', 'oidc', 'google'…), 'admin' (an instance admin's create-user
 *  call), or another better-auth method's own name. */
export type SignupMethod = string

/** Providers that prove a staff address: Microsoft, and an OIDC provider an
 *  operator configured (Entra ID behind generic SSO). */
const STAFF_METHODS = new Set(['microsoft', 'oidc'])
/** How a client may make their account: email and a password, or Microsoft
 *  for a company on Microsoft 365. */
const CLIENT_METHODS = new Set(['credential', 'microsoft'])

export interface SignupRefusal {
  code: 'SIGNUP_RESTRICTED' | 'STAFF_USE_MICROSOFT' | 'SIGNUP_METHOD_NOT_ALLOWED'
  message: string
}

export const STAFF_USE_MICROSOFT: SignupRefusal = {
  code: 'STAFF_USE_MICROSOFT',
  message: 'Playstack staff sign in with Microsoft.',
}

const METHOD_NOT_ALLOWED: SignupRefusal = {
  code: 'SIGNUP_METHOD_NOT_ALLOWED',
  message: 'Sign in with your email and a password, or with Microsoft.',
}

/** The sign-in methods the portal knows at all: anything else (Google, GitHub,
 *  Apple, a magic link) is refused for everyone. */
function portalMethod(method: SignupMethod): boolean {
  return method === 'credential' || STAFF_METHODS.has(method)
}

/**
 * Why an account may not be made, or null, with the portal on. Staff come in
 * through Microsoft or SSO, which prove the address (a typed-in staff address
 * proves nothing), unless neither is set up yet, when a password will do so
 * the studio is not locked out. Anyone else needs an invite from a client, and
 * comes in by email and password or Microsoft. An address in ADMIN_EMAILS that
 * is not on a staff domain is the operator's own way in.
 */
export function signupRefusal(input: {
  email: string
  method: SignupMethod
  staffDomains: readonly string[]
  adminEmails: readonly string[]
  invited: boolean
  /** is Microsoft or SSO sign-in configured? */
  staffProviderReady: boolean
}): SignupRefusal | null {
  const { email, method, staffDomains, adminEmails, invited, staffProviderReady } = input
  if (method === 'admin') return null
  if (!portalMethod(method)) return METHOD_NOT_ALLOWED
  const lowered = email.trim().toLowerCase()
  if (isStaffEmail(lowered, staffDomains)) {
    if (STAFF_METHODS.has(method) || !staffProviderReady) return null
    return STAFF_USE_MICROSOFT
  }
  if (adminEmails.includes(lowered)) return null
  if (!invited)
    return {
      code: 'SIGNUP_RESTRICTED',
      message: "This email hasn't been invited. Ask your Playstack contact to add you.",
    }
  if (!CLIENT_METHODS.has(method)) return METHOD_NOT_ALLOWED
  return null
}

/** Why a returning sign-in (or linking a provider to an account) is refused,
 *  or null: only the portal's own methods, and staff not by password once
 *  Microsoft or SSO is there to prove the address. */
export function signInRefusal(input: {
  email: string
  method: SignupMethod
  staffDomains: readonly string[]
  staffProviderReady: boolean
}): SignupRefusal | null {
  const { email, method, staffDomains, staffProviderReady } = input
  if (!portalMethod(method)) return METHOD_NOT_ALLOWED
  if (method === 'credential' && staffProviderReady && isStaffEmail(email, staffDomains)) return STAFF_USE_MICROSOFT
  return null
}

/* What a client account may not call, by path under /api. Everything to do
   with AI and agents, making canvases or workspaces, and the account-wide
   tools a reviewer has no use for. Canvas reads, comments and (where staff
   gave edit) the canvas's own editing routes stay open; each of those still
   checks the person's role on the canvas. */
const CLIENT_DENIED: readonly RegExp[] = [
  /* agents, models and the ways an outside agent connects */
  /^\/agent-keys(\/|$)/,
  /^\/agent-runners(\/|$)/,
  /^\/agent-allowance(\/|$)/,
  /^\/agents(\/|$)/,
  /^\/skills(\/|$)/,
  /^\/model-account(\/|$)/,
  /^\/custom-providers(\/|$)/,
  /^\/image-model(\/|$)/,
  /^\/image-descriptions(\/|$)/,
  /^\/local-agent(\/|$)/,
  /^\/mcp-consent(\/|$)/,
  /^\/mcp-connections(\/|$)/,
  /^\/cli(\/|$)/,
  /^\/editor(\/|$)/,
  /^\/tasks\/[^/]+\/feedback$/,
  /^\/feedback\/[^/]+\/retry$/,
  /^\/comments\/[^/]+\/retry$/,
  /^\/automations(\/|$)/,
  /^\/integrations(\/|$)/,
  /^\/github(\/|$)/,
  /^\/webhooks(\/|$)/,
  /^\/community(\/|$)/,
  /^\/billing(\/|$)/,
  /^\/fonts(\/|$)/,
  /^\/canvases\/[^/]+\/(cards|proposals|github|skills|agents|references|guidelines|sync-keys|sync-flow)(\/|$)/,
  /* bringing designs in from elsewhere (a website, a Storybook) is the studio's work */
  /^\/canvases\/[^/]+\/(import|storybook)(\/|$)/,
]

/** Calls a client may not make whatever the path's role check says: making or
 *  copying a canvas, claiming one, moving one, making a workspace. */
const CLIENT_DENIED_WRITES: readonly RegExp[] = [
  /^\/canvases$/,
  /^\/canvases\/[^/]+\/(duplicate|claim|workspace|folder)$/,
  /* publishing to the community gallery or as a workspace library (reading the
     library status is how the Layers panel marks updates, so reads stay) */
  /^\/canvases\/[^/]+\/(library|publish)(\/|$)/,
  /^\/workspaces(\/|$)/,
]

/** May a client account make this call? `path` is under /api (Express's
 *  req.path inside app.use('/api')). */
export function clientMayCall(method: string, path: string): boolean {
  if (CLIENT_DENIED.some((rule) => rule.test(path))) return false
  if (method !== 'GET' && CLIENT_DENIED_WRITES.some((rule) => rule.test(path))) return false
  return true
}
