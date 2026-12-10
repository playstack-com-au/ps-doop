import { APIError, createAuthMiddleware } from 'better-auth/api'
import type { BetterAuthPlugin } from 'better-auth'
import { env } from './env.ts'
import { clientPortalOn, isInvited, staffDomains } from './clients.ts'
import {
  STAFF_USE_MICROSOFT,
  isStaffEmail,
  signInRefusal,
  signupRefusal,
  type SignupMethod,
  type SignupRefusal,
} from '../shared/clients.ts'

/**
 * The client portal's sign-in rules (shared/clients.ts), where better-auth
 * lets them act. Off unless STAFF_EMAIL_DOMAINS is set.
 *
 * `validateUserInfo` (better-auth calls it before it creates a user, links a
 * provider account, or signs a provider account in again, whatever the route)
 * is the gate: it names the method, which the user-create hook cannot see.
 * The plugin's before hooks refuse the same things earlier, on the email
 * sign-in form and before the browser leaves for a provider, so a refused
 * person hears why at once rather than after a round trip.
 */

const ADMIN_EMAILS = env.ADMIN_EMAILS.map((s) => s.toLowerCase())

interface UserInfoSource {
  action: string
  method: string
  oauth?: { providerId: string } | undefined
  sso?: { providerId: string } | undefined
}

/** better-auth's method, in the portal's words. */
function methodOf(source: UserInfoSource): SignupMethod {
  if (source.method === 'email-password') return 'credential'
  if (source.method === 'oauth' && source.oauth) return source.oauth.providerId
  if (source.method === 'sso-oidc') return 'oidc'
  return source.method
}

function asResult(refusal: SignupRefusal | null) {
  return refusal ? { error: refusal.code, errorDescription: refusal.message } : undefined
}

/** `user.validateUserInfo` for betterAuth(). `staffProviderReady`: Microsoft or SSO is configured. */
export function portalUserGate(staffProviderReady: boolean) {
  return async ({ user, source }: { user: { email?: unknown }; source: UserInfoSource }) => {
    if (!clientPortalOn()) return undefined
    const email = typeof user.email === 'string' ? user.email.toLowerCase() : ''
    const method = methodOf(source)
    if (source.action !== 'create-user')
      return asResult(signInRefusal({ email, method, staffDomains: staffDomains(), staffProviderReady }))
    return asResult(
      signupRefusal({
        email,
        method,
        staffDomains: staffDomains(),
        adminEmails: ADMIN_EMAILS,
        invited: !!email && (await isInvited(email)),
        staffProviderReady,
      }),
    )
  }
}

function bodyField(body: unknown, field: string): string {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>)[field] : undefined
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function refuse(refusal: SignupRefusal | null): void {
  if (refusal) throw new APIError('FORBIDDEN', { code: refusal.code, message: refusal.message })
}

/** Early refusals on the routes a person starts from. */
export function clientPortalGuard(staffProviderReady: boolean): BetterAuthPlugin {
  return {
    id: 'playstack-client-portal',
    hooks: {
      before: [
        {
          /* staff by password, checked before the password so a wrong one
             and a right one hear the same */
          matcher: (ctx) => clientPortalOn() && ctx.path === '/sign-in/email',
          handler: createAuthMiddleware(async (ctx) => {
            refuse(
              signInRefusal({
                email: bodyField(ctx.body, 'email'),
                method: 'credential',
                staffDomains: staffDomains(),
                staffProviderReady,
              }),
            )
          }),
        },
        {
          /* the form's own sign-up: staff by password, or an address nobody invited */
          matcher: (ctx) => clientPortalOn() && ctx.path === '/sign-up/email',
          handler: createAuthMiddleware(async (ctx) => {
            const email = bodyField(ctx.body, 'email')
            if (!email) return // the endpoint's own validation answers
            refuse(
              signupRefusal({
                email,
                method: 'credential',
                staffDomains: staffDomains(),
                adminEmails: ADMIN_EMAILS,
                invited: await isInvited(email),
                staffProviderReady,
              }),
            )
          }),
        },
        {
          /* a staff address is proven by Microsoft, not by a change of email:
             a client's account that took one would read as staff */
          matcher: (ctx) => clientPortalOn() && ctx.path === '/change-email',
          handler: createAuthMiddleware(async (ctx) => {
            const email = bodyField(ctx.body, 'newEmail')
            if (email && isStaffEmail(email, staffDomains())) refuse(STAFF_USE_MICROSOFT)
          }),
        },
        {
          /* Google, GitHub or Apple, before the browser leaves for them */
          matcher: (ctx) => clientPortalOn() && (ctx.path === '/sign-in/social' || ctx.path === '/link-social'),
          handler: createAuthMiddleware(async (ctx) => {
            const provider = bodyField(ctx.body, 'provider')
            if (!provider) return
            refuse(signInRefusal({ email: '', method: provider, staffDomains: staffDomains(), staffProviderReady }))
          }),
        },
      ],
    },
  }
}
