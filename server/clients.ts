import { and, eq, inArray, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from './db/index.ts'
import * as t from './db/schema.ts'
import * as authSchema from './db/auth-schema.ts'
import { env } from './env.ts'
import { store } from './store.ts'
import { isAdmin } from './access.ts'
import { mailerConfigured, sendMail } from './mailer.ts'
import { canvasLink } from './links.ts'
import { notifyUsers } from './userEvents.ts'
import { isCanvasRole, type CanvasRole } from '../shared/canvasRole.ts'
import {
  DEFAULT_CLIENT_ROLE,
  INVITE_PARAM,
  MAX_CLIENT_NAME,
  isStaffEmail,
  type ClientCanvas,
  type ClientPerson,
  type ClientSummary,
} from '../shared/clients.ts'

/**
 * The studio's clients (shared/clients.ts has the rules). A client is a
 * company; staff put it on canvases and add its people by email, each with a
 * role. Access is the canvas's own membership: a person whose address an
 * account holds, and has proven, is a member of every canvas of the client at
 * their role, written through the store like any canvas invite, so the access
 * gate, the room and the canvas list need nothing new. A person without an
 * account yet is a pending row, which is also the only way a non-staff address
 * may sign up (server/auth.ts), and is honoured once the address is proven.
 *
 * Called from REST routes and better-auth's hooks, both inside the request's
 * operation (server/index.ts opens one before the auth mount), so the store's
 * member writes have their transaction.
 */

const STAFF_DOMAINS = env.STAFF_EMAIL_DOMAINS.map((d) => d.toLowerCase().replace(/^@/, '')).filter(Boolean)

/** Is the client portal on (STAFF_EMAIL_DOMAINS set)? Off, nothing here
 *  restricts anyone, and Admin → Clients is an admin's tool. */
export function clientPortalOn(): boolean {
  return STAFF_DOMAINS.length > 0
}

export function staffDomains(): readonly string[] {
  return STAFF_DOMAINS
}

type Account = { email?: string | null; role?: string | null } | undefined

/** Staff: an instance admin, or (portal on) an account on a staff domain. */
export function isStaff(user: Account): boolean {
  if (!user) return false
  if (isAdmin(user)) return true
  return clientPortalOn() && !!user.email && isStaffEmail(user.email, STAFF_DOMAINS)
}

/** A client account: portal on and not staff. Reviews what it was put on, nothing else. */
export function isClientAccount(user: Account): boolean {
  return clientPortalOn() && !!user && !isStaff(user)
}

/** May an account's address be taken as its owner's? A verified one, or any
 *  in local development without a mailer, where nothing can be verified (the
 *  line workspace invites and ADMIN_EMAILS draw too). */
function proven(emailVerified: boolean): boolean {
  return emailVerified || (!mailerConfigured && !env.isProduction)
}

function roleOf(value: string): CanvasRole {
  return isCanvasRole(value) ? value : DEFAULT_CLIENT_ROLE
}

/** Is there an invite (pending or taken) for this address? */
export async function isInvited(email: string): Promise<boolean> {
  const [row] = await db
    .select({ id: t.clientPeople.id })
    .from(t.clientPeople)
    .where(eq(t.clientPeople.email, email.trim().toLowerCase()))
    .limit(1)
  return !!row
}

/** The client's canvases that still exist. */
async function canvasIdsOf(clientId: string): Promise<string[]> {
  const rows = await db
    .select({ canvasId: t.clientCanvases.canvasId })
    .from(t.clientCanvases)
    .where(eq(t.clientCanvases.clientId, clientId))
  return rows.map((r) => r.canvasId).filter((id) => store.getCanvas(id))
}

/** Put a person on a canvas at a role, or change the role they hold there. */
async function grant(canvasId: string, userId: string, role: CanvasRole, by: string): Promise<void> {
  const canvas = store.getCanvas(canvasId)
  if (!canvas || canvas.ownerId === userId) return
  if (canvas.memberIds?.includes(userId)) await store.setMemberRole(canvasId, userId, role)
  else await store.addMember(canvasId, userId, by, role)
}

/**
 * Honour the invites for an address an account has just proven: at sign-up
 * through a provider (verified on arrival), on email verification, or when an
 * email change lands. Each pending row of the address is taken by the account
 * and its client's canvases open to it at the row's role.
 */
export async function claimInvites(userId: string, email: string, emailVerified: boolean): Promise<void> {
  if (!proven(emailVerified)) return
  const rows = await db
    .select()
    .from(t.clientPeople)
    .where(and(eq(t.clientPeople.email, email.trim().toLowerCase()), isNull(t.clientPeople.userId)))
  if (!rows.length) return
  for (const row of rows) {
    await db.update(t.clientPeople).set({ userId, joinedAt: Date.now() }).where(eq(t.clientPeople.id, row.id))
    for (const canvasId of await canvasIdsOf(row.clientId))
      await grant(canvasId, userId, roleOf(row.role), row.invitedBy)
  }
  notifyUsers([userId], { type: 'canvases' })
}

/** Where a client account lands after signing up: its first client canvas. */
export async function firstClientCanvasOf(userId: string): Promise<string | null> {
  const rows = await db
    .select({ clientId: t.clientPeople.clientId })
    .from(t.clientPeople)
    .where(eq(t.clientPeople.userId, userId))
  for (const { clientId } of rows) {
    const [first] = await canvasIdsOf(clientId)
    if (first) return first
  }
  return null
}

/* ---- reading, for Admin → Clients ---- */

async function summaries(clientIds?: string[]): Promise<ClientSummary[]> {
  const scope = clientIds ? (clientIds.length ? clientIds : ['']) : null
  const [clientRows, canvasRows, peopleRows] = await Promise.all([
    scope ? db.select().from(t.clients).where(inArray(t.clients.id, scope)) : db.select().from(t.clients),
    scope
      ? db.select().from(t.clientCanvases).where(inArray(t.clientCanvases.clientId, scope))
      : db.select().from(t.clientCanvases),
    scope
      ? db.select().from(t.clientPeople).where(inArray(t.clientPeople.clientId, scope))
      : db.select().from(t.clientPeople),
  ])
  const userIds = [...new Set(peopleRows.map((p) => p.userId).filter((id): id is string => !!id))]
  const users = userIds.length
    ? await db
        .select({ id: authSchema.user.id, name: authSchema.user.name })
        .from(authSchema.user)
        .where(inArray(authSchema.user.id, userIds))
    : []
  const names = new Map(users.map((u) => [u.id, u.name]))
  return clientRows
    .map((c) => ({
      id: c.id,
      name: c.name,
      createdAt: c.createdAt,
      canvases: canvasRows
        .filter((row) => row.clientId === c.id)
        .sort((a, b) => a.addedAt - b.addedAt)
        .flatMap((row): ClientCanvas[] => {
          const canvas = store.getCanvas(row.canvasId)
          return canvas ? [{ id: canvas.id, name: canvas.name }] : []
        }),
      people: peopleRows
        .filter((row) => row.clientId === c.id)
        .sort((a, b) => a.invitedAt - b.invitedAt)
        .map((row): ClientPerson => ({
          id: row.id,
          email: row.email,
          role: roleOf(row.role),
          joined: !!row.userId,
          ...(row.userId && names.get(row.userId) ? { name: names.get(row.userId) } : {}),
          invitedAt: row.invitedAt,
          ...(row.joinedAt ? { joinedAt: row.joinedAt } : {}),
        })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function listClients(): Promise<ClientSummary[]> {
  return summaries()
}

export async function getClient(id: string): Promise<ClientSummary | null> {
  const [found] = await summaries([id])
  return found ?? null
}

/* ---- writing ---- */

export type ClientRefusal = 'not_found' | 'canvas_not_found' | 'canvas_taken' | 'invalid_name'

function cleanName(value: unknown): string | null {
  const name = typeof value === 'string' ? value.trim().slice(0, MAX_CLIENT_NAME) : ''
  return name || null
}

/** Which client holds a canvas, if any. */
async function holderOf(canvasId: string): Promise<string | null> {
  const [row] = await db
    .select({ clientId: t.clientCanvases.clientId })
    .from(t.clientCanvases)
    .where(eq(t.clientCanvases.canvasId, canvasId))
  return row?.clientId ?? null
}

export async function createClient(
  input: { name: unknown; canvasId?: unknown },
  by: string,
): Promise<{ client: ClientSummary } | { refusal: ClientRefusal }> {
  const name = cleanName(input.name)
  if (!name) return { refusal: 'invalid_name' }
  const canvasId = typeof input.canvasId === 'string' && input.canvasId ? input.canvasId : null
  if (canvasId) {
    if (!store.getCanvas(canvasId)) return { refusal: 'canvas_not_found' }
    if (await holderOf(canvasId)) return { refusal: 'canvas_taken' }
  }
  const id = nanoid(12)
  const now = Date.now()
  await db.transaction(async (tx) => {
    await tx.insert(t.clients).values({ id, name, createdBy: by, createdAt: now })
    if (canvasId) await tx.insert(t.clientCanvases).values({ clientId: id, canvasId, addedAt: now })
  })
  const client = await getClient(id)
  return client ? { client } : { refusal: 'not_found' }
}

export async function renameClient(id: string, value: unknown): Promise<ClientRefusal | null> {
  const name = cleanName(value)
  if (!name) return 'invalid_name'
  const updated = await db.update(t.clients).set({ name }).where(eq(t.clients.id, id)).returning({ id: t.clients.id })
  return updated.length ? null : 'not_found'
}

/** Joined people of a client, with their account and role. */
async function joinedPeople(clientId: string) {
  const rows = await db.select().from(t.clientPeople).where(eq(t.clientPeople.clientId, clientId))
  return rows.flatMap((row) => (row.userId ? [{ ...row, userId: row.userId }] : []))
}

/** Delete a client: its people come off its canvases, and its rows go. */
export async function deleteClient(id: string): Promise<ClientRefusal | null> {
  const [found] = await db.select({ id: t.clients.id }).from(t.clients).where(eq(t.clients.id, id))
  if (!found) return 'not_found'
  const canvasIds = await canvasIdsOf(id)
  for (const person of await joinedPeople(id))
    for (const canvasId of canvasIds) await store.removeMember(canvasId, person.userId)
  await db.transaction(async (tx) => {
    await tx.delete(t.clientPeople).where(eq(t.clientPeople.clientId, id))
    await tx.delete(t.clientCanvases).where(eq(t.clientCanvases.clientId, id))
    await tx.delete(t.clients).where(eq(t.clients.id, id))
  })
  return null
}

/** Put a canvas under a client: its joined people get it at their roles. */
export async function attachCanvas(clientId: string, canvasId: string, by: string): Promise<ClientRefusal | null> {
  const [found] = await db.select({ id: t.clients.id }).from(t.clients).where(eq(t.clients.id, clientId))
  if (!found) return 'not_found'
  if (!store.getCanvas(canvasId)) return 'canvas_not_found'
  const holder = await holderOf(canvasId)
  if (holder === clientId) return null
  if (holder) return 'canvas_taken'
  await db.insert(t.clientCanvases).values({ clientId, canvasId, addedAt: Date.now() })
  const people = await joinedPeople(clientId)
  for (const person of people) await grant(canvasId, person.userId, roleOf(person.role), by)
  if (people.length)
    notifyUsers(
      people.map((p) => p.userId),
      { type: 'canvases' },
    )
  return null
}

/** Take a canvas from a client: its people come off it. */
export async function detachCanvas(clientId: string, canvasId: string): Promise<ClientRefusal | null> {
  const deleted = await db
    .delete(t.clientCanvases)
    .where(and(eq(t.clientCanvases.clientId, clientId), eq(t.clientCanvases.canvasId, canvasId)))
    .returning({ canvasId: t.clientCanvases.canvasId })
  if (!deleted.length) return 'not_found'
  const people = await joinedPeople(clientId)
  for (const person of people) await store.removeMember(canvasId, person.userId)
  if (people.length)
    notifyUsers(
      people.map((p) => p.userId),
      { type: 'canvases' },
    )
  return null
}

export interface AddPeopleResult {
  /** added now, joined or pending */
  added: string[]
  /** already people of this client */
  existing: string[]
  /** whether pending people were emailed an invite */
  emailed: boolean
}

/**
 * Add people to a client by email at a role. An address an account holds and
 * has proven joins at once (its client's canvases open to it); any other is a
 * pending invite, emailed a sign-up link when a mailer is set up. Rows for one
 * client and address are unique, so a repeat is reported, not doubled.
 */
export async function addPeople(
  clientId: string,
  emails: string[],
  role: CanvasRole,
  by: { id: string; name: string },
): Promise<AddPeopleResult | ClientRefusal> {
  const client = await getClient(clientId)
  if (!client) return 'not_found'
  const known = new Set(client.people.map((p) => p.email))
  const fresh = emails.filter((email) => !known.has(email))
  const accounts = fresh.length
    ? await db
        .select({ id: authSchema.user.id, email: authSchema.user.email, emailVerified: authSchema.user.emailVerified })
        .from(authSchema.user)
        .where(inArray(authSchema.user.email, fresh))
    : []
  const accountOf = new Map(accounts.map((a) => [a.email.toLowerCase(), a]))
  const canvasIds = client.canvases.map((c) => c.id)
  const joined: string[] = []
  for (const email of fresh) {
    const account = accountOf.get(email)
    const taker = account && proven(account.emailVerified) ? account.id : null
    const now = Date.now()
    await db
      .insert(t.clientPeople)
      .values({
        id: nanoid(12),
        clientId,
        email,
        role,
        userId: taker,
        invitedBy: by.id,
        invitedAt: now,
        joinedAt: taker ? now : null,
      })
      .onConflictDoNothing()
    if (taker) {
      for (const canvasId of canvasIds) await grant(canvasId, taker, role, by.id)
      joined.push(taker)
    }
    void sendMail(peopleMail({ email, joined: !!taker, client, inviter: by.name })).catch((err: unknown) =>
      console.error('[clients] invite email failed', err),
    )
  }
  if (joined.length) notifyUsers(joined, { type: 'canvases' })
  return { added: fresh, existing: emails.filter((email) => known.has(email)), emailed: mailerConfigured }
}

/** Change what one person may do on the client's canvases. */
export async function setPersonRole(
  clientId: string,
  personId: string,
  role: CanvasRole,
): Promise<ClientRefusal | null> {
  const updated = await db
    .update(t.clientPeople)
    .set({ role })
    .where(and(eq(t.clientPeople.id, personId), eq(t.clientPeople.clientId, clientId)))
    .returning({ userId: t.clientPeople.userId })
  const [row] = updated
  if (!row) return 'not_found'
  if (row.userId)
    for (const canvasId of await canvasIdsOf(clientId)) await store.setMemberRole(canvasId, row.userId, role)
  return null
}

/** Take a person off the client: off its canvases, and their invite gone. */
export async function removePerson(clientId: string, personId: string): Promise<ClientRefusal | null> {
  const deleted = await db
    .delete(t.clientPeople)
    .where(and(eq(t.clientPeople.id, personId), eq(t.clientPeople.clientId, clientId)))
    .returning({ userId: t.clientPeople.userId })
  const [row] = deleted
  if (!row) return 'not_found'
  if (row.userId) {
    for (const canvasId of await canvasIdsOf(clientId)) await store.removeMember(canvasId, row.userId)
    notifyUsers([row.userId], { type: 'canvases' })
  }
  return null
}

/** Send a pending person their invite again. */
export async function resendInvite(
  clientId: string,
  personId: string,
  inviter: string,
): Promise<ClientRefusal | 'joined' | null> {
  const client = await getClient(clientId)
  const person = client?.people.find((p) => p.id === personId)
  if (!client || !person) return 'not_found'
  if (person.joined) return 'joined'
  await sendMail(peopleMail({ email: person.email, joined: false, client, inviter }))
  return null
}

/* ---- the emails ---- */

const ROLE_LINE: Record<CanvasRole, string> = {
  view: 'You can look through the designs and click through the prototype.',
  comment: 'You can look through the designs, click through the prototype and leave comments.',
  edit: 'You can look through the designs, leave comments and make changes.',
}

/** The link a person opens: the client's first canvas (the sign-in page, set
 *  to sign up with their address, while they are signed out), else the app. */
function openLink(client: ClientSummary, email: string, joined: boolean): string {
  const first = client.canvases[0]
  if (!first) return `${env.BETTER_AUTH_URL}/`
  return joined ? canvasLink(first.id) : `${canvasLink(first.id)}?${new URLSearchParams({ [INVITE_PARAM]: email })}`
}

function peopleMail(input: { email: string; joined: boolean; client: ClientSummary; inviter: string }) {
  const { email, joined, client, inviter } = input
  const person = client.people.find((p) => p.email === email)
  const role = person?.role ?? DEFAULT_CLIENT_ROLE
  const link = openLink(client, email, joined)
  const steps = joined
    ? `Open the designs:\n${link}`
    : `Create your account with this email address (${email}), then you'll go straight to the designs:\n${link}`
  return {
    to: email,
    subject: `${inviter} invited you to review ${client.name} on Playstack`,
    text: `Hi,\n\n${inviter} from Playstack has invited you to review the designs for ${client.name}. ${ROLE_LINE[role]}\n\n${steps}\n\nIf you weren't expecting this, you can ignore this email.\n`,
  }
}
