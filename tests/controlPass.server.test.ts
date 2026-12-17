import { createServer, type Server as HttpServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client, startServer, type Server } from './harness.ts'

/**
 * Playstack Control's pass at /mcp: Control signs a 60-second ES256 JWT naming
 * the person's email, made out to this server's /mcp, and the account with
 * that email is the caller. A stand-in for Control serves the keys.
 */

let server: Server
let control: HttpServer
let issuer: string
let privateKey: CryptoKey
let otherKey: CryptoKey

beforeAll(async () => {
  const keys = await generateKeyPair('ES256')
  privateKey = keys.privateKey
  otherKey = (await generateKeyPair('ES256')).privateKey
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'control', alg: 'ES256' }
  control = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(req.url === '/api/auth/jwks' ? { keys: [jwk] } : {}))
  })
  await new Promise<void>((resolve) => control.listen(0, '127.0.0.1', resolve))
  issuer = `http://127.0.0.1:${(control.address() as AddressInfo).port}/api/auth`
  server = await startServer({ CONTROL_ISSUER: issuer })
}, 70_000)

afterAll(async () => {
  control?.close()
  await server?.stop()
})

async function pass(claims: JWTPayload = {}, key = privateKey) {
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({
    iss: issuer,
    aud: `${server.base}/mcp`,
    iat: now,
    exp: now + 60,
    email: 'PASS-OWNER@test.dev',
    via: 'control',
    ...claims,
  })
    .setProtectedHeader({ alg: 'ES256', kid: 'control' })
    .sign(key)
}

function mcpInitialize(bearer: string) {
  return fetch(`${server.base}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${bearer}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'control-pass-test', version: '1.0.0' },
      },
    }),
  })
}

describe("Control's pass at /mcp", () => {
  beforeAll(async () => {
    await new Client(server).signUp('pass-owner@test.dev', 'Owner')
  })

  it('lets in the account with the pass email, whatever its case', async () => {
    const res = await mcpInitialize(await pass())
    expect(res.status).toBe(200)
  })

  it('refuses a pass for another server, without its claim, too old, from another key, or for no account', async () => {
    const now = Math.floor(Date.now() / 1000)
    for (const bearer of [
      await pass({ aud: 'https://elsewhere.test/mcp' }),
      await pass({ via: 'someone' }),
      await pass({ iat: now - 600 }),
      await pass({}, otherKey),
      await pass({ email: 'nobody@test.dev' }),
    ]) {
      const res = await mcpInitialize(bearer)
      expect(res.status).toBe(401)
      expect(res.headers.get('www-authenticate')).toBeNull()
    }
  })
})
