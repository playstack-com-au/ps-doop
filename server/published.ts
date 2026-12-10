import { and, desc, eq, inArray } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db } from './db/index.ts'
import * as t from './db/schema.ts'
import { composedHtml, wholeDocument } from './frameCompose.ts'
import { store } from './store.ts'
import { DOOP_ATTR } from '../shared/doopAttrs.ts'
import { canvasPages, framePageId } from '../shared/pages.ts'
import type { Canvas, CanvasPageInfo, ElementComment, Frame } from '../shared/types.ts'
import type { PageStatus } from '../shared/pageStatus.ts'

/**
 * Published versions: what a client account is shown. Staff and agents work on the live
 * frames; a client never receives one. Publishing copies a frame as it stands, composed with
 * the canvas's tokens and component styles, into `published_frames`, and from then on that
 * copy is the frame for every client, until the next publish of it. The newest row of a
 * frame is its published version; a `removed` row says the frame is no longer shown.
 *
 * Rows are their own table, not frame history (which keeps 50 and is trimmed), and are read
 * from the database when asked: nothing of them is held in memory but the set of canvases
 * that have any, which the image route asks on every request.
 */

export interface Snapshot {
  id: string
  canvasId: string
  frameId: string
  pageId: string
  publishId: string
  name: string
  x: number
  y: number
  width: number
  height: number
  z?: number
  /** absent where only the frame's place was read */
  html?: string
  removed: boolean
  publishedAt: number
  publishedBy: string
}

const META = {
  id: t.publishedFrames.id,
  canvasId: t.publishedFrames.canvasId,
  frameId: t.publishedFrames.frameId,
  pageId: t.publishedFrames.pageId,
  publishId: t.publishedFrames.publishId,
  name: t.publishedFrames.name,
  x: t.publishedFrames.x,
  y: t.publishedFrames.y,
  width: t.publishedFrames.width,
  height: t.publishedFrames.height,
  z: t.publishedFrames.z,
  removed: t.publishedFrames.removed,
  publishedAt: t.publishedFrames.publishedAt,
  publishedBy: t.publishedFrames.publishedBy,
}

type MetaRow = { [K in keyof typeof META]: (typeof t.publishedFrames.$inferSelect)[K] }

function fromRow(row: MetaRow & { html?: string }): Snapshot {
  const { z, html, ...rest } = row
  return { ...rest, ...(z != null ? { z } : {}), ...(html !== undefined ? { html } : {}) }
}

/* The blocks the canvas supplies to a frame (tokens, component styles and head tags) are
   part of a published copy, under names the browser's own composing neither removes nor
   adds to (shared/frameCompose.ts), so the copy keeps the styles it was published with. */
const FROZEN: ReadonlyArray<[string, string]> = [
  [DOOP_ATTR.tokens, 'data-published-tokens'],
  [DOOP_ATTR.componentCss, 'data-published-component-css'],
  [DOOP_ATTR.componentHead, 'data-published-component-head'],
]

/** A frame's document as it is published: composed, and its supplied blocks renamed. */
function frozenHtml(canvasId: string, html: string): string {
  let frozen = composedHtml(canvasId, html)
  for (const [live, kept] of FROZEN) frozen = frozen.replaceAll(live, kept)
  return frozen
}

/* the canvases with anything published: what `/i/` asks before it draws a live frame */
const publishedCanvases = new Set<string>()

/** Read once at boot. */
export async function loadPublishedCanvases(): Promise<void> {
  const rows = await db.selectDistinct({ canvasId: t.publishedFrames.canvasId }).from(t.publishedFrames)
  for (const row of rows) publishedCanvases.add(row.canvasId)
}

export const hasPublished = (canvasId: string) => publishedCanvases.has(canvasId)

/** Told of every publish once its rows are stored: the room sends them to the clients in it. */
type Listener = (canvasId: string, snapshots: Snapshot[]) => void
let announce: Listener = () => {}
export function onPublished(listener: Listener) {
  announce = listener
}

/* strictly increasing, so "the newest row of a frame" is never a tie */
let lastAt = 0
const nextAt = () => (lastAt = Math.max(Date.now(), lastAt + 1))

/** Each frame's newest row, the removed ones included, without the HTML. */
async function newestRows(canvasId: string, frameIds?: readonly string[]): Promise<Snapshot[]> {
  if (frameIds && !frameIds.length) return []
  const rows = await db
    .selectDistinctOn([t.publishedFrames.frameId], META)
    .from(t.publishedFrames)
    .where(
      and(
        eq(t.publishedFrames.canvasId, canvasId),
        frameIds ? inArray(t.publishedFrames.frameId, [...frameIds]) : undefined,
      ),
    )
    .orderBy(t.publishedFrames.frameId, desc(t.publishedFrames.publishedAt))
  return rows.map(fromRow)
}

/** What a client sees of the canvas: each published frame's current version, without HTML. */
export async function published(canvasId: string): Promise<Snapshot[]> {
  if (!hasPublished(canvasId)) return []
  return (await newestRows(canvasId)).filter((row) => !row.removed)
}

/** The same with the HTML of the frames on one page. */
export async function publishedWithHtml(
  canvasId: string,
  pageId: string,
): Promise<{ snapshots: Snapshot[]; loaded: string[] }> {
  const snapshots = await published(canvasId)
  const wanted = snapshots.filter((row) => row.pageId === pageId)
  const html = new Map<string, string>()
  if (wanted.length) {
    const rows = await db
      .select({ id: t.publishedFrames.id, html: t.publishedFrames.html })
      .from(t.publishedFrames)
      .where(
        inArray(
          t.publishedFrames.id,
          wanted.map((row) => row.id),
        ),
      )
    for (const row of rows) html.set(row.id, row.html)
  }
  return {
    snapshots: snapshots.map((row) => (html.has(row.id) ? { ...row, html: html.get(row.id)! } : row)),
    loaded: wanted.map((row) => row.id),
  }
}

/** One published version, whole. */
export async function snapshot(id: string): Promise<Snapshot | undefined> {
  const [row] = await db.select().from(t.publishedFrames).where(eq(t.publishedFrames.id, id)).limit(1)
  return row ? fromRow(row) : undefined
}

/** A frame's current published version, whole; none when it was never published or is removed. */
export async function publishedFrame(canvasId: string, frameId: string): Promise<Snapshot | undefined> {
  if (!hasPublished(canvasId)) return undefined
  const [newest] = await newestRows(canvasId, [frameId])
  return newest && !newest.removed ? snapshot(newest.id) : undefined
}

/** Every version of a frame ever published, newest first, without HTML: the before and after
 *  of a change are two of these. */
export async function frameSnapshots(canvasId: string, frameId: string): Promise<Snapshot[]> {
  const rows = await db
    .select(META)
    .from(t.publishedFrames)
    .where(and(eq(t.publishedFrames.canvasId, canvasId), eq(t.publishedFrames.frameId, frameId)))
    .orderBy(desc(t.publishedFrames.publishedAt))
  return rows.map(fromRow)
}

/** A published version as the frame a client's browser is handed: the live frame's id, so
 *  links and comments name the same frame, and nothing else of the live one. */
export function snapshotFrame(row: Snapshot): Frame {
  return {
    id: row.frameId,
    canvasId: row.canvasId,
    pageId: row.pageId,
    name: row.name,
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    ...(row.z !== undefined ? { z: row.z } : {}),
    ...(row.html !== undefined ? { html: row.html } : {}),
    createdAt: row.publishedAt,
    updatedAt: row.publishedAt,
    updatedBy: row.publishedBy,
    snapshotId: row.id,
  } as Frame
}

/** The frame a renderer draws for a published version: its document is whole already. */
export function renderableSnapshot(row: Snapshot & { html: string }): Frame {
  return wholeDocument({ ...snapshotFrame(row), html: row.html })
}

/** A page as a client is handed it: its name, colour and where it stands. */
function clientPage({ id, name, background, status }: CanvasPageInfo): CanvasPageInfo {
  const { byUserId: _, ...shown } = status ?? { state: undefined }
  return { id, name, ...(background ? { background } : {}), ...(status ? { status: shown as PageStatus } : {}) }
}

/** The pages a client is shown: those the team gave a status or published something of. A
 *  page with neither (a scratch page, the components) is the team's own. */
export function clientPages(pages: readonly CanvasPageInfo[], snapshots: readonly Snapshot[]): CanvasPageInfo[] {
  const shown = new Set(snapshots.map((row) => row.pageId))
  return pages.filter((page) => page.status || shown.has(page.id)).map(clientPage)
}

/** The canvas as a client is handed it: its name, its pages and the published frames. No
 *  tokens, components, guides, members or anything else of the live canvas. */
export function clientCanvas(canvas: Canvas, snapshots: Snapshot[]): Canvas {
  return {
    id: canvas.id,
    name: canvas.name,
    createdAt: canvas.createdAt,
    updatedAt: Math.max(canvas.createdAt, ...snapshots.map((row) => row.publishedAt)),
    pages: clientPages(canvasPages(canvas), snapshots),
    frames: snapshots.map(snapshotFrame),
    role: 'comment',
    approver: false,
  }
}

/** A comment as a client is sent it: the conversation, without what the team's agents wrote
 *  on it (who claimed it, why a run failed). */
export function clientComment(comment: ElementComment): ElementComment {
  const {
    forAgent: _forAgent,
    targetAgent: _targetAgent,
    claimedBy: _claimedBy,
    claimedAt: _claimedAt,
    failedAt: _failedAt,
    failureReason: _failureReason,
    ...shown
  } = comment
  return shown
}

/** The comments of a canvas a client may read: the threads marked for them. */
export function clientComments(comments: readonly ElementComment[]): ElementComment[] {
  return comments.filter((comment) => comment.clientThread).map(clientComment)
}

export interface Publisher {
  name: string
  userId?: string
  /** the agent it was sent through, when one was (shared/agentIdentity.ts) */
  agentKey?: string
}

/**
 * Publish these frames as they stand now. Each is given an id on every element first (one
 * annotation write, no version), so a comment left on the published copy names an element
 * the live frame carries too. A frame that is gone, or hidden, is published as removed when
 * clients were shown it; one being streamed into is left out and reported in `skipped`.
 * The canvas's frames must be in memory (the caller's route or tool loads them).
 */
export async function publishFrames(
  canvasId: string,
  frameIds: readonly string[],
  by: Publisher,
  /** frames to publish as removed whatever became of them (they left the page being published) */
  removed: readonly string[] = [],
): Promise<{ publishId: string; snapshots: Snapshot[]; skipped: string[] }> {
  const publishId = nanoid(10)
  const canvas = store.getCanvas(canvasId)
  if (!canvas) return { publishId, snapshots: [], skipped: [...frameIds] }
  const { runCanvasWrite } = await import('./canvasWrites.ts')
  const shown = new Map((await newestRows(canvasId, frameIds)).map((row) => [row.frameId, row]))
  const rows: Array<Snapshot & { html: string }> = []
  const skipped: string[] = []
  for (const frameId of new Set(frameIds)) {
    const live = store.getFrame(frameId)
    if (!live || live.canvasId !== canvasId || live.hidden || removed.includes(frameId)) {
      const last = shown.get(frameId)
      if (last && !last.removed) rows.push({ ...last, id: nanoid(12), publishId, html: '', removed: true })
      else if (!last) skipped.push(frameId)
      continue
    }
    const frame = await runCanvasWrite(canvasId, { type: 'stamp-every-element', frameId })
    if (!frame) {
      skipped.push(frameId)
      continue
    }
    rows.push({
      id: nanoid(12),
      canvasId,
      frameId,
      pageId: framePageId(canvas, frame),
      publishId,
      name: frame.name,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      ...(frame.z !== undefined ? { z: frame.z } : {}),
      html: frozenHtml(canvasId, frame.html),
      removed: false,
      publishedAt: 0,
      publishedBy: by.name,
    })
  }
  if (!rows.length) return { publishId, snapshots: [], skipped }
  const at = nextAt()
  for (const row of rows) {
    row.publishedAt = at
    row.publishedBy = by.name
  }
  await db.insert(t.publishedFrames).values(rows.map((row) => ({ ...row, z: row.z ?? null })))
  publishedCanvases.add(canvasId)
  announce(canvasId, rows)
  return { publishId, snapshots: rows, skipped }
}

/** Publish a page: every frame on it now, and as removed every frame clients were shown on
 *  it that is no longer there. */
export async function publishPage(canvasId: string, pageId: string, by: Publisher) {
  const canvas = store.getCanvas(canvasId)
  if (!canvas || !canvasPages(canvas).some((page) => page.id === pageId)) return undefined
  const live = canvas.frames.filter((frame) => framePageId(canvas, frame) === pageId).map((frame) => frame.id)
  const gone = (await published(canvasId))
    .filter((row) => row.pageId === pageId && !live.includes(row.frameId))
    .map((row) => row.frameId)
  return publishFrames(canvasId, [...live, ...gone], by, gone)
}
