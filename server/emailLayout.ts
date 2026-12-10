import { BRAND } from '../shared/brand.ts'

/**
 * The one HTML frame every designed email is set in: the wordmark, a heading, a few lines,
 * and optionally a sign-in code or one button. Tables and inline styles only, since mail
 * clients read little else; the type falls back to the reader's own sans. Every mail built
 * here also carries its text form, which is what `sendMail` logs without SMTP.
 */

interface Layout {
  /** the line a mail client shows beside the subject */
  preview: string
  heading: string
  lines: string[]
  /** a sign-in code, set large with its digits spaced */
  code?: string
  button?: { label: string; url: string }
  /** the small print under the rule */
  footnote?: string
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const SANS = `'FK Grotesk', 'Helvetica Neue', Helvetica, Arial, sans-serif`

function emailHtml(mail: Layout): string {
  const line = (text: string) =>
    `<p style="margin:0 0 12px;font:400 16px/24px ${SANS};color:${BRAND.ink}">${escape(text)}</p>`
  const code = mail.code
    ? `<p style="margin:20px 0 24px;padding:18px 0;background:${BRAND.ground};border-radius:8px;text-align:center;font:500 32px/40px ui-monospace,Menlo,Consolas,monospace;letter-spacing:8px;text-indent:8px;color:${BRAND.ink}">${escape(mail.code)}</p>`
    : ''
  const button = mail.button
    ? `<p style="margin:20px 0 24px"><a href="${escape(mail.button.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:${BRAND.ink};font:500 15px/20px ${SANS};color:${BRAND.surface};text-decoration:none">${escape(mail.button.label)}</a></p>`
    : ''
  const footnote = mail.footnote
    ? `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid ${BRAND.ground};font:400 13px/20px ${SANS};color:${BRAND.inkSoft}">${escape(mail.footnote)}</p>`
    : ''
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(mail.heading)}</title></head>
<body style="margin:0;padding:0;background:${BRAND.ground}">
<div style="display:none;max-height:0;overflow:hidden">${escape(mail.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.ground}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="padding:0 4px 20px;font:500 12px/16px ${SANS};letter-spacing:1.5px;text-transform:uppercase;color:${BRAND.ink}">${escape(BRAND.name)}</td></tr>
<tr><td style="padding:32px;background:${BRAND.surface};border-radius:12px">
<h1 style="margin:0 0 16px;font:500 22px/28px ${SANS};color:${BRAND.ink}">${escape(mail.heading)}</h1>
${mail.lines.map(line).join('\n')}
${code}${button}${footnote}
</td></tr>
</table>
</td></tr></table>
</body>
</html>`
}

function emailText(mail: Layout): string {
  return [
    mail.heading,
    ...mail.lines,
    ...(mail.code ? [mail.code] : []),
    ...(mail.button ? [`${mail.button.label}: ${mail.button.url}`] : []),
    ...(mail.footnote ? [mail.footnote] : []),
  ].join('\n\n')
}

/** A mail in the brand's frame: its HTML and the text beside it. */
function designedMail(to: string, subject: string, mail: Layout) {
  return { to, subject, text: emailText(mail), html: emailHtml(mail) }
}

/** The 6-digit sign-in code (server/auth.ts): the code leads the subject, so a phone's
 *  notification shows it without the mail being opened. */
export function signInCodeMail(email: string, code: string, minutes: number) {
  return designedMail(email, `${code} is your ${BRAND.name} code`, {
    preview: `Your sign-in code is ${code}`,
    heading: 'Your sign-in code',
    lines: [`Enter this code to continue as ${email}.`],
    code,
    footnote: `It works for ${minutes} minutes. If you did not ask for it, ignore this email: nobody can sign in without the code.`,
  })
}
