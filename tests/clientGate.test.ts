import { describe, expect, it } from 'vitest'
import type { Request, Response } from 'express'
import { CLIENT_ROUTES, clientGate } from '../server/clientGate.ts'
import { signInCodeMail } from '../server/emailLayout.ts'

function ask(method: string, url: string, client: boolean) {
  const req = { method, originalUrl: url, user: { id: 'u', name: 'U', email: 'u@x', client } } as unknown as Request
  let status = 200
  let body: unknown
  let passed = false
  const res = {
    status(code: number) {
      status = code
      return this
    },
    json(answer: unknown) {
      body = answer
      return this
    },
  } as unknown as Response
  clientGate(req, res, () => (passed = true))
  return { passed, status, body }
}

describe('the client route gate', () => {
  it('lets staff through to everything', () => {
    expect(ask('POST', '/api/canvases', false).passed).toBe(true)
    expect(ask('GET', '/api/agent-keys', false).passed).toBe(true)
  })

  it('lets a client reach a listed route, whatever ids and query it carries', () => {
    expect(ask('GET', '/api/canvases/abc123XYZ_?x=1', true).passed).toBe(true)
    expect(ask('POST', '/api/comments/k3J9/replies', true).passed).toBe(true)
    expect(ask('POST', '/api/invites/id.mac/accept', true).passed).toBe(true)
  })

  it('refuses a client everything else, with a code the app can read', () => {
    for (const [method, url] of [
      ['POST', '/api/canvases'],
      ['DELETE', '/api/canvases/abc'],
      ['GET', '/api/agent-keys'],
      ['GET', '/api/canvases/abc/members'],
      ['GET', '/api/frames/f1/versions'],
      ['GET', '/api/a-route-added-tomorrow'],
    ] as const) {
      const answer = ask(method, url, true)
      expect(answer.passed, `${method} ${url}`).toBe(false)
      expect(answer.status).toBe(403)
      expect(answer.body).toMatchObject({ code: 'CLIENT_ACCOUNT' })
    }
  })

  it('lists no write to a canvas, a frame, a key or an account', () => {
    const writes = [...CLIENT_ROUTES].filter((route) => !route.startsWith('GET '))
    expect(writes.sort()).toEqual([
      'POST /api/comments/:id/replies',
      'POST /api/comments/:id/resolve',
      'POST /api/frames/:id/comments',
      'POST /api/invites/:id/accept',
      'PUT /api/canvases/:id/pages/:id/status',
    ])
  })
})

describe('the sign-in code mail', () => {
  const mail = signInCodeMail('casey@client.test', '482913', 10)

  it('leads the subject with the code and names the product', () => {
    expect(mail.subject).toBe('482913 is your Playstack Canvas code')
  })

  it('carries the code in both forms and never the old name', () => {
    expect(mail.text).toContain('482913')
    expect(mail.html).toContain('482913')
    expect(mail.html).toContain('casey@client.test')
    expect(`${mail.text}${mail.html}`).not.toMatch(/doop/i)
  })

  it('escapes what it is given', () => {
    expect(signInCodeMail('<b>@x', '1', 10).html).toContain('&lt;b&gt;@x')
  })

  it('writes no en dash', () => {
    expect(`${mail.subject}${mail.text}${mail.html}`).not.toContain('–')
  })
})
