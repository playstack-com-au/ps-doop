import { and, desc, eq } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import * as actions from './actions.ts'
import { db } from './db/index.ts'
import { emitAfterCommit } from './events.ts'
import * as t from './db/schema.ts'
import { publishFrames, publishedFrame, type Publisher } from './published.ts'
import { store } from './store.ts'
import type { Draft, DraftInput } from '../shared/drafts.ts'

/**
 * Drafts: a fix and its reply, waiting to go to the client together. Claude or a person
 * changes the live frames (which no client sees), then saves which frames the fix is in and
 * what to tell the client. Sending a draft publishes those frames and no others, and posts
 * the reply in the thread it answers, or as a note on the first frame when it answers none.
 * A frame is in at most one open draft, so two fixes are never sent as one by accident.
 */

type Row = typeof t.drafts.$inferSelect

function fromRow(row: Row): Draft {
  return {
    id: row.id,
    canvasId: row.canvasId,
    frameIds: row.frameIds,
    ...(row.commentId ? { commentId: row.commentId } : {}),
    reply: row.reply,
    status: row.status === 'published' || row.status === 'rejected' ? row.status : 'open',
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    ...(row.closedAt ? { closedAt: row.closedAt } : {}),
    ...(row.closedBy ? { closedBy: row.closedBy } : {}),
    ...(row.publishId ? { publishId: row.publishId } : {}),
  }
}

export class DraftError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const MAX_DRAFT_FRAMES = 50
const MAX_REPLY_CHARS = 4000

export async function drafts(canvasId: string, status?: Draft['status']): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(t.drafts)
    .where(and(eq(t.drafts.canvasId, canvasId), status ? eq(t.drafts.status, status) : undefined))
    .orderBy(desc(t.drafts.createdAt))
  return rows.map(fromRow)
}

export async function draft(id: string): Promise<Draft | undefined> {
  const [row] = await db.select().from(t.drafts).where(eq(t.drafts.id, id)).limit(1)
  return row ? fromRow(row) : undefined
}

/* one check-and-write at a time per canvas, so two saves cannot both find a frame free */
const queues = new Map<string, Promise<unknown>>()
function inTurn<T>(canvasId: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(canvasId) ?? Promise.resolve()).then(work, work)
  const settled = next.catch(() => {})
  queues.set(canvasId, settled)
  void settled.then(() => queues.get(canvasId) === settled && queues.delete(canvasId))
  return next
}

/** The frames and reply of a draft, checked: frames of this canvas, a thread of this canvas
 *  that clients are shown, and no frame already in another open draft. */
async function checked(canvasId: string, input: DraftInput, except?: string) {
  const frameIds = [...new Set(input.frameIds)]
  const reply = input.reply.trim()
  if (!frameIds.length && !reply) throw new DraftError(400, 'a draft needs a frame or a reply')
  if (frameIds.length > MAX_DRAFT_FRAMES) throw new DraftError(400, `a draft holds at most ${MAX_DRAFT_FRAMES} frames`)
  if (reply.length > MAX_REPLY_CHARS) throw new DraftError(400, `a reply is at most ${MAX_REPLY_CHARS} characters`)
  for (const frameId of frameIds)
    if (store.getFrame(frameId)?.canvasId !== canvasId)
      throw new DraftError(404, `frame ${frameId} is not on this canvas`)
  if (input.commentId) {
    const thread = await actions.openThread(input.commentId)
    if (!thread || thread.root.canvasId !== canvasId)
      throw new DraftError(404, 'that thread is not open on this canvas')
    if (!thread.root.clientThread) throw new DraftError(400, 'that thread is not one the client sees')
    if (thread.root.id !== input.commentId) throw new DraftError(400, 'name the thread by its first comment')
  } else if (reply && !frameIds.length) {
    throw new DraftError(400, 'a reply needs the thread it answers or a frame to sit on')
  }
  const taken = (await drafts(canvasId, 'open'))
    .filter((open) => open.id !== except)
    .flatMap((open) => open.frameIds.filter((id) => frameIds.includes(id)).map((id) => ({ id, draft: open.id })))
  if (taken.length) {
    const names = taken.map(({ id }) => `“${store.getFrame(id)?.name ?? id}”`).join(', ')
    throw new DraftError(409, `${names} already has an open draft: send or reject it first`)
  }
  return { frameIds, reply, commentId: input.commentId }
}

export function saveDraft(canvasId: string, input: DraftInput, by: string): Promise<Draft> {
  return inTurn(canvasId, async () => {
    const { frameIds, reply, commentId } = await checked(canvasId, input)
    const row: Row = {
      id: nanoid(10),
      canvasId,
      frameIds,
      commentId: commentId ?? null,
      reply,
      status: 'open',
      createdBy: by,
      createdAt: Date.now(),
      closedAt: null,
      closedBy: null,
      publishId: null,
    }
    await db.insert(t.drafts).values(row)
    return fromRow(row)
  })
}

/** Change an open draft's reply or frames. */
export function editDraft(id: string, patch: Partial<Pick<DraftInput, 'frameIds' | 'reply'>>): Promise<Draft> {
  return withOpen(id, async (open) => {
    const next = await checked(
      open.canvasId,
      { frameIds: patch.frameIds ?? open.frameIds, reply: patch.reply ?? open.reply, commentId: open.commentId },
      open.id,
    )
    await db.update(t.drafts).set({ frameIds: next.frameIds, reply: next.reply }).where(eq(t.drafts.id, id))
    return { ...open, frameIds: next.frameIds, reply: next.reply }
  })
}

export function rejectDraft(id: string, by: string): Promise<Draft> {
  return withOpen(id, (open) => close(open, 'rejected', by))
}

/** Send and publish: the draft's frames are published, then its reply posted. The frames of
 *  the canvas must be in memory (the caller's route or tool loads them). */
export function publishDraft(id: string, by: Publisher): Promise<{ draft: Draft; replyId?: string }> {
  return withOpen(id, async (open) => {
    /* checked before anything goes out: a draft is sent whole or not at all */
    if (open.frameIds.some((frameId) => actions.isFrameStreaming(frameId)))
      throw new DraftError(409, 'one of its frames is being written to: try again once the agent is done')
    if (open.reply && open.commentId && !(await actions.openThread(open.commentId)))
      throw new DraftError(409, 'the thread it answers was closed: reject this draft, or send the fix with a new one')
    /* the thread's frame as the client has it now: the "before" of this change */
    const answered = open.commentId ? await actions.comment(open.commentId) : undefined
    const before = answered?.frameId ? await publishedFrame(open.canvasId, answered.frameId) : undefined
    const { publishId, snapshots } = await publishFrames(open.canvasId, open.frameIds, by)
    const reply = open.reply
      ? open.commentId
        ? await actions.replyToComment(open.commentId, open.reply, by.name, by.userId, 'user', actions.NO_MENTIONS)
        : await note(open, snapshots.find((row) => !row.removed)?.id, by)
      : undefined
    if (answered) {
      const after = snapshots.find((row) => row.frameId === answered.frameId && !row.removed)
      await actions.setThreadState(answered.id, 'changed', after ? { from: before?.id, to: after.id } : undefined)
    }
    const closed = await close(open, 'published', by.name, publishId)
    /* once the reply and the thread's state are stored: the event names them */
    emitAfterCommit(open.canvasId, {
      type: 'drafts.published',
      draft: closed,
      threads: open.commentId
        ? [{ id: open.commentId, reply: open.reply, ...(reply ? { replyId: reply.id } : {}) }]
        : [],
      by,
    })
    return { draft: closed, ...(reply ? { replyId: reply.id } : {}) }
  })
}

function note(open: Draft, snapshotId: string | undefined, by: Publisher) {
  const frameId = open.frameIds[0]
  return frameId && snapshotId ? actions.addClientNote(frameId, open.reply, by.name, by.userId, snapshotId) : undefined
}

async function close(open: Draft, status: 'published' | 'rejected', by: string, publishId?: string): Promise<Draft> {
  const closedAt = Date.now()
  await db
    .update(t.drafts)
    .set({ status, closedAt, closedBy: by, publishId: publishId ?? null })
    .where(eq(t.drafts.id, open.id))
  return { ...open, status, closedAt, closedBy: by, ...(publishId ? { publishId } : {}) }
}

function withOpen<T>(id: string, work: (open: Draft) => Promise<T>): Promise<T> {
  return draft(id).then((found) => {
    if (!found) throw new DraftError(404, 'draft not found')
    return inTurn(found.canvasId, async () => {
      const open = await draft(id)
      if (!open) throw new DraftError(404, 'draft not found')
      if (open.status !== 'open') throw new DraftError(409, `this draft was already ${open.status}`)
      return work(open)
    })
  })
}
