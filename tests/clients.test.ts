import { describe, expect, it } from 'vitest'
import { emailChangeRefusal, isStaffEmail, parseEmailList, signInRefusal } from '../shared/clients.ts'

const STAFF = ['playstack.com.au']
const base = { staffDomains: STAFF, staffProviderReady: true }

describe('signInRefusal', () => {
  it('lets staff in through Microsoft or SSO only', () => {
    expect(signInRefusal({ ...base, email: 'jo@playstack.com.au', method: 'microsoft' })).toBeNull()
    expect(signInRefusal({ ...base, email: 'jo@playstack.com.au', method: 'oidc' })).toBeNull()
    expect(signInRefusal({ ...base, email: 'Jo@Playstack.com.au', method: 'credential' })?.code).toBe(
      'STAFF_USE_MICROSOFT',
    )
    expect(signInRefusal({ ...base, email: 'jo@playstack.com.au', method: 'email-otp' })?.code).toBe(
      'STAFF_USE_MICROSOFT',
    )
  })

  it('lets staff use a password or a code while neither Microsoft nor SSO is set up', () => {
    const early = { ...base, staffProviderReady: false, email: 'jo@playstack.com.au' }
    expect(signInRefusal({ ...early, method: 'credential' })).toBeNull()
    expect(signInRefusal({ ...early, method: 'email-otp' })).toBeNull()
    expect(signInRefusal({ ...early, method: 'google' })?.code).toBe('SIGNUP_METHOD_NOT_ALLOWED')
  })

  it('lets a client in by a code, a password or Microsoft, never SSO', () => {
    expect(signInRefusal({ ...base, email: 'sam@acme.com', method: 'email-otp' })).toBeNull()
    expect(signInRefusal({ ...base, email: 'sam@acme.com', method: 'credential' })).toBeNull()
    expect(signInRefusal({ ...base, email: 'sam@acme.com', method: 'microsoft' })).toBeNull()
    expect(signInRefusal({ ...base, email: 'sam@acme.com', method: 'oidc' })?.code).toBe('SIGNUP_METHOD_NOT_ALLOWED')
  })

  it('refuses Google, GitHub, Apple and magic links for everyone', () => {
    for (const method of ['google', 'github', 'apple', 'magic-link'])
      for (const email of ['jo@playstack.com.au', 'sam@acme.com', ''])
        expect(signInRefusal({ ...base, email, method })?.code).toBe('SIGNUP_METHOD_NOT_ALLOWED')
  })

  it('lets a provider button go ahead before the address is known, and an admin create-user call', () => {
    expect(signInRefusal({ ...base, email: '', method: 'microsoft' })).toBeNull()
    expect(signInRefusal({ ...base, email: '', method: 'oidc' })).toBeNull()
    expect(signInRefusal({ ...base, email: 'sam@acme.com', method: 'admin' })).toBeNull()
  })
})

describe('emailChangeRefusal', () => {
  it('keeps a client off staff addresses', () => {
    const change = { client: true, staffDomains: STAFF, from: 'sam@acme.com' }
    expect(emailChangeRefusal({ ...change, to: 'sam@playstack.com.au' })?.code).toBe('STAFF_USE_MICROSOFT')
    expect(emailChangeRefusal({ ...change, to: 'sam@acme.co' })).toBeNull()
  })

  it('keeps staff on the staff domains', () => {
    const change = { client: false, staffDomains: STAFF, from: 'jo@playstack.com.au' }
    expect(emailChangeRefusal({ ...change, to: 'jo@gmail.com' })?.code).toBe('STAFF_USE_MICROSOFT')
    expect(emailChangeRefusal({ ...change, to: 'joanne@playstack.com.au' })).toBeNull()
  })
})

describe('email lists', () => {
  it('reads pasted addresses, names and duplicates included', () => {
    expect(parseEmailList('Jane@Acme.com, sam@acme.com;\n<lee@acme.com> jane@acme.com bad@ nope')).toEqual({
      emails: ['jane@acme.com', 'sam@acme.com', 'lee@acme.com'],
      invalid: ['bad@'],
    })
  })

  it('tells staff by domain', () => {
    expect(isStaffEmail('jo@playstack.com.au', STAFF)).toBe(true)
    expect(isStaffEmail('jo@playstack.com.au.evil.com', STAFF)).toBe(false)
    expect(isStaffEmail('jo@acme.com', STAFF)).toBe(false)
  })
})
