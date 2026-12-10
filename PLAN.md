# Plan: Playstack Canvas

Each phase is one pull request, merged in order once CI passes and its review is fixed. What Doop does today,
and why each call below was made, is in [DECISIONS.md](DECISIONS.md).

Rules for every phase:

- `bun run lint`, `typecheck`, `test`, `knip`, `format:check` and `build` pass before the pull request opens.
- Every server change has tests in `tests/`, in the repo's patterns (`*.server.test.ts` on a started server,
  unit tests on the actions with `persist` mocked).
- Changes useful to Doop in general go in their own commits, marked "upstreamable" in the pull request.
- Each client screen has screenshots at 390 and 1440 in `docs/playstack/phase-N/`, linked in the pull request.
- An agent that has not seen the work reviews each pull request; what it finds is fixed before merge.

## The pieces every phase shares

| Piece               | Where                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| Client flag         | `user.client` (`server/db/auth-schema.ts`, Better Auth `additionalFields`), read through        |
|                     | `server/clients.ts` (`isClient(userId)`, cached a minute like `isBanned`)                       |
| Client route gate   | `server/clientGate.ts`, mounted after the session gate in `server/index.ts`                     |
| Audience            | `Conn.audience: 'live' or 'published'` in `server/index.ts`; `forClient(msg)` beside `forGuest` |
| Published snapshots | `server/published.ts` over the `published_frames` table                                         |
| Migrations          | `npx drizzle-kit generate` after editing the schema, renamed to a descriptive tag (0074 onward) |

## Phase 0: run it

| Change                         | Files                                     |
| ------------------------------ | ----------------------------------------- |
| What Doop does today, observed | `DECISIONS.md`, `docs/playstack/phase-0/` |
| This plan                      | `PLAN.md`                                 |

## Phase 1: accounts and sign-in

| Change                                       | Files                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| Canvas invites to an email with no account   | `canvas_invites` table (`server/db/schema.ts`, migration 0074),                |
| (upstreamable)                               | `server/canvasInvites.ts`; `POST /api/canvases/:id/members`, `GET` and         |
|                                              | `DELETE /api/canvases/:id/invites` in `server/index.ts`;                       |
|                                              | `src/components/ShareModal.tsx` (pending rows with a copy-link action)         |
| Honoured when the account is created with a  | `databaseHooks.user.create.after` and `afterEmailVerification` in              |
| verified email, not at verification          | `server/auth.ts`, and `POST /api/invites/:token/accept`, all calling           |
|                                              | `acceptCanvasInvites`                                                          |
| A canvas invite marks the person a client    | `user.client` (`server/db/auth-schema.ts`), decided by `newAccountKind` in     |
|                                              | `user.create.before`; `server/clients.ts` reads it for bearer paths            |
| Only invited addresses can sign up           | `newAccountKind` in `server/auth.ts`: `ADMIN_EMAILS`, a                        |
|                                              | `SIGNUP_EMAIL_DOMAINS` domain, a workspace invite or an open canvas invite;    |
|                                              | env `SIGNUP_INVITE_ONLY` (`server/env.ts`, `.env.example`)                     |
| No first canvas, demo agent or workspace for | `user.create.after` and `afterEmailVerification` in `server/auth.ts`;          |
| clients                                      | `addMember` in `server/workspaces.ts` refuses a client                         |
| No New canvas, Settings or Agents panel      | `/api/me` gains `client`; `src/lib/me.ts`, `src/App.tsx` (a client's only      |
|                                              | pages are `src/pages/ClientHome.tsx` and a canvas), `src/pages/CanvasPage.tsx` |
|                                              | and `SideRail.tsx`; the server refuses the routes behind them in               |
|                                              | `server/clientGate.ts`                                                         |
| Invite page with a 30 day token              | `inviteLink`, `inviteByToken` in `server/canvasInvites.ts` (an HMAC of the     |
|                                              | row id, nothing secret stored); `GET /api/invites/:token`,                     |
|                                              | `src/pages/InvitePage.tsx`, route `/invite/:token` in `src/App.tsx`            |
| "Continue as <email>" sends a 6-digit code   | Better Auth `emailOTP` plugin in `server/auth.ts`, `emailOTPClient` in         |
|                                              | `src/lib/auth.ts`, `src/components/CodeSignIn.tsx`: resend, and "Send a new    |
|                                              | code" after expiry or 3 tries; the same code path on `AuthPage.tsx`            |
| Google and Microsoft stay                    | provider buttons on `InvitePage`, as `AuthPage` draws them                     |
| Sessions last 90 days                        | `session.expiresIn` in `server/auth.ts`                                        |
| Wrong-account and no-access screens          | `src/components/AccessScreens.tsx`; `POST /api/invites/:token/accept` names    |
|                                              | who it was shared with; `src/lib/ws.ts` close codes 4403 and 4404              |
| Doop's share and comment digest emails off   | `server/canvasShares.ts`, `server/commentNotifications.ts` behind env          |
|                                              | `NOTIFICATION_EMAILS` (off in production)                                      |
| Code emails in Playstack's design, over SMTP | `server/mailer.ts` takes `html`; `server/emailLayout.ts`, `shared/brand.ts`    |
| MCP sign-in refused for client accounts      | the `/api/auth/*` mount in `server/index.ts` (authorize, consent, token),      |
|                                              | `handleMcpRequest` in `server/mcp.ts`; agent keys, editor and CLI sign-ins     |
|                                              | are behind the client gate                                                     |

The MCP invite tool is built in Phase 5 with the other tools, on `inviteToCanvas` from this phase.

Tests: `clientAccounts.server.test.ts`, `clientGate.test.ts`, and the 0074 entries in
`oauthProviderMigration.server.test.ts`.

## Phase 2: published versions

| Change                                       | Files                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| Snapshots in their own table                 | `published_frames` (`server/db/schema.ts`): one row per publish of a       |
|                                              | frame, holding its whole composed document, size, place, page and name;    |
|                                              | `server/published.ts` (`publishFrames`, `publishedCanvas`, `snapshotsOf`)  |
| Clients receive only published snapshots,    | `Conn.audience` and `forClient` in `server/index.ts` (`init`,              |
| over the room                                | `page:frames`, every broadcast); a publish sends client connections        |
|                                              | `frame:created`, `frame:updated` or `frame:deleted` built from snapshots   |
| ... over every REST read                     | `server/clientGate.ts` allow-list; client answers for `GET /api/canvases`, |
|                                              | `/api/canvases/:id`, `/api/frames/:id/versions`, `screenshot.png`,         |
|                                              | `export.pdf`, `/activity`, `/agents`; `/i/<id>` renders the published      |
|                                              | snapshot unless the session is staff with access                           |
| ... and over MCP                             | refused in phase 1; tested again here                                      |
| Moving a page to Ready for review publishes  | `actions.setPageStatus` calls `publishFrames` for the page's frames        |
| Drafts: a fix and a reply saved together     | `drafts` table, `server/drafts.ts`; a frame has at most one open draft     |
|                                              | (unique index on open drafts per frame)                                    |
| Send and publish                             | `POST /api/drafts/:id/publish`: publishes that draft's frames only and     |
|                                              | posts its reply through `actions.replyToComment`                           |
| Each comment stores the snapshot it was left | `comments.published_id` (`shared/types.ts`, `server/actions.ts`            |
| on                                           | `postComment`, `server/db/persist.ts`)                                     |
| Pins show on that version; staff Show live   | `src/components/FrameView.tsx`, `src/components/CommentPopovers.tsx`,      |
| toggle                                       | `src/lib/store.ts` (`showLive`), `src/components/TopBar.tsx`               |

Tests: `publishedFrames.server.test.ts`, `drafts.server.test.ts`, and `clientNeverSeesUnpublished.server.test.ts`,
which signs a client in, edits frames without publishing, then walks the room, every `GET` route the app
registers, `/i/`, the agent API and MCP, and fails if a marker from the unpublished HTML appears anywhere.

## Phase 3: page status and client actions

| Change                                          | Files                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| Page status as its own field                    | `CanvasPageInfo.status` and `statusBy`, `statusAt` (`shared/types.ts`,   |
|                                                 | `shared/pageStatus.ts`), kept across page-list saves in `store.setPages` |
| Staff set the first three, commenters the last  | `PUT /api/canvases/:id/pages/:pageId/status` in `server/index.ts`,       |
| two                                             | `actions.setPageStatus`                                                  |
| Request changes needs a note or a comment       | same route (422 otherwise); the note is posted as a page comment         |
| Approve with open comments asks first           | `src/components/PageStatusBar.tsx`                                       |
| "Approved by <name>, <date>"; anyone reopens;   | `PageStatusBar`; `store.updateFrame` sets an Approved page to In         |
| an edit sets In progress                        | progress on a design change                                              |
| Thread states                                   | `ElementComment.state` (`received`, `working`, `changed`),               |
|                                                 | `comments.state`, `actions.setThreadState`,                              |
|                                                 | `PUT /api/comments/:id/state`                                            |
| Before and after toggle                         | `src/components/CommentPopovers.tsx` reading two snapshots               |
| Looks good, Not quite                           | `CommentThread`: resolve, or open the reply field and set Received       |
| Pin fallback "This part changed" (upstreamable) | `src/components/FrameView.tsx`, `shared/comments.ts`                     |
| Every thread kept, with paging (upstreamable)   | `COMMENTS_KEPT` and `prepend` cap lifted for comments; `GET              |
|                                                 | /api/canvases/:id/comments?before=`; `src/lib/store.ts`, `CommentsPanel` |

Tests: `pageStatus.server.test.ts`, `threadState.server.test.ts`, `commentPaging.server.test.ts`,
`pinFallback.browser.test.ts`.

## Phase 4: client screens

| Change                                     | Files                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| Home is the pages list with statuses       | `src/pages/ClientHome.tsx`, `GET /api/client/pages`                       |
| Pages open fitted, in comment mode, with a | `src/pages/CanvasPage.tsx` client mode, `src/lib/ws.ts` (`setTool`),      |
| one-time hint; All pages one tap away      | `src/components/ClientHint.tsx`, `src/components/ClientBar.tsx`           |
| Not started and In progress messages       | `src/components/ClientPageState.tsx`                                      |
| No cursors, live drawing or agent panels   | `forClient` (server) and client mode in `CanvasPage`, `Stage`, `SideRail` |
| Comments as their own panel                | `src/components/ClientComments.tsx` over `CommentsPanel`                  |
| Phone: frames as a list, tap to comment    | `src/components/ClientFrameList.tsx`                                      |
| Motion, fade only under reduced motion     | keyframes and `--duration-*` tokens in `src/styles.css`                   |

Tests: `clientHome.browser.test.ts`, `clientPage.browser.test.ts`. Screenshots at 390 and 1440 of every screen.

## Phase 5: staff and automation

| Change                        | Files                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------- |
| Client board as staff Home    | `GET /api/board`, `src/pages/ClientBoard.tsx`, `src/pages/Home.tsx`          |
| "Not in Linear" flag          | `canvases.flags` jsonb, `PUT /api/canvases/:id/flags`, MCP `set_canvas_flag` |
| To check queue                | `GET /api/drafts`, `src/components/DraftQueue.tsx` (before and after, reply, |
|                               | Send and publish, Edit, Reject)                                              |
| MCP tools                     | `server/mcpClientWork.ts`: `invite_to_canvas`, `set_page_status`,            |
|                               | `set_thread_state`, `save_draft`, `publish_draft`; `tests/agentToolParity`   |
| Webhook events (upstreamable) | `server/events.ts`, `shared/webhooks.ts`, `server/webhooks.ts`,              |
|                               | `docs/webhooks.md`: `page.status_changed`, `page.approved`,                  |
|                               | `page.changes_requested`, `drafts.published`, `invite.accepted`              |
| Every event names its cause   | `actor: { name, kind, userId?, agentKeyId? }` on every payload               |

Tests: `clientBoard.server.test.ts`, `mcpClientWork.server.test.ts`, `webhookPageEvents.test.ts`.

## Phase 6: brand

| Change                       | Files                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------- |
| One product name             | `shared/brand.ts`; `index.html`, `src/lib/canvasDocumentTitle.ts`, the i18n  |
|                              | catalogs, server emails, MCP instructions                                    |
| Placeholder wordmark         | `src/components/Logo.tsx`, `src/components/ui/wordmark.tsx`, `public/brand/` |
| Colours through theme tokens | `:root` and `.dark` in `src/styles.css`                                      |
| Binnenland and FK Grotesk    | `@font-face` in `src/styles.css`, files in `public/brand/fonts/`             |

## Phase 7: deploy ready

| Change                             | Files                              |
| ---------------------------------- | ---------------------------------- |
| Dockerfile builds and runs         | `Dockerfile`, `docker-compose.yml` |
| Every env var for Coolify          | `DEPLOY.md`, `.env.example`        |
| The whole loop as a Playwright run | `tests/clientLoop.browser.test.ts` |

## Done when

In this container a pretend client goes through the whole loop with Playwright: the MCP invite returns a URL,
the invite page sends a code (read from the mail log), the client signs in, sees the pages list, comments on a
Ready for review page, a draft fix and reply go out with Send and publish, and the client sees the change, the
reply and "Changed, take a look", then taps Looks good.
