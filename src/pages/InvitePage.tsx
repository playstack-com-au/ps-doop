import { useEffect, useState } from 'react'
import { BRAND } from '../../shared/brand'
import { SIGN_IN_PATH } from '../../shared/signInPath'
import { NoAccess, WrongAccount } from '../components/AccessScreens'
import { CodeSignIn, sendSignInCode } from '../components/CodeSignIn'
import { Button } from '../components/ui/button'
import { Callout } from '../components/ui/callout'
import { AuthCard, AuthCardText, AuthScreen } from '../components/ui/screen'
import { authClient } from '../lib/auth'
import { useT } from '../lib/i18n'
import { GoogleMark, MicrosoftMark, useOidcConfig } from './AuthPage'

/** GET /api/invites/:token */
interface InviteInfo {
  email: string
  canvasId: string
  canvasName: string
  invitedBy: string
  expired: boolean
}

type Loaded = { state: 'loading' } | { state: 'gone' } | { state: 'ready'; invite: InviteInfo }
type Taken = { state: 'pending' } | { state: 'wrongAccount'; sharedWith: string } | { state: 'refused' }

/**
 * Where an invite link lands (`/invite/<token>`), signed in or not. The link signs nobody in:
 * it names a canvas and an address, and the page sends that address a 6-digit code (or takes
 * Google or Microsoft). Signed in as the invited address, it takes the invite up and opens
 * the canvas; signed in as anyone else, it says whose the invite is.
 */
export function InvitePage({ token, signedInAs }: { token: string; signedInAs?: string }) {
  const t = useT()
  const providers = useOidcConfig()
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [taken, setTaken] = useState<Taken>({ state: 'pending' })
  const [codeSent, setCodeSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    void fetch(`/api/invites/${encodeURIComponent(token)}`)
      .then(async (res) => (res.ok ? ((await res.json()) as InviteInfo) : null))
      .catch(() => null)
      .then((invite) => live && setLoaded(invite ? { state: 'ready', invite } : { state: 'gone' }))
    return () => {
      live = false
    }
  }, [token])

  /* signed in: the invite is taken up, or the account is told it is someone else's */
  useEffect(() => {
    if (!signedInAs) return
    let live = true
    fetch(`/api/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { canvasId?: string; code?: string; sharedWith?: string }
        if (!live) return
        if (res.ok && body.canvasId) location.replace(`/c/${body.canvasId}`)
        else if (body.code === 'WRONG_ACCOUNT' && body.sharedWith)
          setTaken({ state: 'wrongAccount', sharedWith: body.sharedWith })
        else setTaken({ state: 'refused' })
      })
      .catch(() => live && setTaken({ state: 'refused' }))
    return () => {
      live = false
    }
  }, [token, signedInAs])

  if (signedInAs && taken.state === 'wrongAccount')
    return <WrongAccount sharedWith={taken.sharedWith} signedInAs={signedInAs} />

  if (loaded.state === 'loading') return <AuthScreen />

  if (loaded.state === 'gone' || loaded.invite.expired) {
    const expired = loaded.state === 'ready'
    if (signedInAs && !expired) return <NoAccess signedInAs={signedInAs} />
    return (
      <AuthScreen>
        <AuthCard title={t(expired ? 'client.inviteExpiredTitle' : 'client.inviteGoneTitle')}>
          <AuthCardText className="text-ink">
            {expired ? t('client.inviteExpiredBody', { company: BRAND.company }) : t('client.inviteGoneBody')}
          </AuthCardText>
        </AuthCard>
      </AuthScreen>
    )
  }

  const { invite } = loaded
  if (signedInAs) {
    if (taken.state === 'refused') return <NoAccess signedInAs={signedInAs} />
    return (
      <AuthScreen>
        <AuthCard title={t('client.opening', { canvas: invite.canvasName })} />
      </AuthScreen>
    )
  }

  async function sendCode() {
    setBusy(true)
    setFailed(false)
    const { sent } = await sendSignInCode(invite.email)
    setBusy(false)
    setFailed(!sent)
    setCodeSent(sent)
  }

  function providerSignIn(provider: 'google' | 'microsoft') {
    const here = location.pathname
    void authClient.signIn.social({
      provider,
      callbackURL: here,
      newUserCallbackURL: here,
      errorCallbackURL: SIGN_IN_PATH,
    })
  }

  if (codeSent)
    return (
      <AuthScreen>
        <AuthCard title={t('client.codeTitle')}>
          {/* the session changes under App, which renders this page again signed in */}
          <CodeSignIn email={invite.email} onSignedIn={() => {}} />
        </AuthCard>
      </AuthScreen>
    )

  return (
    <AuthScreen>
      <AuthCard title={t('client.inviteTitle')}>
        <AuthCardText className="break-words text-ink">
          {t('client.inviteBody', { inviter: invite.invitedBy, canvas: invite.canvasName, email: invite.email })}
        </AuthCardText>
        <Button
          variant="primary"
          size="lg"
          block
          className="mt-2 h-auto min-h-11 whitespace-normal py-2.5"
          onClick={() => void sendCode()}
          disabled={busy}
        >
          <span className="min-w-0 break-words">{t('client.continueAs', { email: invite.email })}</span>
        </Button>
        <AuthCardText className="text-center text-label">{t('client.codeHint')}</AuthCardText>
        {failed && <Callout tone="error">{t('client.codeFailed')}</Callout>}
        {(providers.google || providers.microsoft) && (
          <>
            <div className="flex items-center gap-3 text-caption text-ink-soft">
              <span className="h-px flex-1 bg-line" />
              {t('auth.or')}
              <span className="h-px flex-1 bg-line" />
            </div>
            {providers.google && (
              <Button size="lg" block className="border-line" onClick={() => providerSignIn('google')}>
                <GoogleMark />
                {t('auth.signInWith', { provider: 'Google' })}
              </Button>
            )}
            {providers.microsoft && (
              <Button size="lg" block className="border-line" onClick={() => providerSignIn('microsoft')}>
                <MicrosoftMark />
                {t('auth.signInWith', { provider: 'Microsoft' })}
              </Button>
            )}
          </>
        )}
      </AuthCard>
    </AuthScreen>
  )
}
