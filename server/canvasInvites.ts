import { createHmac, timingSafeEqual } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from './db/index.ts'
import * as t from './db/schema.ts'
import * as authSchema from './db/auth-schema.ts'
import { emitAfterCommit, type Cause } from './events.ts'
import { env } from './env.ts'
import { outsideOperation } from './journal.ts'
import { mailerConfigured } from './mailer.ts'
import { store } from './store.ts'
import { isCanvasRole, type CanvasRole } from '../shared/canvasRole.ts'

/**
 * Invites to a canvas by email, for an address with or without an account. The invite is a
 * row (`canvas_invites`); the membership it stands for is made once the address is proven:
 * when an account with that verified email is created, when it verifies, or when a signed-in
 * account of that address opens the invite page. An address that already has an account is
 * made a member at once, as before, and still gets a link.
 *
 * The link (`/invite/<token>`) names the canvas and the address and signs nobody in: the
 * page it opens sends a sign-in code to the address. The token is the row's id and an HMAC
 * of it under the auth secret, so nothing a database read gives away opens an invite.
 */

const INVITE_DAYS = 30
const INVITE_MS = INVITE_DAYS * 24 * 60 * 60 * 1000

export interface CanvasInvite {
  id: string
  canvasId: string
  email: string
  role: CanvasRole
  name?: string
  invitedBy: string
  createdAt: number
  expiresAt: number
  acceptedAt?: number
}

type Row = typeof t.canvasInvites.$inferSelect

function fromRow(row: Row): CanvasInvite {
  return {
    id: row.id,
    canvasId: row.canvasId,
    email: row.email,
    role: isCanvasRole(row.role) ? row.role : 'comment',
    ...(row.name ? { name: row.name } : {}),
    invitedBy: row.invitedBy,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    ...(row.acceptedAt ? { acceptedAt: row.acceptedAt } : {}),
  }
}

const sign = (id: string) =>
  createHmac('sha256', env.BETTER_AUTH_SECRET).update(`canvas-invite:${id}`).digest('base64url')

const inviteToken = (invite: Pick<CanvasInvite, 'id'>) => `${invite.id}.${sign(invite.id)}`

export const inviteLink = (invite: Pick<CanvasInvite, 'id'>) => `${env.BETTER_AUTH_URL}/invite/${inviteToken(invite)}`

/** The invite a link's token names, expired or not; nothing for a token we did not sign. */
export async function inviteByToken(token: string): Promise<CanvasInvite | undefined> {
  const [id, mac] = token.split('.')
  if (!id || !mac) return undefined
  const given = Buffer.from(mac)
  const wanted = Buffer.from(sign(id))
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return undefined
  const [row] = await db.select().from(t.canvasInvites).where(eq(t.canvasInvites.id, id))
  return row && fromRow(row)
}

export const isExpired = (invite: CanvasInvite, now = Date.now()) => invite.expiresAt <= now

/** Invite an address to a canvas, or invite it again: one row per canvas and address, whose
 *  30 days start over. An account of that address is made a member now. */
export async function inviteToCanvas(input: {
  canvasId: string
  email: string
  role: CanvasRole
  invitedBy: string
  name?: string
  /** who is inviting, for the event when the address joins at once */
  cause?: Cause
}): Promise<{ invite: CanvasInvite; userId?: string; isNew: boolean }> {
  const email = input.email.trim().toLowerCase()
  const now = Date.now()
  const [account] = await db
    .select({ id: authSchema.user.id, emailVerified: authSchema.user.emailVerified })
    .from(authSchema.user)
    .where(eq(authSchema.user.email, email))
  const name = input.name?.trim() || null
  /* only a proven address is made a member now; an unproven account's invite waits, as a
     new address's does. Without a mailer nobody can prove one, and development takes it. */
  const proven = !!account && (account.emailVerified || (!mailerConfigured && !env.isProduction))
  const [row] = await db
    .insert(t.canvasInvites)
    .values({
      id: nanoid(16),
      canvasId: input.canvasId,
      email,
      role: input.role,
      name,
      invitedBy: input.invitedBy,
      createdAt: now,
      expiresAt: now + INVITE_MS,
      acceptedAt: proven ? now : null,
    })
    .onConflictDoUpdate({
      target: [t.canvasInvites.canvasId, t.canvasInvites.email],
      /* inviting again opens the invite again, for someone removed since */
      set: {
        role: input.role,
        invitedBy: input.invitedBy,
        expiresAt: now + INVITE_MS,
        acceptedAt: proven ? now : null,
        ...(name ? { name } : {}),
      },
    })
    .returning()
  if (!row) throw new Error('the invite could not be stored')
  const invite = fromRow(row)
  if (!account || !proven) return { invite, isNew: row.createdAt === now }
  const canvas = store.getCanvas(input.canvasId)
  const isNew = !!canvas && canvas.ownerId !== account.id && !canvas.memberIds?.includes(account.id)
  if (isNew) {
    await store.addMember(input.canvasId, account.id, input.invitedBy, input.role)
    announceAccepted(invite, input.cause ?? { name: invite.name ?? invite.email, userId: account.id })
  } else await store.setMemberRole(input.canvasId, account.id, input.role)
  return { invite, userId: account.id, isNew }
}

/** Is this address that account's own: an owner is not invited to their canvas. */
export async function isAccountOf(userId: string, email: string): Promise<boolean> {
  const [row] = await db
    .select({ email: authSchema.user.email })
    .from(authSchema.user)
    .where(eq(authSchema.user.id, userId))
  return row?.email.toLowerCase() === email.trim().toLowerCase()
}

/** A canvas's invites nobody has taken up yet, newest first. */
export async function pendingInvites(canvasId: string): Promise<CanvasInvite[]> {
  const rows = await db
    .select()
    .from(t.canvasInvites)
    .where(and(eq(t.canvasInvites.canvasId, canvasId), isNull(t.canvasInvites.acceptedAt)))
  return rows.map(fromRow).sort((a, b) => b.createdAt - a.createdAt)
}

/** Withdraw an invite nobody has taken up. False when there is none. */
export async function revokeInvite(canvasId: string, inviteId: string): Promise<boolean> {
  const gone = await db
    .delete(t.canvasInvites)
    .where(
      and(eq(t.canvasInvites.id, inviteId), eq(t.canvasInvites.canvasId, canvasId), isNull(t.canvasInvites.acceptedAt)),
    )
    .returning({ id: t.canvasInvites.id })
  return gone.length > 0
}

/** Whether an address has an invite it could still take up: what lets it sign up. */
export async function hasOpenInvite(email: string): Promise<CanvasInvite | undefined> {
  const [row] = await db
    .select()
    .from(t.canvasInvites)
    .where(
      and(
        eq(t.canvasInvites.email, email.trim().toLowerCase()),
        isNull(t.canvasInvites.acceptedAt),
        gt(t.canvasInvites.expiresAt, Date.now()),
      ),
    )
  return row && fromRow(row)
}

async function accept(invite: CanvasInvite, userId: string): Promise<void> {
  /* a canvas deleted since leaves nothing to join */
  if (store.getCanvas(invite.canvasId)) {
    await outsideOperation('a canvas invite taken up', () =>
      store.addMember(invite.canvasId, userId, invite.invitedBy, invite.role),
    )
  }
  /* taken up once: of two sign-in paths racing, one finds it still open and says so */
  const taken = await db
    .update(t.canvasInvites)
    .set({ acceptedAt: Date.now() })
    .where(and(eq(t.canvasInvites.id, invite.id), isNull(t.canvasInvites.acceptedAt)))
    .returning({ id: t.canvasInvites.id })
  if (taken.length) announceAccepted(invite, { name: invite.name ?? invite.email, userId })
}

/** `invite.accepted`: the address is a member now. Caused by the invited account when it
 *  takes the invite up, by the inviter when an account of that address was added directly. */
function announceAccepted(invite: CanvasInvite, by: Cause) {
  if (!store.getCanvas(invite.canvasId)) return
  emitAfterCommit(invite.canvasId, {
    type: 'invite.accepted',
    invite: { id: invite.id, email: invite.email, role: invite.role, ...(invite.name ? { name: invite.name } : {}) },
    by,
  })
}

/** Every open invite of a proven address becomes a membership. Called where an address is
 *  proven: an account made already verified (a code, Google, Microsoft), a verification link,
 *  the invite page of a signed-in account. Returns the canvases joined. */
export async function acceptCanvasInvites(userId: string, email: string): Promise<string[]> {
  const rows = await db
    .select()
    .from(t.canvasInvites)
    .where(
      and(
        eq(t.canvasInvites.email, email.trim().toLowerCase()),
        isNull(t.canvasInvites.acceptedAt),
        gt(t.canvasInvites.expiresAt, Date.now()),
      ),
    )
  const joined: string[] = []
  for (const row of rows) {
    await accept(fromRow(row), userId)
    joined.push(row.canvasId)
  }
  return joined
}
