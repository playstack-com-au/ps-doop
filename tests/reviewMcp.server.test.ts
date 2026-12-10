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
