import { describe, expect, it } from 'vitest'
import {
  clientMayCall,
  inviteEmailFrom,
  isStaffEmail,
  parseEmailList,
  signInRefusal,
  signupRefusal,
} from '../shared/clients.ts'

const STAFF = ['playstack.com.au']
const base = { staffDomains: STAFF, adminEmails: [] as string[], invited: false, staffProviderReady: true }

describe('signupRefusal', () => {
  it('lets staff in through Microsoft or SSO only', () => {
    expect(signupRefusal({ ...base, email: 'jo@playstack.com.au', method: 'microsoft' })).toBeNull()
    expect(signupRefusal({ ...base, email: 'jo@playstack.com.au', method: 'oidc' })).toBeNull()
    expect(signupRefusal({ ...base, email: 'Jo@Playstack.com.au', method: 'credential' })?.code).toBe(
      'STAFF_USE_MICROSOFT',
    )
  })

  it('lets staff use a password while neither Microsoft nor SSO is set up', () => {
    expect(
      signupRefusal({ ...base, staffProviderReady: false, email: 'jo@playstack.com.au', method: 'credential' }),
    ).toBeNull()
  })

  it('refuses anyone nobody invited', () => {
    expect(signupRefusal({ ...base, email: 'sam@acme.com', method: 'credential' })?.code).toBe('SIGNUP_RESTRICTED')
    expect(signupRefusal({ ...base, email: 'sam@acme.com', method: 'microsoft' })?.code).toBe('SIGNUP_RESTRICTED')
  })

  it('lets an invited person in by password or Microsoft', () => {
    expect(signupRefusal({ ...base, invited: true, email: 'sam@acme.com', method: 'credential' })).toBeNull()
    expect(signupRefusal({ ...base, invited: true, email: 'sam@acme.com', method: 'microsoft' })).toBeNull()
    expect(signupRefusal({ ...base, invited: true, email: 'sam@acme.com', method: 'oidc' })?.code).toBe(
      'SIGNUP_METHOD_NOT_ALLOWED',
    )
  })

  it('refuses Google, GitHub, Apple and magic links for everyone', () => {
    for (const method of ['google', 'github', 'apple', 'magic-link']) {
      expect(signupRefusal({ ...base, invited: true, email: 'sam@acme.com', method })?.code).toBe(
        'SIGNUP_METHOD_NOT_ALLOWED',
      )
      expect(signupRefusal({ ...base, email: 'jo@playstack.com.au', method })?.code).toBe('SIGNUP_METHOD_NOT_ALLOWED')
    }
  })

  it("lets the operator's own ADMIN_EMAILS address in, and an admin's create-user call", () => {
    expect(
      signupRefusal({ ...base, adminEmails: ['ops@example.com'], email: 'ops@example.com', method: 'credential' }),
    ).toBeNull()
    expect(signupRefusal({ ...base, email: 'anyone@acme.com', method: 'admin' })).toBeNull()
  })
})

describe('signInRefusal', () => {
  it('keeps staff off passwords once Microsoft or SSO is set up', () => {
    expect(
      signInRefusal({
        email: 'jo@playstack.com.au',
        method: 'credential',
        staffDomains: STAFF,
        staffProviderReady: true,
      })?.code,
    ).toBe('STAFF_USE_MICROSOFT')
    expect(
      signInRefusal({
        email: 'jo@playstack.com.au',
        method: 'credential',
        staffDomains: STAFF,
        staffProviderReady: false,
      }),
    ).toBeNull()
    expect(
      signInRefusal({
        email: 'jo@playstack.com.au',
        method: 'microsoft',
        staffDomains: STAFF,
        staffProviderReady: true,
      }),
    ).toBeNull()
  })

  it('lets a client sign in by password, and nobody through Google', () => {
    expect(
      signInRefusal({ email: 'sam@acme.com', method: 'credential', staffDomains: STAFF, staffProviderReady: true }),
    ).toBeNull()
    expect(
      signInRefusal({ email: 'sam@acme.com', method: 'google', staffDomains: STAFF, staffProviderReady: true })?.code,
    ).toBe('SIGNUP_METHOD_NOT_ALLOWED')
  })
})

describe('clientMayCall', () => {
  it('keeps a client away from agents, models and the ways an agent connects', () => {
    for (const path of [
      '/agent-keys',
      '/agent-runners',
      '/model-account/anthropic-key',
      '/custom-providers',
      '/skills',
      '/agents',
      '/local-agent/jobs',
      '/mcp-consent',
      '/cli/connect',
      '/tasks/t1/feedback',
      '/comments/c1/retry',
      '/canvases/c1/cards',
      '/canvases/c1/agents',
      '/canvases/c1/import',
      '/canvases/c1/storybook/sync',
      '/automations',
      '/integrations',
    ])
      expect(clientMayCall('POST', path), path).toBe(false)
  })

  it('keeps a client from making canvases or workspaces of its own', () => {
    expect(clientMayCall('POST', '/canvases')).toBe(false)
    expect(clientMayCall('POST', '/canvases/c1/duplicate')).toBe(false)
    expect(clientMayCall('POST', '/workspaces')).toBe(false)
    expect(clientMayCall('PUT', '/canvases/c1/publish')).toBe(false)
  })

  it('leaves reading, commenting and editing a canvas to its role', () => {
    expect(clientMayCall('GET', '/canvases')).toBe(true)
    expect(clientMayCall('GET', '/canvases/c1')).toBe(true)
    expect(clientMayCall('GET', '/canvases/c1/library')).toBe(true)
    expect(clientMayCall('GET', '/workspaces')).toBe(true)
    expect(clientMayCall('POST', '/frames/f1/comments')).toBe(true)
    expect(clientMayCall('POST', '/comments/c1/replies')).toBe(true)
    expect(clientMayCall('PATCH', '/frames/f1')).toBe(true)
    expect(clientMayCall('POST', '/canvases/c1/pages/p1/duplicate')).toBe(true)
    expect(clientMayCall('GET', '/me')).toBe(true)
  })
})

describe('email lists', () => {
  it('reads pasted addresses, names and duplicates included', () => {
    expect(parseEmailList('Jane@Acme.com, sam@acme.com;\n<lee@acme.com> jane@acme.com bad@ nope')).toEqual({
      emails: ['jane@acme.com', 'sam@acme.com', 'lee@acme.com'],
      invalid: ['bad@'],
    })
  })

  it('reads the address an invite link carries', () => {
    expect(inviteEmailFrom('?invite=Sam%40Acme.com')).toBe('sam@acme.com')
    expect(inviteEmailFrom('?invite=not-an-email')).toBeNull()
    expect(inviteEmailFrom('')).toBeNull()
  })

  it('tells staff by domain', () => {
    expect(isStaffEmail('jo@playstack.com.au', STAFF)).toBe(true)
    expect(isStaffEmail('jo@playstack.com.au.evil.com', STAFF)).toBe(false)
    expect(isStaffEmail('jo@acme.com', STAFF)).toBe(false)
  })
})
