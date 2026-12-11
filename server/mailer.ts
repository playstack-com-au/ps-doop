import { env } from './env.ts'
import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'

/**
 * Outbound email over SMTP (works with any provider — Resend, Postmark, SES,
 * a local relay). Entirely optional: with SMTP_HOST unset, emails are printed
 * to the server log instead, so verification and password-reset links remain
 * usable in development and small self-hosts without an email provider.
 */

export const mailerConfigured = !!env.SMTP_HOST

let transport: Transporter | null = null
if (mailerConfigured) {
  transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    /* 465 = implicit TLS; anything else negotiates STARTTLS */
    secure: env.SMTP_SECURE || env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  })
}

interface Mail {
  to: string
  subject: string
  text: string
  replyTo?: string
}

/* for tests only (DOOP_TEST_HOOKS): every mail, sent or logged, for GET /test/mail (never in production) */
const testOutbox: Mail[] = []

export function mailSentTo(address: string): Mail[] {
  return testOutbox.filter((mail) => mail.to === address)
}

export async function sendMail(opts: Mail) {
  if (env.DOOP_TEST_HOOKS) testOutbox.push(opts)
  if (!transport) {
    console.log(
      `[mail] SMTP not configured — logging instead\n  to: ${opts.to}\n  subject: ${opts.subject}\n  ${opts.text.replace(/\n/g, '\n  ')}`,
    )
    return
  }
  try {
    await transport.sendMail({
      from: env.EMAIL_FROM,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      replyTo: opts.replyTo,
    })
  } catch (err) {
    /* some callers (sign-up verification) leave the failure to a library that
       says nothing, so every failed send is said here, under one tag */
    console.error(`[mail] sending "${opts.subject}" failed: ${errorText(err)}`)
    throw err
  }
}

/** How long the boot check waits for the SMTP server before saying it never answered. */
const MAIL_CHECK_MS = 20_000

/** Says at boot where mail goes, then checks, in the background, that the SMTP
 *  server answers and takes the login: a blocked port or a refused password
 *  otherwise shows only as a sign-up whose email never comes. */
export function reportMailer(): void {
  if (!transport) {
    console.warn(
      '⟡ email             off — SMTP_HOST unset, nothing is sent; sign-in links are printed to this log as [mail] lines',
    )
    return
  }
  const where = `${env.SMTP_HOST}:${env.SMTP_PORT}`
  const tls = env.SMTP_SECURE || env.SMTP_PORT === 465 ? 'TLS' : 'STARTTLS'
  console.log(
    `⟡ email             ${where} (${tls}), ${env.SMTP_USER ? 'with a login' : 'no login'}, from ${env.EMAIL_FROM}`,
  )
  if (/@localhost>?$/.test(env.EMAIL_FROM))
    console.warn(
      '⚠ EMAIL_FROM is unset, so mail goes out from a localhost address, which most providers refuse: set it to an address on a domain your provider has verified',
    )
  const checked = transport.verify().then(
    () => null,
    (err: unknown) => errorText(err),
  )
  const timedOut = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), MAIL_CHECK_MS).unref())
  void Promise.race([checked, timedOut]).then((outcome) => {
    if (outcome === null) console.log(`[mail] SMTP check passed: ${where} accepted the connection and login`)
    else if (outcome === 'timeout')
      console.error(
        `[mail] SMTP check: no answer from ${where} in ${MAIL_CHECK_MS / 1000} s. The port is probably blocked on the way out of this server (Hetzner Cloud blocks outbound 25 and 465 on new servers); try port 587, or your provider's alternate port (Resend: 2587)`,
      )
    else console.error(`[mail] SMTP check failed for ${where}: ${outcome}`)
  })
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
