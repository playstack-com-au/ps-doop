import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, mailTo, startServer, type Server } from './harness.ts'

/* Client accounts end to end on a server that only lets invited addresses in: a canvas invite
   to an address with no account, the code that signs it in, what the account is and is not
   given, and what it is refused. */

let server: Server
let owner: Client
let canvasId: string

interface Invite {
  id: string
  email: string
  role: string
  url: string
}

const tokenOf = (invite: Invite) => new URL(invite.url).pathname.split('/').pop() ?? ''

async function invite(email: string, role = 'comment', name?: string): Promise<Invite> {
  const res = await owner.post(`/api/canvases/${canvasId}/members`, { email, role, ...(name ? { name } : {}) })
  expect(res.status, await res.clone().text()).toBe(200)
  return ((await res.json()) as { invite: Invite }).invite
}

const sendCode = (client: Client, email: string) =>
  client.post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' })

async function codeFor(email: string): Promise<string> {
  const mail = (await mailTo(server, email)).at(-1)
  const code = mail?.subject.match(/\b\d{6}\b/)?.[0]
  if (!code) throw new Error(`no code mailed to ${email}`)
  return code
}

async function signInWithCode(email: string): Promise<Client> {
  const client = new Client(server)
  expect((await sendCode(client, email)).status).toBe(200)
  const res = await client.post('/api/auth/sign-in/email-otp', { email, otp: await codeFor(email) })
  expect(res.status, await res.clone().text()).toBe(200)
  return client
}

beforeAll(async () => {
  server = await startServer({ SIGNUP_INVITE_ONLY: 'true', SIGNUP_EMAIL_DOMAINS: 'playstack.test' })
  owner = await new Client(server).signUp('staff@playstack.test', 'Sam Staff')
  const made = await owner.post('/api/canvases', { name: 'Acme site' })
  canvasId = ((await made.json()) as { id: string }).id
}, 70_000)

afterAll(() => server?.stop())

describe('invite-only sign-up', () => {
  it('refuses an address nothing names, by password and by code', async () => {
    const stranger = new Client(server)
    const res = await stranger.post('/api/auth/sign-up/email', {
      email: 'stranger@example.com',
      password: 'password12345',
      name: 'Stranger',
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'SIGNUP_INVITE_ONLY' })

    /* asking for a code answers alike for any address and mails nothing */
    expect((await sendCode(stranger, 'stranger@example.com')).status).toBe(200)
    expect(await mailTo(server, 'stranger@example.com')).toEqual([])
  })
})

describe('a canvas invite to an address without an account', () => {
  it('answers with an invite link instead of refusing, and lists it as pending', async () => {
    const made = await invite('casey@client.test', 'comment', 'Casey Client')
    expect(made.url).toMatch(/\/invite\/[\w-]+\.[\w-]+$/)
    const pending = (await (await owner.get(`/api/canvases/${canvasId}/invites`)).json()) as Invite[]
    expect(pending.map((p) => p.email)).toContain('casey@client.test')
  })

  it('tells the invite page who it was shared with, and signs nobody in', async () => {
    const made = await invite('casey@client.test')
    const visitor = new Client(server)
    const res = await visitor.get(`/api/invites/${tokenOf(made)}`)
    expect(await res.json()).toMatchObject({
      email: 'casey@client.test',
      canvasName: 'Acme site',
      invitedBy: 'Sam Staff',
      expired: false,
    })
    expect(visitor.cookies.size).toBe(0)
    expect((await visitor.get('/api/me')).status).toBe(401)
    expect((await visitor.post(`/api/invites/${tokenOf(made)}/accept`)).status).toBe(401)
  })

  it('answers 404 for a token it did not sign', async () => {
    const made = await invite('casey@client.test')
    const forged = `${made.id}.${'A'.repeat(43)}`
    expect((await new Client(server).get(`/api/invites/${forged}`)).status).toBe(404)
  })

  it('is honoured when the account is made with a code, as a client', async () => {
    await invite('casey@client.test', 'comment', 'Casey Client')
    const casey = await signInWithCode('casey@client.test')

    const me = (await (await casey.get('/api/me')).json()) as { name: string; client: boolean }
    expect(me).toMatchObject({ name: 'Casey Client', client: true })

    /* the one canvas they were invited to, as a commenter, and none of their own */
    const list = (await (await casey.get('/api/canvases')).json()) as { id: string }[]
    expect(list.map((c) => c.id)).toEqual([canvasId])
    const canvas = (await (await casey.get(`/api/canvases/${canvasId}`)).json()) as { role: string }
    expect(canvas.role).toBe('comment')
    expect(await casey.joinWs(canvasId)).toEqual({ kind: 'init' })

    /* taken up: no longer pending */
    const pending = (await (await owner.get(`/api/canvases/${canvasId}/invites`)).json()) as Invite[]
    expect(pending.map((p) => p.email)).not.toContain('casey@client.test')
  })

  it('keeps a session for 90 days', async () => {
    const casey = await signInWithCode('casey@client.test')
    const { session } = (await (await casey.get('/api/auth/get-session')).json()) as { session: { expiresAt: string } }
    const days = (new Date(session.expiresAt).getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(89)
    expect(days).toBeLessThanOrEqual(90)
  })

  it('names a client from the address when the invite gave no name', async () => {
    await invite('jo.bloggs@client.test')
    const jo = await signInWithCode('jo.bloggs@client.test')
    expect(await (await jo.get('/api/me')).json()).toMatchObject({ name: 'Jo Bloggs', client: true })
  })
})

describe('what a client account is refused', () => {
  let casey: Client
  beforeAll(async () => {
    await invite('casey@client.test')
    casey = await signInWithCode('casey@client.test')
  })

  it('makes no canvas, key, webhook or workspace, and reads no settings', async () => {
    for (const [method, path] of [
      ['POST', '/api/canvases'],
      ['GET', '/api/agent-keys'],
      ['POST', '/api/agent-keys'],
      ['GET', '/api/webhooks'],
      ['POST', '/api/workspaces'],
      ['GET', '/api/agent-runners'],
      ['GET', `/api/canvases/${canvasId}/members`],
      ['GET', `/api/canvases/${canvasId}/activity`],
      ['GET', `/api/canvases/${canvasId}/export.pdf`],
    ] as const) {
      const res = await casey.req(path, { method, ...(method === 'POST' ? { body: '{}' } : {}) })
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(await res.json(), `${method} ${path}`).toMatchObject({ code: 'CLIENT_ACCOUNT' })
    }
  })

  it('still comments on the canvas it was invited to', async () => {
    expect((await casey.get(`/api/canvases/${canvasId}/people`)).status).toBe(200)
  })

  it('cannot start an MCP sign-in', async () => {
    const res = await casey.get('/api/auth/mcp/authorize?client_id=x&response_type=code')
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'CLIENT_ACCOUNT' })
    expect((await casey.post('/api/mcp-consent', {})).status).toBe(403)
  })
})

describe('the invite page, signed in', () => {
  it('tells another account whose invite it is', async () => {
    const made = await invite('robin@client.test')
    const res = await owner.post(`/api/invites/${tokenOf(made)}/accept`)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({
      code: 'WRONG_ACCOUNT',
      sharedWith: 'robin@client.test',
      signedInAs: 'staff@playstack.test',
    })
  })

  it('answers the canvas to the account it was shared with, again and again', async () => {
    const made = await invite('robin@client.test')
    const robin = await signInWithCode('robin@client.test')
    for (let i = 0; i < 2; i++) {
      const res = await robin.post(`/api/invites/${tokenOf(made)}/accept`)
      expect(await res.json()).toEqual({ canvasId })
    }
  })

  it('withdraws an invite nobody took up, which then lets nobody sign up', async () => {
    const made = await invite('late@client.test')
    expect((await owner.delete(`/api/canvases/${canvasId}/invites/${made.id}`)).status).toBe(200)
    expect((await new Client(server).get(`/api/invites/${tokenOf(made)}`)).status).toBe(404)
    const late = new Client(server)
    await sendCode(late, 'late@client.test')
    expect(await mailTo(server, 'late@client.test')).toEqual([])
  })
})

describe('sign-in codes', () => {
  it('are six digits in a designed mail that names the address', async () => {
    await invite('pat@client.test')
    await sendCode(new Client(server), 'pat@client.test')
    const mail = (await mailTo(server, 'pat@client.test')).at(-1) as { subject: string; text: string; html?: string }
    expect(mail.subject).toMatch(/^\d{6} is your Playstack Canvas code$/)
    expect(mail.text).toContain('continue as pat@client.test')
    expect(mail.html).toContain('Playstack Canvas')
    expect(mail.html).not.toMatch(/doop/i)
  })

  it('stop working after three wrong tries, until a new one is sent', async () => {
    await invite('pat@client.test')
    const pat = new Client(server)
    await sendCode(pat, 'pat@client.test')
    const real = await codeFor('pat@client.test')
    const wrong = real === '000000' ? '111111' : '000000'
    const attempt = (otp: string) => pat.post('/api/auth/sign-in/email-otp', { email: 'pat@client.test', otp })
    for (let i = 0; i < 3; i++) expect(await (await attempt(wrong)).json()).toMatchObject({ code: 'INVALID_OTP' })
    const locked = await attempt(real)
    expect(locked.status).toBe(403)
    expect(await locked.json()).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' })

    await sendCode(pat, 'pat@client.test')
    expect((await attempt(await codeFor('pat@client.test'))).status).toBe(200)
  })
})

describe('staff', () => {
  it('are not made clients by a canvas invite, and keep their first canvas', async () => {
    /* an address on the team's domain is staff whatever invites it */
    await invite('staff2@playstack.test')
    const staff = await signInWithCode('staff2@playstack.test')
    expect(await (await staff.get('/api/me')).json()).toMatchObject({ client: false })
    const list = (await (await staff.get('/api/canvases')).json()) as { id: string }[]
    expect(list.length).toBe(2)
    expect((await staff.get('/api/agent-keys')).status).toBe(200)
  })
})
