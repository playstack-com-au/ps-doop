import type { NextFunction, Request, Response } from 'express'
import { routePattern } from '../shared/routePattern.ts'
import { CLIENT_REFUSAL } from './clients.ts'

/**
 * What a client account (server/clients.ts) may ask of the API: these routes and no others.
 * Refused by default, so a route added tomorrow is closed to clients until it is listed
 * here, and each listed route still decides by the canvas role as it does for anyone.
 * Mounted right after the session gate; `tests/clientAccounts.server.test.ts` walks every
 * route the server has and holds the list to what is written here.
 */
export const CLIENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /api/me',
  'GET /api/me/events',
  /* the canvases they were invited to, and one of them */
  'GET /api/canvases',
  'GET /api/canvases/:id',
  'GET /api/canvases/:id/fonts',
  /* commenting on what was published to them: a comment on a frame, a reply, closing a
     thread. Not a note on the bare canvas or moving a pin, which name places on the live
     canvas. The people list answers empty for a client */
  'GET /api/canvases/:id/people',
  'GET /api/canvases/:id/comments',
  'POST /api/frames/:id/comments',
  'POST /api/comments/:id/replies',
  'POST /api/comments/:id/resolve',
  /* answering a page (changes requested, approved, reopened), and the versions a thread's
     before and after are: every published version is one they were shown */
  'PUT /api/canvases/:id/pages/:id/status',
  'GET /api/canvases/:id/published/:id',
  /* taking up an invite while signed in */
  'POST /api/invites/:id/accept',
])

export function clientGate(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.client) return next()
  const route = `${req.method} ${routePattern(req.originalUrl.split('?')[0] ?? '')}`
  if (CLIENT_ROUTES.has(route)) return next()
  res.status(403).json({ error: CLIENT_REFUSAL, code: 'CLIENT_ACCOUNT' })
}
