/** What a client sees: the invite page, the sign-in code, the screens for a link that is
 *  not theirs, and their list of canvases. */
export const client = {
  inviteTitle: 'You’re invited.',
  inviteBody: '{inviter} shared “{canvas}” with {email}.',
  continueAs: 'Continue as {email}',
  codeHint: 'We’ll email you a 6-digit code. No password needed.',
  inviteGoneTitle: 'This invite is no longer here.',
  inviteGoneBody: 'It may have been withdrawn, or the link may be incomplete.',
  inviteExpiredTitle: 'This invite has expired.',
  inviteExpiredBody: 'Invites last 30 days. Ask {company} to send you a new one.',
  opening: 'Opening “{canvas}”…',

  codeTitle: 'Check your email.',
  codeBody: 'We sent a 6-digit code to {email}.',
  codeLabel: 'Sign-in code',
  codeWrong: { one: 'That code isn’t right. {count} try left.', other: 'That code isn’t right. {count} tries left.' },
  codeExpired: 'That code has expired.',
  codeTooMany: 'That’s three wrong tries, so that code no longer works.',
  sendNewCode: 'Send a new code',
  resendCode: 'Resend code',
  codeSent: 'Sent. It can take a minute to arrive.',
  codeFailed: 'We couldn’t send a code. Try again in a moment.',
  inviteOnly: 'You need an invite to sign in. Ask {company} for access.',

  emailCodeInstead: 'Email me a sign-in code',
  emailCodeBody: 'Enter your email and we’ll send you a 6-digit code.',
  usePassword: 'Use a password instead',

  wrongAccountTitle: 'Wrong account.',
  wrongAccountBody: 'This was shared with {shared}. You’re signed in as {current}.',
  switchAccount: 'Switch account',
  noAccessTitle: 'You don’t have access to this.',
  noAccessBody: 'Ask {company} for access. You’re signed in as {email}.',
  backHome: 'Back to your designs',

  homeTitle: 'Your designs',
  homeEmpty: 'Nothing has been shared with you yet. {company} will email you when there is something to look at.',
  signOut: 'Sign out',
  signedInAs: 'Signed in as {email}',
} as const
