import { and, eq, inArray } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from './db/index.ts'
import * as t from './db/schema.ts'
import * as authSchema from './db/auth-schema.ts'
import { env } from './env.ts'
import { store } from './store.ts'
import { mailerConfigured, sendMail } from './mailer.ts'
import { notifyUsers } from './userEvents.ts'
import { inviteLink, inviteToCanvas } from './canvasInvites.ts'
import type { Cause } from './events.ts'
import { BRAND } from '../shared/brand.ts'
import type { CanvasRole } from '../shared/canvasRole.ts'
import {
  CLIENT_ROLES,
  DEFAULT_CLIENT_ROLE,
  MAX_CLIENT_NAME,
  type ClientCanvas,
  type ClientPerson,
  type ClientSummary,
} from '../shared/clients.ts'

/**
 * The studio's clients (shared/clients.ts has the rules), kept in Admin → Clients. A client is
 * a company; staff put it on canvases and add its people by email, each at a role. Access is
 * p7's canvas invite (server/canvasInvites.ts): every person holds an invite to every canvas
 * of their client, which is a membership at once for an address an account has proven and
 * otherwise waits, and whose page sends a sign-in code. An address with an open canvas invite
 * and no team standing signs up as a client account (`newAccountKind` in server/auth.ts).
 *
 * Called from REST routes inside the request's operation (server/index.ts), so the store's
 * member writes have their transaction.
 */

function roleOf(value: string): CanvasRole {
  return CLIENT_ROLES.includes(value as CanvasRole) ? (value as CanvasRole) : DEFAULT_CLIENT_ROLE
}

/** The client's canvases that still exist, oldest first. */
async function canvasIdsOf(clientId: string): Promise<string[]> {
  const rows = await db
    .select({ canvasId: t.clientCanvases.canvasId, addedAt: t.clientCanvases.addedAt })
    .from(t.clientCanvases)
    .where(eq(t.clientCanvases.clientId, clientId))
  return rows
    .sort((a, b) => a.addedAt - b.addedAt)
    .map((r) => r.canvasId)
    .filter((id) => store.getCanvas(id))
}

/** Invite one address to the client's canvases at a role, or change the role its invites and
 *  memberships carry. Returns the account it joined, if one did. */
async function invite(
  canvasIds: string[],
  email: string,
  role: CanvasRole,
  by: { id: string; name: string },
): Promise<string | undefined> {
  let joined: string | undefined
  const cause: Cause = { name: by.name, userId: by.id }
  for (const canvasId of canvasIds) {
    const owner = store.getCanvas(canvasId)?.ownerId
    const made = await inviteToCanvas({ canvasId, email, role, invitedBy: by.id, cause })
    if (made.userId && made.userId !== owner) joined = made.userId
  }
  return joined
}

/** Take an address off a canvas: its invite goes, and an account of it stops being a member. */
async function uninvite(canvasId: string, email: string, userId: string | undefined): Promise<void> {
  await db.delete(t.canvasInvites).where(and(eq(t.canvasInvites.canvasId, canvasId), eq(t.canvasInvites.email, email)))
  if (userId) await store.removeMember(canvasId, userId)
}

/** Accounts holding these addresses, by address. */
async function accountsOf(emails: string[]): Promise<Map<string, { id: string; name: string }>> {
  if (!emails.length) return new Map()
  const rows = await db
    .select({ id: authSchema.user.id, name: authSchema.user.name, email: authSchema.user.email })
    .from(authSchema.user)
    .where(inArray(authSchema.user.email, emails))
  return new Map(rows.map((row) => [row.email.toLowerCase(), { id: row.id, name: row.name }]))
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
  const accounts = await accountsOf([...new Set(peopleRows.map((p) => p.email))])
  /* each person's invite to their client's first canvas, for its link */
  const firstCanvas = new Map<string, string>()
  for (const row of [...canvasRows].sort((a, b) => a.addedAt - b.addedAt))
    if (store.getCanvas(row.canvasId) && !firstCanvas.has(row.clientId)) firstCanvas.set(row.clientId, row.canvasId)
  const inviteRows = firstCanvas.size
    ? await db
        .select({ id: t.canvasInvites.id, canvasId: t.canvasInvites.canvasId, email: t.canvasInvites.email })
        .from(t.canvasInvites)
        .where(inArray(t.canvasInvites.canvasId, [...firstCanvas.values()]))
    : []
  const inviteOf = new Map(inviteRows.map((row) => [`${row.canvasId} ${row.email}`, row]))
  return clientRows
    .map((c) => {
      const canvases = canvasRows
        .filter((row) => row.clientId === c.id)
        .sort((a, b) => a.addedAt - b.addedAt)
        .flatMap((row): ClientCanvas[] => {
          const canvas = store.getCanvas(row.canvasId)
          return canvas ? [{ id: canvas.id, name: canvas.name }] : []
        })
      const first = firstCanvas.get(c.id)
      return {
        id: c.id,
        name: c.name,
        createdAt: c.createdAt,
        canvases,
        people: peopleRows
          .filter((row) => row.clientId === c.id)
          .sort((a, b) => a.invitedAt - b.invitedAt)
          .map((row): ClientPerson => {
            const account = accounts.get(row.email)
            const joined =
              !!account &&
              (!canvases.length ||
                canvases.some((canvas) => {
                  const held = store.getCanvas(canvas.id)
                  return held?.ownerId === account.id || !!held?.memberIds?.includes(account.id)
                }))
            const pending = !joined && first ? inviteOf.get(`${first} ${row.email}`) : undefined
            return {
              id: row.id,
              email: row.email,
              role: roleOf(row.role),
              joined,
              ...(account?.name ? { name: account.name } : {}),
              invitedAt: row.invitedAt,
              ...(pending ? { inviteUrl: inviteLink(pending) } : {}),
            }
          }),
      }
    })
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

async function exists(clientId: string): Promise<boolean> {
  const [found] = await db.select({ id: t.clients.id }).from(t.clients).where(eq(t.clients.id, clientId))
  return !!found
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

async function peopleOf(clientId: string) {
  return db.select().from(t.clientPeople).where(eq(t.clientPeople.clientId, clientId))
}

/** Delete a client: its people come off its canvases, their invites go, and its rows go. */
export async function deleteClient(id: string): Promise<ClientRefusal | null> {
  if (!(await exists(id))) return 'not_found'
  const canvasIds = await canvasIdsOf(id)
  const people = await peopleOf(id)
  const accounts = await accountsOf(people.map((p) => p.email))
  for (const person of people)
    for (const canvasId of canvasIds) await uninvite(canvasId, person.email, accounts.get(person.email)?.id)
  await db.transaction(async (tx) => {
    await tx.delete(t.clientPeople).where(eq(t.clientPeople.clientId, id))
    await tx.delete(t.clientCanvases).where(eq(t.clientCanvases.clientId, id))
    await tx.delete(t.clients).where(eq(t.clients.id, id))
  })
  const left = [...accounts.values()].map((a) => a.id)
  if (left.length) notifyUsers(left, { type: 'canvases' })
  return null
}

/** Put a canvas under a client: its people are invited to it at their roles. */
export async function attachCanvas(
  clientId: string,
  canvasId: string,
  by: { id: string; name: string },
): Promise<ClientRefusal | null> {
  if (!(await exists(clientId))) return 'not_found'
  if (!store.getCanvas(canvasId)) return 'canvas_not_found'
  const holder = await holderOf(canvasId)
  if (holder === clientId) return null
  if (holder) return 'canvas_taken'
  await db.insert(t.clientCanvases).values({ clientId, canvasId, addedAt: Date.now() })
  const joined: string[] = []
  for (const person of await peopleOf(clientId)) {
    const account = await invite([canvasId], person.email, roleOf(person.role), by)
    if (account) joined.push(account)
  }
  if (joined.length) notifyUsers(joined, { type: 'canvases' })
  return null
}

/** Take a canvas from a client: its people come off it and their invites to it go. */
export async function detachCanvas(clientId: string, canvasId: string): Promise<ClientRefusal | null> {
  const deleted = await db
    .delete(t.clientCanvases)
    .where(and(eq(t.clientCanvases.clientId, clientId), eq(t.clientCanvases.canvasId, canvasId)))
    .returning({ canvasId: t.clientCanvases.canvasId })
  if (!deleted.length) return 'not_found'
  const people = await peopleOf(clientId)
  const accounts = await accountsOf(people.map((p) => p.email))
  for (const person of people) await uninvite(canvasId, person.email, accounts.get(person.email)?.id)
  const left = [...accounts.values()].map((a) => a.id)
  if (left.length) notifyUsers(left, { type: 'canvases' })
  return null
}

export interface AddPeopleResult {
  /** added now, joined or invited */
  added: string[]
  /** already people of this client */
  existing: string[]
  /** whether the invited were emailed their link; otherwise staff pass it on */
  emailed: boolean
}

/** Whether invites are emailed here: a mailer, and the share emails switched on
 *  (NOTIFICATION_EMAILS, off in production, where staff send the link themselves). */
export function emailsInvites(): boolean {
  return mailerConfigured && env.NOTIFICATION_EMAILS
}

/**
 * Add people to a client by email at a role. Each is invited to every canvas of the client: an
 * address an account holds and has proven joins at once, any other waits for its invite to be
 * taken up. Rows for one client and address are unique, so a repeat is reported, not doubled.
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
  const canvasIds = client.canvases.map((c) => c.id)
  const joined: string[] = []
  for (const email of fresh) {
    await db
      .insert(t.clientPeople)
      .values({ id: nanoid(12), clientId, email, role, invitedBy: by.id, invitedAt: Date.now() })
      .onConflictDoNothing()
    const account = await invite(canvasIds, email, role, by)
    if (account) joined.push(account)
  }
  if (joined.length) notifyUsers(joined, { type: 'canvases' })
  if (emailsInvites() && fresh.length) {
    const now = await getClient(clientId)
    for (const person of now?.people.filter((p) => fresh.includes(p.email)) ?? [])
      void sendMail(inviteMail(now!, person, by.name)).catch((err: unknown) =>
        console.error('[clients] invite email failed', err),
      )
  }
  return { added: fresh, existing: emails.filter((email) => known.has(email)), emailed: emailsInvites() }
}

/** Change what one person may do on the client's canvases: their invites and memberships. */
export async function setPersonRole(
  clientId: string,
  personId: string,
  role: CanvasRole,
  by: { id: string; name: string },
): Promise<ClientRefusal | null> {
  const updated = await db
    .update(t.clientPeople)
    .set({ role })
    .where(and(eq(t.clientPeople.id, personId), eq(t.clientPeople.clientId, clientId)))
    .returning({ email: t.clientPeople.email })
  const [row] = updated
  if (!row) return 'not_found'
  await invite(await canvasIdsOf(clientId), row.email, role, by)
  return null
}

/** Take a person off the client: off its canvases, and their invites gone. */
export async function removePerson(clientId: string, personId: string): Promise<ClientRefusal | null> {
  const deleted = await db
    .delete(t.clientPeople)
    .where(and(eq(t.clientPeople.id, personId), eq(t.clientPeople.clientId, clientId)))
    .returning({ email: t.clientPeople.email })
  const [row] = deleted
  if (!row) return 'not_found'
  const account = (await accountsOf([row.email])).get(row.email)
  for (const canvasId of await canvasIdsOf(clientId)) await uninvite(canvasId, row.email, account?.id)
  if (account) notifyUsers([account.id], { type: 'canvases' })
  return null
}

/** Invite a person who has not joined again: their invites' 30 days start over (and they are
 *  emailed where invites are). Answers their link. */
export async function reinvite(
  clientId: string,
  personId: string,
  by: { id: string; name: string },
): Promise<{ url?: string } | ClientRefusal | 'joined'> {
  const client = await getClient(clientId)
  const person = client?.people.find((p) => p.id === personId)
  if (!client || !person) return 'not_found'
  if (person.joined) return 'joined'
  await invite(
    client.canvases.map((c) => c.id),
    person.email,
    person.role,
    by,
  )
  const now = (await getClient(clientId))?.people.find((p) => p.id === personId)
  if (now && emailsInvites()) await sendMail(inviteMail(client, now, by.name))
  return now?.inviteUrl ? { url: now.inviteUrl } : {}
}

/* ---- the email, where invites are emailed ---- */

const ROLE_LINE: Record<CanvasRole, string> = {
  view: 'You can look through the designs and click through the prototype.',
  comment: 'You can look through the designs, click through the prototype and leave comments.',
  edit: 'You can look through the designs and leave comments.',
}

function inviteMail(client: ClientSummary, person: ClientPerson, inviter: string) {
  const link = person.inviteUrl ?? `${env.BETTER_AUTH_URL}/`
  return {
    to: person.email,
    subject: `${inviter} invited you to review ${client.name} on ${BRAND.company}`,
    text: `Hi,\n\n${inviter} from ${BRAND.company} has invited you to review the designs for ${client.name}. ${ROLE_LINE[person.role]}\n\nOpen the invite, and we'll email you a code to sign in with:\n${link}\n\nIf you weren't expecting this, you can ignore this email.\n`,
  }
}
