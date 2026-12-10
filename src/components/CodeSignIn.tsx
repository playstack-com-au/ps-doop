import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BRAND } from '../../shared/brand'
import { authClient } from '../lib/auth'
import { authErrorCode } from '../lib/authError'
import { useT } from '../lib/i18n'
import { Button } from './ui/button'
import { Callout } from './ui/callout'
import { Field } from './ui/field'
import { Input } from './ui/input'
import { AuthCardText } from './ui/screen'

/** How many wrong tries a code takes before it stops working (server/auth.ts `allowedAttempts`). */
const TRIES = 3

/** Refusals whose own words say what to do instead (server/clientPortalAuth.ts): a staff
 *  address, which signs in with Microsoft. */
const EXPLAINED = new Set(['STAFF_USE_MICROSOFT', 'SIGNUP_METHOD_NOT_ALLOWED'])

/** Sends `email` a 6-digit sign-in code. `refusal` is the server's reason when it explains
 *  what to do instead; any other failure is just not sent. */
export async function sendSignInCode(email: string): Promise<{ sent: boolean; refusal?: string }> {
  try {
    const res = await authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' })
    if (!res.error) return { sent: true }
    const said = res.error.message
    return EXPLAINED.has(authErrorCode(res.error)) && said ? { sent: false, refusal: said } : { sent: false }
  } catch {
    return { sent: false }
  }
}

type Problem = { kind: 'wrong'; left: number } | { kind: 'expired' | 'tooMany' | 'inviteOnly' | 'failed' }

/**
 * The second step of signing in with a code: the address already has one on its way, and this
 * takes the six digits. A wrong code says how many tries are left; a code that is spent
 * (expired, or three wrong tries) leaves only "Send a new code". The field submits itself on
 * the sixth digit, and takes the browser's one-time-code autofill.
 */
export function CodeSignIn({ email, onSignedIn }: { email: string; onSignedIn: () => void }) {
  const t = useT()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [resent, setResent] = useState(false)
  const wrongTries = useRef(0)
  const field = useRef<HTMLInputElement>(null)
  const spent = problem?.kind === 'expired' || problem?.kind === 'tooMany'

  useEffect(() => field.current?.focus(), [])

  async function verify(otp: string) {
    if (busy || otp.length !== 6) return
    setBusy(true)
    setResent(false)
    try {
      const res = await authClient.signIn.emailOtp({ email, otp })
      if (!res.error) return onSignedIn()
      const failure = authErrorCode(res.error)
      if (failure === 'OTP_EXPIRED') setProblem({ kind: 'expired' })
      else if (failure === 'TOO_MANY_ATTEMPTS') setProblem({ kind: 'tooMany' })
      else if (failure === 'SIGNUP_INVITE_ONLY') setProblem({ kind: 'inviteOnly' })
      else if (failure === 'INVALID_OTP') {
        wrongTries.current += 1
        const left = TRIES - wrongTries.current
        setProblem(left > 0 ? { kind: 'wrong', left } : { kind: 'tooMany' })
      } else setProblem({ kind: 'failed' })
      setCode('')
      field.current?.focus()
    } catch {
      setProblem({ kind: 'failed' })
    } finally {
      setBusy(false)
    }
  }

  async function sendAgain() {
    setBusy(true)
    const { sent } = await sendSignInCode(email)
    setBusy(false)
    wrongTries.current = 0
    setCode('')
    setProblem(sent ? null : { kind: 'failed' })
    setResent(sent)
    field.current?.focus()
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void verify(code)
  }

  return (
    <form className="flex flex-col gap-3.5" onSubmit={submit}>
      <AuthCardText className="break-words text-ink">{t('client.codeBody', { email })}</AuthCardText>
      {!spent && (
        <Field label={t('client.codeLabel')} labelVariant="form" htmlFor="sign-in-code">
          <Input
            ref={field}
            inputSize="lg"
            className="text-center font-mono text-heading tracking-widest"
            id="sign-in-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            readOnly={busy}
            aria-invalid={problem?.kind === 'wrong'}
            onChange={(event) => {
              const digits = event.target.value.replace(/\D/g, '').slice(0, 6)
              setCode(digits)
              if (digits.length === 6) void verify(digits)
            }}
          />
        </Field>
      )}
      <div aria-live="polite" className="flex flex-col gap-3.5 empty:hidden">
        {problem && (
          <Callout tone="error">
            {problem.kind === 'wrong'
              ? t('client.codeWrong', { count: problem.left })
              : problem.kind === 'expired'
                ? t('client.codeExpired')
                : problem.kind === 'tooMany'
                  ? t('client.codeTooMany')
                  : problem.kind === 'inviteOnly'
                    ? t('client.inviteOnly', { company: BRAND.company })
                    : t('client.codeFailed')}
          </Callout>
        )}
        {resent && !problem && <Callout>{t('client.codeSent')}</Callout>}
      </div>
      {spent ? (
        <Button variant="primary" size="lg" block onClick={() => void sendAgain()} disabled={busy}>
          {t('client.sendNewCode')}
        </Button>
      ) : (
        <Button
          variant="link"
          size="sm"
          className="self-center p-1.5 text-body font-normal text-ink-soft hover:text-ink"
          onClick={() => void sendAgain()}
          disabled={busy}
        >
          {t('client.resendCode')}
        </Button>
      )}
    </form>
  )
}
