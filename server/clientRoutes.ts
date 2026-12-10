import express from 'express'
import { inArray } from 'drizzle-orm'
import { db } from './db/index.ts'
import * as t from './db/schema.ts'
import { store } from './store.ts'
import { canEditCanvas, isAdmin, listedCanvasesFor } from './access.ts'
import { readAllCanvases } from './canvasRows.ts'
import { isStaff } from './clients.ts'
import {
  addPeople,
  attachCanvas,
  createClient,
  deleteClient,
  detachCanvas,
  emailsInvites,
  getClient,
  listClients,
  reinvite,
  removePerson,
  renameClient,
  setPersonRole,
  type ClientRefusal,
} from './clientCompanies.ts'
import type { CanvasRole } from '../shared/canvasRole.ts'
import { CLIENT_ROLES, DEFAULT_CLIENT_ROLE, MAX_PEOPLE_PER_ADD, cleanEmail, parseEmailList } from '../shared/clients.ts'

/**
 * Admin → Clients (server/clientCompanies.ts): staff make a client, put it on a canvas, and add
 * its people by email. Staff only: an instance admin, or a team account on a
 * STAFF_EMAIL_DOMAINS domain. Anyone else gets a 404, as the admin routes do, so the route says
 * nothing of itself; a client account never reaches it (server/clientGate.ts).
 */
export const clientsRouter = express.Router()

clientsRouter.use((req, res, next) => {
  if (!isStaff(req.user)) return res.status(404).json({ error: 'not found' })
  next()
})

const REFUSALS: Record<ClientRefusal, { status: number; error: string }> = {
  not_found: { status: 404, error: 'client not found' },
  canvas_not_found: { status: 404, error: 'canvas not found' },
  canvas_taken: { status: 409, error: 'that canvas already belongs to another client' },
  invalid_name: { status: 400, error: 'give the client a name' },
}

function refused(res: express.Response, refusal: ClientRefusal) {
  const { status, error } = REFUSALS[refusal]
  return res.status(status).json({ error, code: refusal })
}

/** Answer with the client as it is now, or the refusal. */
async function answer(res: express.Response, clientId: string, refusal: ClientRefusal | null) {
  if (refusal) return refused(res, refusal)
  const client = await getClient(clientId)
  return client ? res.json({ client }) : refused(res, 'not_found')
}

/** Putting a canvas under a client shares it with the client's people, so it
 *  takes what sharing it takes: edit access, or being an instance admin. */
async function mayShare(req: express.Request, canvasId: string): Promise<boolean> {
  if (isAdmin(req.user)) return true
  const canvas = store.getCanvas(canvasId)
  return !!canvas && (await canEditCanvas(req.user!.id, canvas))
}

const isClientRole = (value: unknown): value is CanvasRole => CLIENT_ROLES.includes(value as CanvasRole)
const ROLE_ERROR = 'role must be view or comment'

const actor = (req: express.Request) => ({ id: req.user!.id, name: req.user!.name })

clientsRouter.get('/', async (_req, res) => {
  res.json({
    clients: await listClients(),
    /* unless invites are emailed (NOTIFICATION_EMAILS and a mailer), staff pass each
       person their invite link themselves */
    emailInvites: emailsInvites(),
  })
})

/** The canvases this person may put a client on: every canvas for an admin,
 *  else the ones they reach for good. Each says which client holds it. */
clientsRouter.get('/canvases', async (req, res) => {
  const candidates = isAdmin(req.user)
    ? (await readAllCanvases(500)).canvases.map((row) => ({
        id: row.id,
        name: store.getCanvas(row.id)?.name ?? row.name,
        updatedAt: row.updatedAt,
      }))
    : (await listedCanvasesFor(req.user!.id)).map(({ meta }) => ({
        id: meta.id,
        name: meta.name,
        updatedAt: meta.updatedAt,
      }))
  const held = candidates.length
    ? await db
        .select({ canvasId: t.clientCanvases.canvasId, clientId: t.clientCanvases.clientId })
        .from(t.clientCanvases)
        .where(
          inArray(
            t.clientCanvases.canvasId,
            candidates.map((c) => c.id),
          ),
        )
    : []
  const holder = new Map(held.map((row) => [row.canvasId, row.clientId]))
  res.json({
    canvases: candidates.map((c) => ({ ...c, ...(holder.has(c.id) ? { clientId: holder.get(c.id) } : {}) })),
  })
})

clientsRouter.post('/', async (req, res) => {
  const canvasId = typeof req.body?.canvasId === 'string' ? req.body.canvasId : ''
  if (canvasId && !(await mayShare(req, canvasId))) return refused(res, 'canvas_not_found')
  const made = await createClient({ name: req.body?.name, canvasId }, req.user!.id)
  if ('refusal' in made) return refused(res, made.refusal)
  res.json({ client: made.client })
})

clientsRouter.patch('/:id', async (req, res) => {
  await answer(res, req.params.id, await renameClient(req.params.id, req.body?.name))
})

clientsRouter.delete('/:id', async (req, res) => {
  const refusal = await deleteClient(req.params.id)
  if (refusal) return refused(res, refusal)
  res.json({ ok: true })
})

clientsRouter.post('/:id/canvases', async (req, res) => {
  const canvasId = typeof req.body?.canvasId === 'string' ? req.body.canvasId : ''
  if (!canvasId || !(await mayShare(req, canvasId))) return refused(res, 'canvas_not_found')
  await answer(res, req.params.id, await attachCanvas(req.params.id, canvasId, actor(req)))
})

clientsRouter.delete('/:id/canvases/:canvasId', async (req, res) => {
  await answer(res, req.params.id, await detachCanvas(req.params.id, req.params.canvasId))
})

/** Add people: `emails` as pasted text or a list, at `role` (comment unless said). */
clientsRouter.post('/:id/people', async (req, res) => {
  const raw: unknown = req.body?.emails
  const parsed = Array.isArray(raw)
    ? (() => {
        const emails = raw.map(cleanEmail).filter((email): email is string => !!email)
        return { emails: [...new Set(emails)], invalid: raw.filter((e) => !cleanEmail(e)).map(String) }
      })()
    : parseEmailList(typeof raw === 'string' ? raw : '')
  if (parsed.invalid.length)
    return res
      .status(400)
      .json({ error: `not an email address: ${parsed.invalid.join(', ')}`, invalid: parsed.invalid })
  if (!parsed.emails.length) return res.status(400).json({ error: 'add at least one email address' })
  if (parsed.emails.length > MAX_PEOPLE_PER_ADD)
    return res.status(400).json({ error: `add at most ${MAX_PEOPLE_PER_ADD} people at once` })
  const role: unknown = req.body?.role === undefined ? DEFAULT_CLIENT_ROLE : req.body.role
  if (!isClientRole(role)) return res.status(400).json({ error: ROLE_ERROR })
  const result = await addPeople(req.params.id, parsed.emails, role, actor(req))
  if (typeof result === 'string') return refused(res, result)
  const client = await getClient(req.params.id)
  res.json({ ...result, client })
})

clientsRouter.patch('/:id/people/:personId', async (req, res) => {
  const role: unknown = req.body?.role
  if (!isClientRole(role)) return res.status(400).json({ error: ROLE_ERROR })
  await answer(res, req.params.id, await setPersonRole(req.params.id, req.params.personId, role, actor(req)))
})

clientsRouter.delete('/:id/people/:personId', async (req, res) => {
  await answer(res, req.params.id, await removePerson(req.params.id, req.params.personId))
})

/** Invite someone who has not joined again: a fresh 30 days, and their link to pass on. */
clientsRouter.post('/:id/people/:personId/reinvite', async (req, res) => {
  const result = await reinvite(req.params.id, req.params.personId, actor(req))
  if (result === 'joined') return res.status(409).json({ error: 'they have joined already', code: 'joined' })
  if (typeof result === 'string') return refused(res, result)
  res.json({ ...result, emailed: emailsInvites(), client: await getClient(req.params.id) })
})
