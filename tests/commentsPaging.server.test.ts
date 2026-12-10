import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { Client, startServer, type Server } from './harness'
import type { ElementComment } from '../shared/types.ts'

/*
 * A canvas with more comments than memory keeps: every thread still open comes with the canvas
 * however old it is, and the older resolved ones are read a page at a time, so no thread is
 * ever out of reach.
 */

const PASSWORD = 'password12345'
const RESOLVED = 130

describe('a canvas with more than a hundred comments', () => {
  let server: Server
  let owner: Client
  let canvasId: string
  let oldThread: ElementComment
  let oldReply: ElementComment

  const opened = (): Promise<ElementComment[]> =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://localhost:${server.port}/ws`, { headers: { Cookie: owner.header() } })
      const timer = setTimeout(() => reject(new Error('ws join timed out')), 8000)
      ws.on('open', () =>
        ws.send(JSON.stringify({ type: 'join', canvasId, clientId: 'reader', name: 'Owner', kind: 'user' })),
      )
      ws.on('message', (data) => {
        const msg = JSON.parse(String(data)) as { type: string; comments: ElementComment[] }
        if (msg.type !== 'init') return
        clearTimeout(timer)
        ws.close()
        resolve(msg.comments)
      })
      ws.on('error', reject)
    })

  beforeAll(async () => {
    const first = await startServer()
    owner = await new Client(first).signUp('owner@paging.test', 'Owner')
    const canvas = (await (await owner.post('/api/canvases', { name: 'Busy' })).json()) as {
      id: string
      pages: { id: string }[]
    }
    canvasId = canvas.id
    const pageId = canvas.pages[0]!.id
    const post = async (path: string, body: unknown) => (await (await owner.post(path, body)).json()) as ElementComment
    oldThread = await post(`/api/canvases/${canvasId}/comments`, { pageId, x: 1, y: 2, text: 'Still waiting on this' })
    oldReply = await post(`/api/comments/${oldThread.id}/replies`, { text: 'Me too' })
    await first.settleWrites()
    /* a long history after it, every thread of it resolved */
    const rows = Array.from({ length: RESOLVED }, (_, i) => {
      const at = oldReply.at + 1 + i
      return `('old${i}', '${canvasId}', '', '${pageId}', 0, 0, 'Owner', 'Done ${i}', ${at}, 'Owner', ${at})`
    })
    await first.sql(
      `insert into comments (id, canvas_id, snippet, page_id, x, y, from_name, text, at, resolved_by, resolved_at) values ${rows.join(',')}`,
    )
    await first.stop({ keepData: true })
    server = await startServer({}, first.dataDir)
    owner = new Client(server)
    expect(
      (await owner.post('/api/auth/sign-in/email', { email: 'owner@paging.test', password: PASSWORD })).status,
    ).toBe(200)
  }, 120_000)

  afterAll(() => server?.stop())

  it('opens with the newest hundred and every open thread, whole', async () => {
    const comments = await opened()
    expect(comments).toHaveLength(102)
    expect(comments.map((c) => c.id)).toEqual(expect.arrayContaining([oldThread.id, oldReply.id, `old${RESOLVED - 1}`]))
    expect(comments.map((c) => c.id)).not.toContain('old0')
  })

  it('still takes a reply and a resolve on the oldest open thread', async () => {
    const reply = await owner.post(`/api/comments/${oldThread.id}/replies`, { text: 'Here it is' })
    expect(reply.status).toBe(200)
    expect((await owner.post(`/api/comments/${oldThread.id}/resolve`, {})).status).toBe(200)
  })

  it('pages back through every older comment', async () => {
    const seen = new Set<string>()
    let before = Date.now() + 60_000
    for (let page = 0; page < 10; page++) {
      const res = await owner.get(`/api/canvases/${canvasId}/comments?before=${before}&limit=50`)
      expect(res.status).toBe(200)
      const { comments, more } = (await res.json()) as { comments: ElementComment[]; more: boolean }
      for (const comment of comments) seen.add(comment.id)
      if (!more) break
      before = comments.at(-1)!.at
    }
    /* the resolved history, the old thread, its two replies */
    expect(seen.size).toBe(RESOLVED + 3)
    expect(seen.has('old0')).toBe(true)
    expect((await owner.get(`/api/canvases/${canvasId}/comments`)).status).toBe(400)
  })
})
