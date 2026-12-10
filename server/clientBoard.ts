import { inArray } from 'drizzle-orm'
import type { BoardDraft, BoardRow } from '../shared/clientBoard.ts'
import { pageState } from '../shared/pageStatus.ts'
import { canvasPages } from '../shared/pages.ts'
import type { Canvas, ElementComment } from '../shared/types.ts'
import { canvasesFor, canvasesHeld } from './access.ts'
import * as actions from './actions.ts'
import { db } from './db/index.ts'
import * as t from './db/schema.ts'
import { drafts } from './drafts.ts'
import * as published from './published.ts'
import { store } from './store.ts'

/**
 * The client board: the team's view across the canvases it shares with clients. A canvas is
 * on it once something of it was published or someone was invited to it. Nothing is kept for
 * it but the "Not in Linear" flag (`board_flags`, read from Postgres when asked, as invites
 * are); the rest is read from what each canvas already holds.
 */

export async function setNotInLinear(canvasId: string, notInLinear: boolean, by: string): Promise<void> {
  const row = { canvasId, notInLinear, setBy: by, setAt: Date.now() }
  await db.insert(t.boardFlags).values(row).onConflictDoUpdate({ target: t.boardFlags.canvasId, set: row })
}

/** The board for one person: the client canvases they may edit, the ones waiting on the team
 *  first, oldest unanswered at the top. */
export async function clientBoard(userId: string): Promise<BoardRow[]> {
  const ids = (await canvasesFor(userId)).map((meta) => meta.id)
  if (!ids.length) return []
  const [invited, flagged] = await Promise.all([
    db
      .selectDistinct({ id: t.canvasInvites.canvasId })
      .from(t.canvasInvites)
      .where(inArray(t.canvasInvites.canvasId, ids)),
    db.select().from(t.boardFlags).where(inArray(t.boardFlags.canvasId, ids)),
  ])
  const shared = new Set(invited.map((row) => row.id))
  const flags = new Set(flagged.filter((row) => row.notInLinear).map((row) => row.canvasId))
  const client = ids.filter((id) => shared.has(id) || published.hasPublished(id))
  /* the team's canvases: held for good at edit, never through a share link */
  const held = await canvasesHeld(userId, client, 'edit')
  const rows = await Promise.all(
    client.flatMap((id) => {
      const canvas = held.has(id) ? store.getCanvas(id) : undefined
      return canvas ? [boardRow(canvas, flags.has(id))] : []
    }),
  )
  return rows.sort(byUrgency)
}

async function boardRow(canvas: Canvas, flagged: boolean): Promise<BoardRow> {
  const [comments, open, shown] = await Promise.all([
    actions.comments(canvas.id),
    drafts(canvas.id, 'open'),
    published.published(canvas.id),
  ])
  const threads = comments.filter((c) => !c.parentId && c.clientThread && !c.resolvedAt)
  /* a thread waits on us until a change was sent for it; from when it was last written in */
  const unanswered = threads.filter((root) => root.state !== 'changed').map((root) => lastWrittenAt(root, comments))
  const pages = published
    .clientPages(canvasPages(canvas), shown)
    .map((page) => ({ id: page.id, name: page.name, state: pageState(page) }))
  const ours = unanswered.length > 0 || open.length > 0 || pages.some((page) => page.state === 'changes_requested')
  const theirs = threads.length > unanswered.length || pages.some((page) => page.state === 'ready_for_review')
  const sent = new Set(shown.map((row) => row.frameId))
  return {
    canvasId: canvas.id,
    name: canvas.name,
    pages,
    openComments: threads.length,
    waitingOn: ours ? 'us' : theirs ? 'client' : null,
    oldestUnanswered: unanswered.length ? Math.min(...unanswered) : null,
    notInLinear: flagged,
    drafts: open.map((draft): BoardDraft => {
      const answered = comments.find((c) => c.id === draft.commentId)
      return {
        id: draft.id,
        canvasId: canvas.id,
        reply: draft.reply,
        createdBy: draft.createdBy,
        createdAt: draft.createdAt,
        ...(answered ? { comment: { id: answered.id, from: answered.from, text: answered.text } } : {}),
        frames: draft.frameIds.flatMap((frameId) => {
          const frame = store.getFrame(frameId)
          return frame
            ? [{ id: frame.id, name: frame.name, updatedAt: frame.updatedAt, published: sent.has(frame.id) }]
            : []
        }),
      }
    }),
  }
}

const lastWrittenAt = (root: ElementComment, comments: readonly ElementComment[]) =>
  Math.max(root.at, ...comments.filter((c) => c.parentId === root.id).map((c) => c.at))

const RANK = { us: 0, client: 1, none: 2 }

function byUrgency(a: BoardRow, b: BoardRow): number {
  const rank = RANK[a.waitingOn ?? 'none'] - RANK[b.waitingOn ?? 'none']
  if (rank) return rank
  return (a.oldestUnanswered ?? Infinity) - (b.oldestUnanswered ?? Infinity) || a.name.localeCompare(b.name)
}
