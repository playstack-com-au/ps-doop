import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { Client, mailTo, startServer, type Server } from './harness.ts'

/* Published versions end to end: the team works on live frames, a client account is only
   ever sent what was published. Every live edit in this file carries the word in SECRET, and
   everything the client receives (the room, every REST answer, images) is searched for it. */

const SECRET = 'UNPUBLISHED-WORK'

let server: Server
let staff: Client
let client: Client
let canvasId: string
let pageId: string
let home: string
let pricing: string

interface WireFrame {
  id: string
  html?: string
  name: string
  pageId?: string
  updatedAt: number
  snapshotId?: string
}
interface WireComment {
  id: string
  text: string
  parentId?: string
  clientThread?: boolean
  snapshotId?: string
  elementId?: string
  forAgent?: boolean
  resolvedAt?: number
}
type Message = {
  type: string
  frame?: WireFrame
  frames?: WireFrame[]
  comment?: WireComment
  frameId?: string
} & Record<string, unknown>

interface Room {
  init: { canvas: { frames: WireFrame[]; tokens?: unknown; components?: unknown }; comments: WireComment[] } & Record<
    string,
    unknown
  >
  messages: Message[]
  send(msg: unknown): void
  /** the next message of this type that arrives from now on */
  next(type: string): Promise<Message>
  close(): void
}

/* everything any client socket of this file was sent, as text */
const received: string[] = []

function join(who: Client, record = false): Promise<Room> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${server.port}/ws`, { headers: { Cookie: who.header() } })
    const messages: Message[] = []
    const waiting: Array<{ type: string; resolve: (msg: Message) => void }> = []
    const timer = setTimeout(() => reject(new Error('ws join timed out')), 8000)
    ws.on('open', () =>
      ws.send(
        JSON.stringify({
          type: 'join',
          canvasId,
          clientId: `c-${Math.random()}`,
          name: 'x',
          kind: 'user',
          pagesOnDemand: true,
          composesFrames: true,
        }),
      ),
    )
    ws.on('message', (data) => {
      if (record) received.push(String(data))
      const msg = JSON.parse(String(data)) as Message
      if (msg.type === 'init') {
        clearTimeout(timer)
        resolve({
          init: msg as unknown as Room['init'],
          messages,
          send: (out) => ws.send(JSON.stringify(out)),
          next: (type) =>
            new Promise((got, late) => {
              const patience = setTimeout(() => late(new Error(`no ${type} message arrived`)), 8000)
              waiting.push({
                type,
                resolve: (found) => {
                  clearTimeout(patience)
                  got(found)
                },
              })
            }),
          close: () => ws.close(),
        })
        return
      }
      messages.push(msg)
      const at = waiting.findIndex((w) => w.type === msg.type)
      if (at >= 0) waiting.splice(at, 1)[0]!.resolve(msg)
    })
    ws.on('close', (code) => {
      clearTimeout(timer)
      reject(new Error(`closed ${code}`))
    })
    ws.on('error', () => {})
  })
}

const page = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`

async function makeFrame(name: string, body: string): Promise<string> {
  const res = await staff.post(`/api/canvases/${canvasId}/frames`, {
    name,
    html: page(body),
    width: 800,
    height: 600,
    pageId,
  })
  expect(res.status, await res.clone().text()).toBe(200)
  return ((await res.json()) as { id: string }).id
}

async function edit(frameId: string, body: string) {
  const res = await staff.patch(`/api/frames/${frameId}`, { html: page(body) })
  expect(res.status, await res.clone().text()).toBe(200)
}

async function json<T>(res: Response | Promise<Response>): Promise<T> {
  const answered = await res
  expect(answered.status, await answered.clone().text()).toBe(200)
  return (await answered.json()) as T
}

/** A client's GET, recorded with everything else the client received. */
async function clientGet(path: string): Promise<Response> {
  const res = await client.get(path)
  received.push(await res.clone().text())
  return res
}

const publishPage = () =>
  json<{ frames: { frameId: string; id: string }[] }>(staff.post(`/api/canvases/${canvasId}/published`, { pageId }))

beforeAll(async () => {
  server = await startServer({ SIGNUP_INVITE_ONLY: 'true', SIGNUP_EMAIL_DOMAINS: 'playstack.test' })
  staff = await new Client(server).signUp('staff@playstack.test', 'Sam Staff')
  const canvas = await json<{ id: string; pages: { id: string }[] }>(staff.post('/api/canvases', { name: 'Acme site' }))
  canvasId = canvas.id
  pageId = canvas.pages[0]!.id
  home = await makeFrame('Home', `<h1>Home v1</h1><p>${SECRET} never sent: first draft</p>`)
  pricing = await makeFrame('Pricing', `<h1>Pricing v1</h1><p>${SECRET} pricing</p>`)

  await staff.post(`/api/canvases/${canvasId}/members`, { email: 'casey@client.test', role: 'comment' })
  client = new Client(server)
  await client.post('/api/auth/email-otp/send-verification-otp', { email: 'casey@client.test', type: 'sign-in' })
  const code = (await mailTo(server, 'casey@client.test')).at(-1)?.subject.match(/\b\d{6}\b/)?.[0]
  await json(client.post('/api/auth/sign-in/email-otp', { email: 'casey@client.test', otp: code }))
}, 90_000)

afterAll(() => server?.stop())

describe('before anything is published', () => {
  it('a client is sent no frame: not by the room, the canvas read or an image', async () => {
    const room = await join(client, true)
    expect(room.init.canvas.frames).toEqual([])
    expect(room.init.canvas.tokens).toBeUndefined()
    room.close()
    const canvas = await json<{ frames: unknown[]; role: string }>(clientGet(`/api/canvases/${canvasId}`))
    expect(canvas).toMatchObject({ frames: [], role: 'comment' })
    /* no image of the live frame either, and no preview of it on the client's home */
    expect((await client.get(`/i/${home}.png`)).status).toBe(404)
    const listed = await json<{ id: string; previewFrameId?: string }[]>(clientGet('/api/canvases'))
    expect(listed).toEqual([expect.objectContaining({ id: canvasId })])
    expect(listed[0]!.previewFrameId).toBeUndefined()
    /* the frame's own comment route refuses a frame the client was never shown */
    const res = await client.post(`/api/frames/${home}/comments`, { text: 'hello', x: 1, y: 1 })
    expect(res.status).toBe(404)
  })
})

describe('publishing a page', () => {
  it('sends the client in the room each frame as it stood, and nothing after', async () => {
    await edit(home, '<h1>Home v1</h1><p class="lede">Welcome</p>')
    await edit(pricing, '<h1>Pricing v1</h1>')
    const room = await join(client, true)
    const arriving = [room.next('frame:updated'), room.next('frame:updated')]
    /* only the first resolves per message: wait for both frames by count instead */
    const done = await publishPage()
    expect(done.frames.map((f) => f.frameId).sort()).toEqual([home, pricing].sort())
    await arriving[0]
    await expect.poll(() => room.messages.filter((m) => m.type === 'frame:updated').length).toBe(2)
    const sent = room.messages.filter((m) => m.type === 'frame:updated').map((m) => m.frame!)
    const homeSent = sent.find((f) => f.id === home)!
    expect(homeSent.html).toContain('Home v1')
    expect(homeSent.snapshotId).toBeTruthy()
    /* every element carries an id, and the live frame carries the same ones */
    expect(homeSent.html).toMatch(/<p class="lede" data-doop-id="[\w-]+">/)
    const live = await json<{ frames: WireFrame[] }>(staff.get(`/api/canvases/${canvasId}`))
    const id = /<h1 data-doop-id="([\w-]+)"/.exec(homeSent.html!)?.[1]
    expect(live.frames.find((f) => f.id === home)?.html).toContain(`data-doop-id="${id}"`)

    /* the team keeps working: the client's socket hears none of it */
    const before = room.messages.length
    await edit(home, `<h1>Home v2</h1><p>${SECRET}</p>`)
    await staff.patch(`/api/frames/${home}`, { name: `${SECRET} name` })
    const third = await makeFrame(`${SECRET} frame`, `<p>${SECRET}</p>`)
    await staff.post(`/api/canvases/${canvasId}/comments`, { pageId, x: 0, y: 0, text: `${SECRET} staff note` })
    await staff.post(`/api/frames/${pricing}/comments`, { text: `${SECRET} staff comment`, x: 4, y: 4 })
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(room.messages.slice(before)).toEqual([])
    room.close()
    await staff.delete(`/api/frames/${third}`)
    await staff.patch(`/api/frames/${home}`, { name: 'Home' })
  })

  it('a client that joins later, reloads a page or reads the canvas gets the published version', async () => {
    const room = await join(client, true)
    const shown = room.init.canvas.frames
    expect(shown.map((f) => f.id).sort()).toEqual([home, pricing].sort())
    expect(shown.find((f) => f.id === home)).toMatchObject({ name: 'Home' })
    expect(shown.find((f) => f.id === home)?.html).toContain('Home v1')
    expect(room.init.comments).toEqual([])
    expect(room.init).toMatchObject({ presences: [], tasks: [], feedback: [], decisions: [], proposals: [] })

    const frames = room.next('page:frames')
    room.send({ type: 'page:load', pageId })
    expect((await frames).frames!.map((f) => f.html).join('')).toContain('Home v1')
    /* what a member may send is dropped: the client is not in the room */
    room.send({ type: 'cursor', x: 1, y: 2 })
    room.send({ type: 'editing', frameId: home })
    room.close()

    const canvas = await json<{ frames: WireFrame[] }>(clientGet(`/api/canvases/${canvasId}`))
    expect(canvas.frames.map((f) => f.name).sort()).toEqual(['Home', 'Pricing'])
  })

  it('refuses a client every other read of the canvas', async () => {
    const versions = await json<{ id: string }[]>(staff.get(`/api/frames/${home}/versions`))
    const refused = [
      `/api/frames/${home}/versions`,
      `/api/frames/${home}/versions/${versions[0]?.id ?? 'x'}`,
      `/api/canvases/${canvasId}/export.pdf`,
      `/api/canvases/${canvasId}/activity`,
      `/api/canvases/${canvasId}/agents`,
      `/api/canvases/${canvasId}/tokens`,
      `/api/canvases/${canvasId}/components`,
      `/api/canvases/${canvasId}/styleguide.md`,
      `/api/canvases/${canvasId}/published`,
      `/api/canvases/${canvasId}/published/frames/${home}`,
      `/api/canvases/${canvasId}/drafts`,
      `/api/canvases/${canvasId}/invites`,
      `/api/v1/frames/${home}/html`,
    ]
    for (const path of refused) {
      const res = await clientGet(path)
      expect([401, 403], path).toContain(res.status)
    }
    expect((await client.post(`/api/canvases/${canvasId}/published`, { pageId })).status).toBe(403)
    expect((await client.post(`/api/canvases/${canvasId}/drafts`, { frameIds: [home], reply: 'x' })).status).toBe(403)
    expect((await client.post(`/api/frames/${home}/element-id`, { selector: 'h1' })).status).toBe(403)
    expect((await client.post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401)
  })

  it('draws no image of a frame that was never published, for a client or a stranger', async () => {
    const draft = await makeFrame('Draft only', `<p>${SECRET}</p>`)
    expect((await client.get(`/i/${draft}.png`)).status).toBe(404)
    expect((await new Client(server).get(`/i/${draft}.png`)).status).toBe(404)
    await staff.delete(`/api/frames/${draft}`)
  })
})

describe('comments on a published version', () => {
  let thread: WireComment
  let elementId: string

  it('are left on that version, on the element by its id, without writing the live frame', async () => {
    const shown = (await join(client, true)).init.canvas.frames.find((f) => f.id === home)!
    elementId = /<h1 data-doop-id="([\w-]+)"/.exec(shown.html!)![1]!
    const liveBefore = (await json<{ frames: WireFrame[] }>(staff.get(`/api/canvases/${canvasId}`))).frames.find(
      (f) => f.id === home,
    )!
    const team = await join(staff)
    const heard = team.next('comment')
    thread = await json<WireComment>(
      client.post(`/api/frames/${home}/comments`, {
        text: '@doop make this bigger',
        elementId,
        selector: 'body > h1',
        snippet: 'Home v1',
        x: 10,
        y: 12,
      }),
    )
    expect(thread).toMatchObject({ clientThread: true, snapshotId: shown.snapshotId, elementId })
    /* a client calls no agent, whatever it writes */
    expect(thread.forAgent).toBeUndefined()
    expect((await heard).comment).toMatchObject({ id: thread.id, clientThread: true })
    team.close()
    const liveAfter = (await json<{ frames: WireFrame[] }>(staff.get(`/api/canvases/${canvasId}`))).frames.find(
      (f) => f.id === home,
    )!
    expect(liveAfter.updatedAt).toBe(liveBefore.updatedAt)
  })

  it('reach the client: its own threads and the replies people leave in them, nothing else', async () => {
    const room = await join(client, true)
    expect(room.init.comments.map((c) => c.id)).toEqual([thread.id])

    const answered = room.next('comment')
    const reply = await json<WireComment>(staff.post(`/api/comments/${thread.id}/replies`, { text: 'On it' }))
    expect(reply.clientThread).toBe(true)
    expect((await answered).comment).toMatchObject({ id: reply.id, text: 'On it' })

    room.close()

    const again = await join(client, true)
    expect(again.init.comments.map((c) => c.id).sort()).toEqual([thread.id, reply.id].sort())
    again.close()
  })

  it('a client replies and resolves in its own threads only', async () => {
    const own = await json<WireComment>(client.post(`/api/comments/${thread.id}/replies`, { text: 'Thanks' }))
    expect(own).toMatchObject({ clientThread: true, parentId: thread.id })

    const internal = await json<WireComment>(
      staff.post(`/api/frames/${home}/comments`, { text: 'internal', x: 2, y: 2 }),
    )
    expect((await client.post(`/api/comments/${internal.id}/replies`, { text: 'hi' })).status).toBe(404)
    expect((await client.post(`/api/comments/${internal.id}/resolve`)).status).toBe(404)
    expect((await client.patch(`/api/comments/${thread.id}/anchor`, { pageId, x: 1, y: 1 })).status).toBe(403)
    expect((await client.post(`/api/canvases/${canvasId}/comments`, { pageId, x: 1, y: 1, text: 'x' })).status).toBe(
      403,
    )
  })
})

describe('drafts', () => {
  it('hold a frame for one fix at a time', async () => {
    const first = await json<{ id: string }>(
      staff.post(`/api/canvases/${canvasId}/drafts`, { frameIds: [pricing], reply: '' }),
    )
    const second = await staff.post(`/api/canvases/${canvasId}/drafts`, { frameIds: [pricing, home], reply: 'x' })
    expect(second.status).toBe(409)
    expect(((await second.json()) as { error: string }).error).toContain('Pricing')
    await json(staff.delete(`/api/canvases/${canvasId}/drafts/${first.id}`))
    /* rejected: the frame is free again, and nothing was published */
    expect((await staff.delete(`/api/canvases/${canvasId}/drafts/${first.id}`)).status).toBe(409)
  })

  it('send and publish sends only the draft’s frames, then its reply', async () => {
    const roots = (await join(client)).init.comments.filter((c) => !c.parentId)
    const thread = roots[0]!
    await edit(home, '<h1>Home v3, bigger</h1>')
    await edit(pricing, `<h1>Pricing ${SECRET}</h1>`)
    const draft = await json<{ id: string; status: string }>(
      staff.post(`/api/canvases/${canvasId}/drafts`, {
        frameIds: [home],
        commentId: thread.id,
        reply: 'Made the heading bigger.',
      }),
    )
    expect(draft.status).toBe('open')
    const edited = await json<{ reply: string }>(
      staff.patch(`/api/canvases/${canvasId}/drafts/${draft.id}`, { reply: 'Made the heading bigger. Take a look.' }),
    )
    expect(edited.reply).toContain('Take a look')

    const room = await join(client, true)
    expect(room.init.canvas.frames.find((f) => f.id === home)?.html).toContain('Home v1')
    const frame = room.next('frame:updated')
    const comment = room.next('comment')
    const sent = await json<{ draft: { status: string; publishId: string }; replyId: string }>(
      staff.post(`/api/canvases/${canvasId}/drafts/${draft.id}/publish`),
    )
    expect(sent.draft.status).toBe('published')
    expect((await frame).frame).toMatchObject({ id: home })
    expect((await frame).frame!.html).toContain('Home v3, bigger')
    expect((await comment).comment).toMatchObject({
      id: sent.replyId,
      parentId: thread.id,
      text: 'Made the heading bigger. Take a look.',
    })
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(room.messages.filter((m) => m.type === 'frame:updated')).toHaveLength(1)
    room.close()

    /* Pricing was edited too and is in no draft: clients still have its first version */
    const later = await join(client, true)
    expect(later.init.canvas.frames.find((f) => f.id === pricing)?.html).toContain('Pricing v1')
    later.close()
    expect((await staff.post(`/api/canvases/${canvasId}/drafts/${draft.id}/publish`)).status).toBe(409)
  })

  it('is not sent once the thread it answers was closed', async () => {
    const left = await json<WireComment>(
      client.post(`/api/frames/${home}/comments`, { text: 'And the button?', x: 5, y: 5 }),
    )
    const draft = await json<{ id: string }>(
      staff.post(`/api/canvases/${canvasId}/drafts`, { frameIds: [home], commentId: left.id, reply: 'Changed it.' }),
    )
    await json(client.post(`/api/comments/${left.id}/resolve`))
    const sent = await staff.post(`/api/canvases/${canvasId}/drafts/${draft.id}/publish`)
    expect(sent.status).toBe(409)
    const versions = await json<unknown[]>(staff.get(`/api/canvases/${canvasId}/published/frames/${home}`))
    expect(versions).toHaveLength(2)
    await json(staff.delete(`/api/canvases/${canvasId}/drafts/${draft.id}`))
  })

  it('keeps every published version of a frame, newest first', async () => {
    const versions = await json<{ id: string; publishedAt: number }[]>(
      staff.get(`/api/canvases/${canvasId}/published/frames/${home}`),
    )
    expect(versions).toHaveLength(2)
    expect(versions[0]!.publishedAt).toBeGreaterThan(versions[1]!.publishedAt)
    const first = await json<{ html: string }>(staff.get(`/api/canvases/${canvasId}/published/${versions[1]!.id}`))
    expect(first.html).toContain('Home v1')
  })

  it('a fix nobody asked for is sent with its reply as a note on the frame', async () => {
    await edit(pricing, '<h1>Pricing v2</h1>')
    const draft = await json<{ id: string }>(
      staff.post(`/api/canvases/${canvasId}/drafts`, { frameIds: [pricing], reply: 'New pricing table.' }),
    )
    const room = await join(client, true)
    const note = room.next('comment')
    await json(staff.post(`/api/canvases/${canvasId}/drafts/${draft.id}/publish`))
    expect((await note).comment).toMatchObject({ text: 'New pricing table.', clientThread: true })
    room.close()
  })
})

describe('a frame deleted, then its page published again', () => {
  it('is taken from the client', async () => {
    const room = await join(client, true)
    await staff.delete(`/api/frames/${pricing}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(room.messages).toEqual([])
    const gone = room.next('frame:deleted')
    await publishPage()
    expect((await gone).frameId).toBe(pricing)
    room.close()
    const later = await join(client, true)
    expect(later.init.canvas.frames.map((f) => f.id)).toEqual([home])
    later.close()
  })
})

describe('everything the client received', () => {
  it('holds none of the unpublished work', () => {
    expect(received.length).toBeGreaterThan(20)
    expect(received.filter((text) => text.includes(SECRET))).toEqual([])
  })
})
