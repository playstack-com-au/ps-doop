import { BRAND } from '../../shared/brand'
import { authClient } from '../lib/auth'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/navigate'
import { Button } from './ui/button'
import { AuthCard, AuthCardText, AuthScreen } from './ui/screen'

/** Signs out and loads `to` again, where the sign-in form (or an invite page) now shows. */
async function switchAccount(to: string) {
  await authClient.signOut().catch(() => {})
  location.assign(to)
}

/** A link that was shared with another address than the one signed in. */
export function WrongAccount({ sharedWith, signedInAs }: { sharedWith: string; signedInAs: string }) {
  const t = useT()
  return (
    <AuthScreen>
      <AuthCard title={t('client.wrongAccountTitle')}>
        <AuthCardText className="break-words text-ink">
          {t('client.wrongAccountBody', { shared: sharedWith, current: signedInAs })}
        </AuthCardText>
        <Button
          variant="primary"
          size="lg"
          block
          onClick={() => void switchAccount(location.pathname + location.search)}
        >
          {t('client.switchAccount')}
        </Button>
      </AuthCard>
    </AuthScreen>
  )
}

/** A canvas the signed-in account cannot open: not shared with it, withdrawn, or gone. Which
 *  of those it is stays unsaid, so a guessed link learns nothing. */
export function NoAccess({ signedInAs }: { signedInAs: string }) {
  const t = useT()
  return (
    <AuthScreen>
      <AuthCard title={t('client.noAccessTitle')}>
        <AuthCardText className="break-words text-ink">
          {t('client.noAccessBody', { company: BRAND.company, email: signedInAs })}
        </AuthCardText>
        <Button variant="primary" size="lg" block onClick={() => navigate('/')}>
          {t('client.backHome')}
        </Button>
        <Button
          variant="link"
          size="sm"
          className="self-center p-1.5 text-body font-normal text-ink-soft hover:text-ink"
          onClick={() => void switchAccount(location.pathname + location.search)}
        >
          {t('client.switchAccount')}
        </Button>
      </AuthCard>
    </AuthScreen>
  )
}
