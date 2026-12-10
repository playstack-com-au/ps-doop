import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import type { BetterAuthPlugin } from 'better-auth'
import { clientPortalOn, staffDomains } from './clients.ts'
import { emailChangeRefusal, signInRefusal, type SignInMethod, type SignInRefusal } from '../shared/clients.ts'

/**
 * The client portal's sign-in rules (shared/clients.ts), where better-auth lets them act. Off
 * unless STAFF_EMAIL_DOMAINS is set. Who may make an account at all is `newAccountKind`'s
 * (server/auth.ts: invite only, a staff domain counting as named); these rules are about how.
 *
 * `validateUserInfo` (better-auth calls it before it creates a user whatever the route, and
 * before it links a provider account or signs one in again) is the gate: it names the method,
 * which the user-create hook cannot see. The plugin's before hooks cover the sign-ins that
 * never reach it (a password, a code, for an account that exists) and refuse the rest early,
 * before the browser leaves for a provider, so a refused person hears why at once.
 */

interface UserInfoSource {
  action: string
  method: string
  oauth?: { providerId: string } | undefined
}

/** better-auth's method, in the portal's words. */
function methodOf(source: UserInfoSource): SignInMethod {
  if (source.method === 'email-password') return 'credential'
  if (source.method === 'oauth' && source.oauth) return source.oauth.providerId
  if (source.method === 'sso-oidc') return 'oidc'
  return source.method
}

/** `user.validateUserInfo` for betterAuth(). `staffProviderReady`: Microsoft or SSO is configured. */
export function portalUserGate(staffProviderReady: boolean) {
  return ({ user, source }: { user: { email?: unknown }; source: UserInfoSource }) => {
    if (!clientPortalOn()) return undefined
    const email = typeof user.email === 'string' ? user.email.toLowerCase() : ''
    const refusal = signInRefusal({ email, method: methodOf(source), staffDomains: staffDomains(), staffProviderReady })
    return refusal ? { error: refusal.code, errorDescription: refusal.message } : undefined
  }
}

function bodyField(body: unknown, field: string): string {
  const value = body && typeof body === 'object' ? (body as Record<string, unknown>)[field] : undefined
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function refuse(refusal: SignInRefusal | null): void {
  if (refusal) throw new APIError('FORBIDDEN', { code: refusal.code, message: refusal.message })
}

/** Early refusals on the routes a person starts from. */
export function clientPortalGuard(staffProviderReady: boolean): BetterAuthPlugin {
  const byMethod = (method: SignInMethod) =>
    createAuthMiddleware(async (ctx) => {
      const email = bodyField(ctx.body, 'email')
      if (!email) return // the endpoint's own validation answers
      refuse(signInRefusal({ email, method, staffDomains: staffDomains(), staffProviderReady }))
    })
  return {
    id: 'playstack-client-portal',
    hooks: {
      before: [
        {
          /* staff by password, checked before the password so a wrong one and a right one
             hear the same; the form's sign-up likewise */
          matcher: (ctx) => clientPortalOn() && (ctx.path === '/sign-in/email' || ctx.path === '/sign-up/email'),
          handler: byMethod('credential'),
        },
        {
          /* staff by a code: refused before one is sent, and when one is used */
          matcher: (ctx) =>
            clientPortalOn() &&
            (ctx.path === '/sign-in/email-otp' ||
              (ctx.path === '/email-otp/send-verification-otp' && bodyField(ctx.body, 'type') === 'sign-in')),
          handler: byMethod('email-otp'),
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
        {
          /* a client may not take a staff address, nor staff leave the staff domains */
          matcher: (ctx) => clientPortalOn() && ctx.path === '/change-email',
          handler: createAuthMiddleware(async (ctx) => {
            const to = bodyField(ctx.body, 'newEmail')
            const session = await getSessionFromCtx(ctx)
            if (!to || !session) return // the endpoint's own checks answer
            const client = (session.user as { client?: boolean }).client === true
            refuse(emailChangeRefusal({ from: session.user.email, to, client, staffDomains: staffDomains() }))
          }),
        },
      ],
    },
  }
}
