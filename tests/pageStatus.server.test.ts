import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, mailTo, startServer, type Server } from './harness.ts'

/* Page status and thread states: the team moves a page to ready for review (which publishes
   it), the client answers, and a thread says where the client's comment stands. */

let server: Server
let staff: Client
let client: Client
let canvasId: string
let pageId: string
let home: string

interface Status {
  state: string
  by: string
  byUserId?: string
  at: number
  note?: string
}
interface Page {
  id: string
  status?: Status
}
interface Comment {
  id: string
  state?: string
  changedFrom?: string
  changedTo?: string
  resolvedAt?: number
  snapshotId?: string
}

const doc = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`

async function json<T>(res: Response | Promise<Response>): Promise<T> {
  const answered = await res
  expect(answered.status, await answered.clone().text()).toBe(200)
  return (await answered.json()) as T
}

const setStatus = (who: Client, body: Record<string, unknown>) =>
  who.put(`/api/canvases/${canvasId}/pages/${pageId}/status`, body)

const statusOf = async (who: Client) =>
  (await json<{ pages: Page[] }>(who.get(`/api/canvases/${canvasId}`))).pages.find((p) => p.id === pageId)?.status

const edit = (body: string) => json(staff.patch(`/api/frames/${home}`, { html: doc(body) }))

const clientComments = async () =>
  (await json<{ comments: Comment[] }>(client.get(`/api/canvases/${canvasId}/comments?before=${Date.now() + 60_000}`)))
    .comments

async function comment(text: string): Promise<Comment> {
  return json<Comment>(client.post(`/api/frames/${home}/comments`, { text, x: 10, y: 10 }))
}

beforeAll(async () => {
  server = await startServer({ SIGNUP_INVITE_ONLY: 'true', SIGNUP_EMAIL_DOMAINS: 'playstack.test' })
  staff = await new Client(server).signUp('staff@playstack.test', 'Sam Staff')
  const canvas = await json<{ id: string; pages: Page[] }>(staff.post('/api/canvases', { name: 'Acme site' }))
  canvasId = canvas.id
  pageId = canvas.pages[0]!.id
  const frame = await json<{ id: string }>(
    staff.post(`/api/canvases/${canvasId}/frames`, {
      name: 'Home',
      html: doc('<h1>Home v1</h1>'),
      width: 800,
      height: 600,
      pageId,
    }),
  )
  home = frame.id
  await staff.post(`/api/canvases/${canvasId}/members`, { email: 'casey@client.test', role: 'comment' })
  client = new Client(server)
  await client.post('/api/auth/email-otp/send-verification-otp', { email: 'casey@client.test', type: 'sign-in' })
  const code = (await mailTo(server, 'casey@client.test')).at(-1)?.subject.match(/\b\d{6}\b/)?.[0]
  await json(client.post('/api/auth/sign-in/email-otp', { email: 'casey@client.test', otp: code }))
}, 90_000)

afterAll(() => server?.stop())

describe('page status', () => {
  it('starts as not started, and only the team moves it forward', async () => {
    expect(await statusOf(staff)).toBeUndefined()
    expect((await setStatus(client, { state: 'in_progress' })).status).toBe(403)
    expect((await setStatus(client, { state: 'ready_for_review' })).status).toBe(403)
    expect((await setStatus(staff, { state: 'nonsense' })).status).toBe(400)
    /* a page nobody was asked about cannot be answered */
    expect((await setStatus(client, { state: 'approved' })).status).toBe(409)
    await json(setStatus(staff, { state: 'in_progress' }))
    expect(await statusOf(staff)).toMatchObject({ state: 'in_progress', by: 'Sam Staff' })
  })

  it('ready for review publishes the page, and the client is told where it stands', async () => {
    expect((await json<{ frames: unknown[] }>(client.get(`/api/canvases/${canvasId}`))).frames).toEqual([])
    await json(setStatus(staff, { state: 'ready_for_review' }))
    const seen = await json<{ frames: { html?: string }[]; pages: Page[] }>(client.get(`/api/canvases/${canvasId}`))
    expect(seen.frames).toHaveLength(1)
    const status = seen.pages.find((p) => p.id === pageId)?.status
    expect(status).toMatchObject({ state: 'ready_for_review', by: 'Sam Staff' })
    /* a name, never an account id */
    expect(status?.byUserId).toBeUndefined()
  })

  it("the client's list of canvases carries each page and where it stands", async () => {
    const [listed] = await json<{ id: string; pages: (Page & { name: string; previewFrameId?: string })[] }[]>(
      client.get('/api/canvases'),
    )
    expect(listed!.id).toBe(canvasId)
    const page = listed!.pages.find((p) => p.id === pageId)!
    expect(page.status).toMatchObject({ state: 'ready_for_review' })
    expect(page.status?.byUserId).toBeUndefined()
    /* previewed by a frame published on that page */
    expect(page.previewFrameId).toBe(home)
  })

  it("a page with no status and nothing published is the team's own: clients are not shown it", async () => {
    const before = await json<{ pages: Page[] }>(staff.get(`/api/canvases/${canvasId}`))
    const scratch = { id: 'scratch-page', name: 'Scratch' }
    await json(
      staff.put(`/api/canvases/${canvasId}/pages`, { pages: [...before.pages, scratch], expectedPages: before.pages }),
    )
    const names = async () => {
      const [listed] = await json<{ pages: { name: string }[] }[]>(client.get('/api/canvases'))
      const opened = await json<{ pages: { name: string }[] }>(client.get(`/api/canvases/${canvasId}`))
      return [listed!.pages.map((p) => p.name), opened.pages.map((p) => p.name)]
    }
    for (const shown of await names()) expect(shown).not.toContain('Scratch')
    /* said to be on its way, it is listed */
    await json(staff.put(`/api/canvases/${canvasId}/pages/${scratch.id}/status`, { state: 'not_started' }))
    for (const shown of await names()) expect(shown).toContain('Scratch')
  })

  it('asking for changes needs a note or an open comment', async () => {
    const bare = await setStatus(client, { state: 'changes_requested' })
    expect(bare.status).toBe(400)
    expect(await bare.json()).toMatchObject({ code: 'NOTE_REQUIRED' })
    await json(setStatus(client, { state: 'changes_requested', note: '  Make the headline bolder  ' }))
    expect(await statusOf(staff)).toMatchObject({
      state: 'changes_requested',
      by: 'Casey',
      note: 'Make the headline bolder',
    })
    /* with a comment open, no note is needed */
    await json(setStatus(staff, { state: 'ready_for_review' }))
    await comment('The headline feels small')
    await json(setStatus(client, { state: 'changes_requested' }))
    expect((await statusOf(client))?.note).toBeUndefined()
  })

  it('approving with comments open asks first, then records who approved and when', async () => {
    await json(setStatus(staff, { state: 'ready_for_review' }))
    const asked = await setStatus(client, { state: 'approved' })
    expect(asked.status).toBe(409)
    expect(await asked.json()).toMatchObject({ code: 'OPEN_COMMENTS', open: 1 })
    const before = Date.now()
    await json(setStatus(client, { state: 'approved', confirm: true }))
    const status = await statusOf(client)
    expect(status).toMatchObject({ state: 'approved', by: 'Casey' })
    expect(status!.at).toBeGreaterThanOrEqual(before)
  })

  it('an approved page can be reopened by the client, and editing it sets it in progress', async () => {
    await json(setStatus(client, { state: 'ready_for_review' }))
    expect((await statusOf(staff))?.state).toBe('ready_for_review')
    await json(setStatus(client, { state: 'approved', confirm: true }))
    await edit('<h1>Home v2</h1>')
    expect(await statusOf(staff)).toMatchObject({ state: 'in_progress' })
    /* a rename is not an edit of the design */
    await json(setStatus(staff, { state: 'ready_for_review' }))
    await json(setStatus(client, { state: 'approved', confirm: true }))
    await json(staff.patch(`/api/frames/${home}`, { name: 'Home page' }))
    expect((await statusOf(staff))?.state).toBe('approved')
  })

  it('a copy of the canvas starts over: nobody approved the copy', async () => {
    const copy = await json<{ id: string }>(staff.post(`/api/canvases/${canvasId}/duplicate`, {}))
    const pages = (await json<{ pages: Page[] }>(staff.get(`/api/canvases/${copy.id}`))).pages
    expect(pages.every((p) => !p.status)).toBe(true)
  })

  it('survives a page rename', async () => {
    const pages = (await json<{ pages: { id: string; name: string }[] }>(staff.get(`/api/canvases/${canvasId}`))).pages
    await json(
      staff.put(`/api/canvases/${canvasId}/pages`, {
        pages: pages.map(({ id }) => ({ id, name: 'Landing' })),
        expectedPages: pages,
      }),
    )
    expect((await statusOf(staff))?.state).toBe('approved')
  })
})

describe('thread states', () => {
  let thread: Comment

  it('a thread starts received; the team marks it working on it', async () => {
    thread = await comment('Can the button be green?')
    expect(thread.state).toBeUndefined()
    expect((await client.put(`/api/comments/${thread.id}/state`, { state: 'working' })).status).toBe(403)
    expect((await staff.put(`/api/comments/${thread.id}/state`, { state: 'changed' })).status).toBe(400)
    await json(staff.put(`/api/comments/${thread.id}/state`, { state: 'working' }))
    expect((await clientComments()).find((c) => c.id === thread.id)?.state).toBe('working')
    /* a reply while it is being worked on does not take it off the team's hands */
    await json(client.post(`/api/comments/${thread.id}/replies`, { text: 'A darker green if possible' }))
    expect((await clientComments()).find((c) => c.id === thread.id)?.state).toBe('working')
  })

  it('sending a draft marks it changed, with the versions before and after', async () => {
    await edit('<h1>Home v3</h1><button>Green</button>')
    const draft = await json<{ id: string }>(
      staff.post(`/api/canvases/${canvasId}/drafts`, {
        frameIds: [home],
        reply: 'Made it green.',
        commentId: thread.id,
      }),
    )
    await json(staff.post(`/api/canvases/${canvasId}/drafts/${draft.id}/publish`, {}))
    const now = (await clientComments()).find((c) => c.id === thread.id)!
    expect(now.state).toBe('changed')
    expect(now.changedFrom).toBe(thread.snapshotId)
    expect(now.changedTo).toBeTruthy()
    expect(now.changedTo).not.toBe(now.changedFrom)
    /* the client reads both versions */
    const was = await json<{ html: string }>(client.get(`/api/canvases/${canvasId}/published/${now.changedFrom}`))
    const is = await json<{ html: string }>(client.get(`/api/canvases/${canvasId}/published/${now.changedTo}`))
    expect(was.html).not.toContain('Green')
    expect(is.html).toContain('Green')
  })

  it('"Not quite" (a reply) hands it back as received; "Looks good" closes it', async () => {
    await json(client.post(`/api/comments/${thread.id}/replies`, { text: 'Not quite: darker green please' }))
    const back = (await clientComments()).find((c) => c.id === thread.id)!
    expect(back.state).toBeUndefined()
    /* the versions around that change went with it */
    expect(back.changedFrom).toBeUndefined()
    expect(back.changedTo).toBeUndefined()
    await json(client.post(`/api/comments/${thread.id}/resolve`, {}))
    expect((await clientComments()).find((c) => c.id === thread.id)?.resolvedAt).toBeTruthy()
    /* a closed thread takes no state */
    expect((await staff.put(`/api/comments/${thread.id}/state`, { state: 'working' })).status).toBe(409)
  })

  it('a thread clients are not shown takes no state', async () => {
    const own = await json<Comment>(staff.post(`/api/frames/${home}/comments`, { text: 'internal', x: 5, y: 5 }))
    expect((await staff.put(`/api/comments/${own.id}/state`, { state: 'working' })).status).toBe(409)
  })
})

describe('a client account invited at edit is capped at comment', () => {
  let editCanvasId: string
  let editPageId: string
  let editorClient: Client

  const editStatus = (body: Record<string, unknown>) =>
    editorClient.put(`/api/canvases/${editCanvasId}/pages/${editPageId}/status`, body)

  beforeAll(async () => {
    const canvas = await json<{ id: string; pages: Page[] }>(
      staff.post('/api/canvases', { name: 'Acme site, edit invite' }),
    )
    editCanvasId = canvas.id
    editPageId = canvas.pages[0]!.id
    await json(
      staff.post(`/api/canvases/${editCanvasId}/frames`, {
        name: 'Home',
        html: doc('<h1>Edit invite</h1>'),
        width: 800,
        height: 600,
        pageId: editPageId,
      }),
    )
    await staff.post(`/api/canvases/${editCanvasId}/members`, {
      email: 'edit@client.test',
      role: 'edit',
      name: 'Edie Client',
    })
    editorClient = new Client(server)
    await editorClient.post('/api/auth/email-otp/send-verification-otp', { email: 'edit@client.test', type: 'sign-in' })
    const code = (await mailTo(server, 'edit@client.test')).at(-1)?.subject.match(/\b\d{6}\b/)?.[0]
    await json(editorClient.post('/api/auth/sign-in/email-otp', { email: 'edit@client.test', otp: code }))
  }, 90_000)

  it('cannot move the page forward, and answering publishes nothing', async () => {
    for (const state of ['in_progress', 'not_started', 'ready_for_review']) {
      expect((await editStatus({ state })).status).toBe(403)
    }
    expect((await json<{ frames: unknown[] }>(editorClient.get(`/api/canvases/${editCanvasId}`))).frames).toEqual([])
  })

  it('can still request changes and approve once the page is ready for review', async () => {
    await json(staff.put(`/api/canvases/${editCanvasId}/pages/${editPageId}/status`, { state: 'ready_for_review' }))
    await json(editStatus({ state: 'changes_requested', note: 'Make it brighter' }))
    const changed = (await json<{ pages: Page[] }>(editorClient.get(`/api/canvases/${editCanvasId}`))).pages.find(
      (p) => p.id === editPageId,
    )?.status
    expect(changed).toMatchObject({ state: 'changes_requested', by: 'Edie Client' })
    await json(staff.put(`/api/canvases/${editCanvasId}/pages/${editPageId}/status`, { state: 'ready_for_review' }))
    await json(editStatus({ state: 'approved' }))
    const approved = (await json<{ pages: Page[] }>(editorClient.get(`/api/canvases/${editCanvasId}`))).pages.find(
      (p) => p.id === editPageId,
    )?.status
    expect(approved).toMatchObject({ state: 'approved', by: 'Edie Client' })
  })
})
