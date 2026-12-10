import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, mailTo, startServer, type Server } from './harness.ts'

/* The review loop over MCP, as Flows drives it: invite a client, set a page ready, mark their
   thread, save a fix and its reply as a draft, send it. Each step's hook event names the
   account and the agent key that caused it. */

let server: Server
let staff: Client
let client: Client
let key: string
let canvasId: string
let pageId: string
let home: string

interface Event {
  type: string
  actor: { name: string; userId: string | null; agentKey: string | null }
  page?: { id: string; state: string; from: string }
  threads?: { id: string; reply: string; replyId: string | null }[]
  invite?: { email: string; role: string }
}

const doc = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`

async function json<T>(res: Response | Promise<Response>): Promise<T> {
  const answered = await res
  expect(answered.status, await answered.clone().text()).toBe(200)
  return (await answered.json()) as T
}

async function mcp<T = Record<string, unknown>>(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${server.base}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { canvas_id: canvasId, ...args } },
    }),
  })
  expect(res.status).toBe(200)
  const body = (await res.json()) as { result: { isError?: boolean; content: { text?: string }[] } }
  const text = body.result.content[0]?.text ?? ''
  return { isError: !!body.result.isError, text, data: (body.result.isError ? {} : JSON.parse(text)) as T }
}

const events = async (type: string) =>
  (await json<Event[]>(fetch(`${server.base}/test/events?canvas=${canvasId}`))).filter((e) => e.type === type)

/** The frame as the client is shown it: the HTML of its published version. */
async function shown(): Promise<string> {
  const seen = await json<{ frames: { snapshotId: string }[] }>(client.get(`/api/canvases/${canvasId}`))
  const version = client.get(`/api/canvases/${canvasId}/published/${seen.frames[0]!.snapshotId}`)
  return (await json<{ html: string }>(version)).html
}

beforeAll(async () => {
  server = await startServer({ SIGNUP_INVITE_ONLY: 'true', SIGNUP_EMAIL_DOMAINS: 'playstack.test' })
  staff = await new Client(server).signUp('staff@playstack.test', 'Sam Staff')
  key = (await json<{ secret: string }>(staff.post('/api/agent-keys', { name: 'flows' }))).secret
  const canvas = await json<{ id: string; pages: { id: string }[] }>(staff.post('/api/canvases', { name: 'Acme' }))
  canvasId = canvas.id
  pageId = canvas.pages[0]!.id
  home = (
    await json<{ id: string }>(
      staff.post(`/api/canvases/${canvasId}/frames`, {
        name: 'Home',
        html: doc('<h1>Home v1</h1>'),
        width: 800,
        height: 600,
        pageId,
      }),
    )
  ).id
}, 90_000)

afterAll(() => server?.stop())

describe('the review loop over MCP', () => {
  it('invite_to_canvas answers the invite page, and the invite taken up is an event', async () => {
    const invited = await mcp<{ invite_url: string; role: string; member: boolean }>('invite_to_canvas', {
      email: 'Casey@Client.test',
      role: 'comment',
      name: 'Casey Client',
    })
    expect(invited.data).toMatchObject({ role: 'comment', member: false, email: 'casey@client.test' })
    expect(invited.data.invite_url).toMatch(/\/invite\/[\w-]+\.[\w-]+$/)
    /* the page it names says who the canvas was shared with */
    const token = new URL(invited.data.invite_url).pathname.split('/').pop()
    expect(await json<{ email: string }>(fetch(`${server.base}/api/invites/${token}`))).toMatchObject({
      email: 'casey@client.test',
    })
    expect((await mcp('invite_to_canvas', { email: 'staff@playstack.test', role: 'edit' })).text).toContain(
      'owner already has access',
    )
    expect((await mcp('invite_to_canvas', { email: 'x@client.test', role: 'owner' })).isError).toBe(true)

    client = new Client(server)
    await client.post('/api/auth/email-otp/send-verification-otp', { email: 'casey@client.test', type: 'sign-in' })
    const code = (await mailTo(server, 'casey@client.test')).at(-1)?.subject.match(/\b\d{6}\b/)?.[0]
    await json(client.post('/api/auth/sign-in/email-otp', { email: 'casey@client.test', otp: code }))
    const [accepted] = await events('invite.accepted')
    expect(accepted).toMatchObject({ invite: { email: 'casey@client.test', role: 'comment' } })
    expect(accepted!.actor.userId).toBeTruthy()
    expect(accepted!.actor.agentKey).toBeNull()
  })

  it('set_page_status publishes a ready page, and the event names the account and its agent', async () => {
    expect((await mcp('set_page_status', { page_id: pageId, state: 'approved' })).text).toContain('NOT_READY')
    const set = await mcp<{ page: { status: { state: string } } }>('set_page_status', {
      page_id: pageId,
      state: 'ready_for_review',
      agent_name: 'Flows',
    })
    expect(set.data.page.status.state).toBe('ready_for_review')
    expect((await json<{ frames: unknown[] }>(client.get(`/api/canvases/${canvasId}`))).frames).toHaveLength(1)
    const [changed] = await events('page.status_changed')
    expect(changed).toMatchObject({ page: { id: pageId, state: 'ready_for_review', from: 'not_started' } })
    expect(changed!.actor.name).toBe('Sam Staff')
    expect(changed!.actor.userId).toBeTruthy()
    expect(changed!.actor.agentKey).toBeTruthy()
  })

  it('a thread is marked working, a draft saved and sent, and the client sees the change', async () => {
    const thread = await json<{ id: string }>(
      client.post(`/api/frames/${home}/comments`, { text: 'Make it green', x: 10, y: 10 }),
    )
    const working = await mcp('set_thread_state', { comment_id: thread.id, state: 'working' })
    expect(working.data).toEqual({ comment_id: thread.id, state: 'working' })
    expect((await mcp('set_thread_state', { comment_id: 'nope', state: 'working' })).isError).toBe(true)

    await json(staff.patch(`/api/frames/${home}`, { html: doc('<h1>Home v2, green</h1>') }))
    const saved = await mcp<{ draft: { id: string; status: string } }>('save_draft', {
      frame_ids: [home],
      reply: 'Made it green.',
      comment_id: thread.id,
      agent_name: 'Flows',
    })
    expect(saved.data.draft.status).toBe('open')
    /* nothing has reached the client yet */
    expect(await shown()).toContain('Home v1')
    expect((await mcp('save_draft', { frame_ids: [home], reply: 'again' })).text).toContain('already has an open draft')
    expect((await mcp('publish', { draft_id: saved.data.draft.id, page_id: pageId })).text).toContain('exactly one')

    const sent = await mcp<{ draft: { status: string }; replyId: string }>('publish', {
      draft_id: saved.data.draft.id,
      agent_name: 'Flows',
    })
    expect(sent.data.draft.status).toBe('published')
    expect(await shown()).toContain('Home v2, green')
    const seen = await json<{ comments: { id: string; state?: string; text: string; parentId?: string }[] }>(
      client.get(`/api/canvases/${canvasId}/comments?before=${Date.now() + 60_000}`),
    )
    expect(seen.comments.find((c) => c.id === thread.id)?.state).toBe('changed')
    expect(seen.comments.find((c) => c.parentId === thread.id)?.text).toBe('Made it green.')

    const [published] = await events('drafts.published')
    expect(published!.threads).toEqual([{ id: thread.id, reply: 'Made it green.', replyId: sent.data.replyId }])
    expect(published!.actor.agentKey).toBeTruthy()
    /* the same agent caused the status change and the publish: Flows skips both alike */
    expect(published!.actor.agentKey).toBe((await events('page.status_changed'))[0]!.actor.agentKey)
  })

  it('the client’s answer is its own event, caused by the client and no agent', async () => {
    await json(client.put(`/api/canvases/${canvasId}/pages/${pageId}/status`, { state: 'approved', confirm: true }))
    const [approved] = await events('page.approved')
    expect(approved).toMatchObject({ page: { state: 'approved', from: 'ready_for_review' } })
    expect(approved!.actor).toMatchObject({ name: 'Casey Client', agentKey: null })
    expect((await events('page.status_changed')).map((e) => e.page?.state)).toContain('approved')
  })
})

describe('the client board', () => {
  interface Row {
    canvasId: string
    pages: { state: string }[]
    openComments: number
    waitingOn: string | null
    oldestUnanswered: number | null
    notInLinear: boolean
    drafts: { id: string; reply: string; comment?: { text: string }; frames: { id: string; published: boolean }[] }[]
  }
  const boardRow = async () =>
    (await json<Row[]>(staff.get('/api/client-board'))).find((row) => row.canvasId === canvasId)!

  it('is the team’s: a client account reaches neither it nor the flag', async () => {
    expect((await client.get('/api/client-board')).status).toBe(403)
    expect((await client.put(`/api/canvases/${canvasId}/board-flag`, { notInLinear: true })).status).toBe(403)
  })

  it('lists the canvas with its pages, and whose move it is', async () => {
    /* approved, its one thread answered with a change: the client's move */
    expect(await boardRow()).toMatchObject({
      pages: [{ state: 'approved' }],
      openComments: 1,
      waitingOn: 'client',
      oldestUnanswered: null,
      notInLinear: false,
      drafts: [],
    })
    /* a new comment from the client: ours, since that comment */
    const asked = await json<{ id: string; at: number }>(
      client.post(`/api/frames/${home}/comments`, { text: 'And a bigger logo', x: 20, y: 20 }),
    )
    expect(await boardRow()).toMatchObject({ openComments: 2, waitingOn: 'us', oldestUnanswered: asked.at })
    /* a fix saved for it waits in the queue, with the client's comment and a version to compare */
    await json(staff.patch(`/api/frames/${home}`, { html: doc('<h1>Home v3, bigger logo</h1>') }))
    const saved = await mcp<{ draft: { id: string } }>('save_draft', {
      frame_ids: [home],
      reply: 'Logo is bigger.',
      comment_id: asked.id,
    })
    expect((await boardRow()).drafts).toEqual([
      expect.objectContaining({
        id: saved.data.draft.id,
        reply: 'Logo is bigger.',
        comment: expect.objectContaining({ text: 'And a bigger logo' }),
        frames: [expect.objectContaining({ id: home, published: true })],
      }),
    ])
    /* the picture of what the client has, for the team to set beside the live frame */
    const before = await staff.get(`/i/${home}.png?published`)
    expect(before.status).toBe(200)
    expect(before.headers.get('content-type')).toContain('image/png')
  })

  it('carries the “Not in Linear” flag an agent or a route sets', async () => {
    expect((await mcp('set_not_in_linear', { not_in_linear: true })).data).toEqual({
      canvas_id: canvasId,
      not_in_linear: true,
    })
    expect((await boardRow()).notInLinear).toBe(true)
    await json(staff.put(`/api/canvases/${canvasId}/board-flag`, { notInLinear: false }))
    expect((await boardRow()).notInLinear).toBe(false)
    expect((await staff.put(`/api/canvases/${canvasId}/board-flag`, { notInLinear: 'no' })).status).toBe(400)
  })
})

describe('what the review tools refuse and leave alone', () => {
  it('a page set to the state it has changes nothing: no event, nothing published again', async () => {
    const before = (await events('page.status_changed')).length
    /* the edit behind the last draft set the approved page in progress, with its own event */
    expect((await events('page.status_changed')).at(-1)).toMatchObject({
      page: { state: 'in_progress', from: 'approved' },
    })
    const again = await mcp<{ page: { status: { state: string } } }>('set_page_status', {
      page_id: pageId,
      state: 'in_progress',
    })
    expect(again.data.page.status.state).toBe('in_progress')
    expect(await events('page.status_changed')).toHaveLength(before)
  })

  it('an account that may only comment writes nothing through them', async () => {
    const viewer = await new Client(server).signUp('viewer@playstack.test', 'Vic Viewer')
    await json(staff.post(`/api/canvases/${canvasId}/members`, { email: 'viewer@playstack.test', role: 'comment' }))
    const staffKey = key
    key = (await json<{ secret: string }>(viewer.post('/api/agent-keys', { name: 'viewer-agent' }))).secret
    try {
      const calls: [string, Record<string, unknown>][] = [
        ['invite_to_canvas', { email: 'x@client.test', role: 'view' }],
        ['set_page_status', { page_id: pageId, state: 'in_progress' }],
        ['set_thread_state', { comment_id: 'any', state: 'working' }],
        ['set_not_in_linear', { not_in_linear: true }],
        ['save_draft', { frame_ids: [home], reply: 'hello' }],
        ['publish', { page_id: pageId }],
      ]
      for (const [tool, args] of calls) expect((await mcp(tool, args)).isError, tool).toBe(true)
      expect((await viewer.get('/api/client-board')).status).toBe(200)
      expect(await json<unknown[]>(viewer.get('/api/client-board'))).toEqual([])
    } finally {
      key = staffKey
    }
  })

  it('inviting an address that has an account adds it at once, put down to the inviter and its agent', async () => {
    const before = (await events('invite.accepted')).length
    const invited = await mcp<{ member: boolean }>('invite_to_canvas', {
      email: 'viewer@playstack.test',
      role: 'view',
      agent_name: 'Flows',
    })
    /* already a member: its role is set, and nobody joined */
    expect(invited.data.member).toBe(true)
    expect(await events('invite.accepted')).toHaveLength(before)
    await new Client(server).signUp('newcomer@playstack.test', 'Nia New')
    await mcp('invite_to_canvas', { email: 'newcomer@playstack.test', role: 'view', agent_name: 'Flows' })
    const joined = (await events('invite.accepted')).at(-1)!
    expect(joined).toMatchObject({ invite: { email: 'newcomer@playstack.test', role: 'view' } })
    expect(joined.actor.name).toBe('Sam Staff')
    expect(joined.actor.agentKey).toBe((await events('drafts.published'))[0]!.actor.agentKey)
  })
})
