# Decisions: Playstack Canvas

Playstack Canvas is Playstack's public, rebranded copy of Doop (AGPL v3). Clients sign in and comment on their
designs; staff and Claude design over MCP. It will run at canvas.playstack.com.au.

This file records what Doop does today (observed on a running copy, 2026-12-10) and the decisions made on top of
it. [PLAN.md](PLAN.md) maps each change to the files it touches.

## Phase 0: what Doop does today

Observed in the cloud container: Node 26.13.1, Bun 1.4.5, `bun run dev` (embedded Postgres, app on 4300, API on
4400). Two accounts were signed up (`owner@example.com`, `client@example.com`), the owner invited the client to
their canvas with the `comment` role, and the client's session was driven with curl and Playwright.

### What a comment-only user sees

Screenshots: [desktop canvas](docs/playstack/phase-0/client-canvas-1440.png),
[phone canvas](docs/playstack/phase-0/client-canvas-390.png),
[phone comment composer](docs/playstack/phase-0/client-phone-comment-tap.png).

- Home is the full dashboard: the prompt hero, New canvas, Import, the rail (workspaces, Community, Automations,
  Integrations, Settings). The client has a canvas of their own ("client's first canvas", made at sign-up, with
  the demo agent queued on it) next to the one shared with them.
- The canvas page is the editor with editing switched off: top bar with a "Can comment" badge, the canvas id,
  Export and Share; the Layers panel (pages and every layer, read-only); the tool rail with Select, Hand and the
  Edit / Prototype / Comment switch; the Agents panel reduced to its Comments tab; a dismissable banner "You can
  only view and comment on this canvas."; the zoom pill, Settings and Help.
- They open on the Hand tool, not the Comment tool. Nothing tells them how to leave a comment.
- Other people's cursors, selections, live frame drags and agent streams all show.

### What a comment-only user receives

The server decides only on the role (`view`, `comment`, `edit` in `shared/canvasRole.ts`). A comment role is
sent everything an editor is sent; it is only refused writes.

WebSocket room (`server/index.ts`), captured while the owner worked on the canvas:

| Message                          | Sent to a commenter | Carries                                             |
| -------------------------------- | ------------------- | --------------------------------------------------- |
| `init`                           | yes                 | the whole canvas: pages, every frame's live HTML    |
|                                  |                     | for the open page, tokens, components, guidelines,  |
|                                  |                     | references, `memberIds`, tasks, feedback, comments, |
|                                  |                     | decisions, proposals                                |
| `page:frames`                    | yes                 | live HTML of any page they open                     |
| `frame:created`, `frame:updated` | yes                 | every save, with HTML, as it happens                |
| `frame:streaming`, `frame:drag`  | yes                 | an agent's stream and live drags                    |
| `editing`, `cursor`, `viewport`  | yes                 | who is on which frame, pointers, cameras            |
| `presence:join`, `status`        | yes                 | people and agents, with agent status lines          |
| `task`, `feedback`, `activity`   | yes                 | the agent board and the activity feed               |
| `comment`                        | yes                 | every comment and reply                             |

The only audience filter today is for signed-out guests (`GUEST_HIDDEN`, `forGuest`): they lose the conversation,
never the frames. A commenter may send `cursor` and `viewport` only (`roomMessageNeeds` in `server/access.ts`).

REST, all answered 200 for the commenter:

- `GET /api/canvases/:id`: the whole canvas with every frame's live HTML.
- `GET /api/frames/:id/versions` and `/versions/:versionId`: the frame's history, including the full HTML of
  every kept version.
- `GET /api/frames/:id/screenshot.png`, `GET /api/canvases/:id/export.pdf`: renders of the live frames.
- `GET /api/canvases/:id/activity`, `/agents`, `/members` (names and emails), `/people`, `/tokens`, `/components`,
  `/styleguide.md`, `/fonts`, `/library`.
- `GET /i/<frameId>.png` is not behind a session at all: anyone who knows a frame id gets a render of the live
  frame.
- `GET /api/v1/frames/:id/html` (agent keys): the live HTML.

MCP: a commenter can mint an agent key or approve an OAuth client and then call every view-level tool on the
canvas (`get_canvas`, `get_frame`, `get_frame_screenshot`, `export_frame`, `list_frame_versions`, `get_comments`,
`inspect_frame`, the read-only component tools) plus `reply_to_comment` and `resolve_comment`.

So today a commenter sees work in progress through every surface. Phase 2 closes each of these.

### How the phone layout handles comments

- A phone is `(max-width: 900px)` (`src/hooks/use-mobile.ts`). The side panels become bottom sheets.
- The tool strip sits at the bottom centre with Select, Hand and the Comment mode control. To comment, tap Comment
  mode and then tap a frame; a composer opens beside the tap.
- At 390px the composer opens to the right of the tap and runs off the screen (see the screenshot): the field
  and its send button are cut off.
- A comment island at the top right opens the Comments list as a bottom sheet.
- The canvas opens fitted to all frames, 19% in the test, so text in a frame is unreadable until the client
  pinches in. There is no list of frames or pages.

### How canvas pages work

- A canvas has pages (`CanvasPageInfo { id, name, startFrameId?, background? }` in `shared/types.ts`), stored as
  one jsonb list on the canvas row (`canvases.pages`). A canvas with no list has one implicit page,
  `<canvasId>:page1`.
- A frame belongs to a page through `frames.page_id`. Pages are a grouping of frames; they have no status, owner
  or history of their own.
- The page list is written whole (`PUT /api/canvases/:id/pages`, MCP `set_canvas_pages`), and the store keeps the
  fields the list does not carry (`startFrameId`, `background`) across such a save (`store.setPages`). A new
  per-page field follows that pattern.
- The room sends `canvas:pages` with the whole list on any change. The browser reads a page's frame HTML when it
  opens the page (`page:load`, `page:frames`).
- Page links are `/c/<canvasId>?page=<pageId>`.

### Other things the later phases build on

- Inviting an email with no account to a canvas answers 404 today; nothing is kept. Workspace invites do keep a
  pending row (`workspace_invites`) and honour it when the address is verified.
- Every email is plain text through `sendMail` (`server/mailer.ts`); without SMTP it is printed to the server
  log, and with `DOOP_TEST_HOOKS` it is readable at `GET /test/mail`.
- Sessions use Better Auth's default length; there is no `session` block in `server/auth.ts`.
- Frame history keeps the newest 50 versions per frame (`MAX_FRAME_VERSIONS` in `server/db/persist.ts`).
- A canvas keeps its newest 100 comments in memory and reads at most 100 from the table (`COMMENTS_KEPT`); the
  browser also cuts its list at 100.
- A comment whose element is gone has no pin: `FrameView` renders nothing for it. The thread stays in the list.
- Frame approval (`ready_for_dev`) needs edit access and is cleared to `needs_review` by any design change.
- Webhook events carry `actor: { name, kind }`, never an account id or an agent key id.

## Decisions

Decisions are added here phase by phase, each with the reason. The same list is repeated under "Calls I made" in
that phase's pull request.

### Phase 0

1. The Playstack docs live at the repository root (`DECISIONS.md`, `PLAN.md`, later `DEPLOY.md`), with
   screenshots under `docs/playstack/`. Doop's own `.context/` docs stay Doop's, updated only where a Playstack
   change makes them wrong.
2. A client is an account, not a role. Doop's roles answer "what may this person do on this canvas"; Playstack
   also needs "which version of the canvas is this person shown". A `client` flag on the account decides that
   everywhere (room, REST, MCP), and the existing `comment` role keeps deciding what they may write.
3. Client accounts are refused by default. One gate in front of `/api` lets a client account reach a short list
   of routes and answers 403 for the rest, so a route added upstream later is closed to clients until someone
   lists it.
4. The new data (pending invites, published snapshots, drafts) is read from Postgres when asked, like Doop's
   sync keys, with no copy in the server's memory. Page status and thread state ride on records Doop already
   holds in memory (the page list, the comment).

### Phase 1

1. A client is decided once, when the account is made, by what names the address. `ADMIN_EMAILS`, a
   `SIGNUP_EMAIL_DOMAINS` domain or a workspace invite make it staff; a canvas invite alone makes it a client.
   An account that already exists is never turned into a client by a later canvas invite, so staff who are
   added to a client canvas stay staff.
2. With `SIGNUP_INVITE_ONLY` (on in production, off in development so `bun run dev` stays open), an address
   nothing names cannot make an account by any route: password, code, Google or Microsoft. Asking for a code
   for such an address answers the same as for any other and sends nothing.
3. The invite link is the invite row's id and an HMAC of it under `BETTER_AUTH_SECRET`. Nothing secret is
   stored, the link can be shown again to whoever invited, and it never signs anyone in: the page it opens
   only says who the canvas was shared with and sends that address a code.
4. An invite is honoured where the address is proven: at creation for a code, Google or Microsoft sign-up
   (they arrive verified), at the verification link for a password sign-up, and on the invite page for a
   signed-in account of that address. One invite per canvas and address; inviting again restarts its 30 days.
5. An address that already has an account is made a member at once, as Doop did, and still gets an invite
   link, so `POST /api/canvases/:id/members` always answers with a link to pass on.
6. Codes last 10 minutes and take 3 wrong tries (Better Auth's `emailOTP`, stored hashed). The page counts the
   wrong tries itself so the third one already shows "Send a new code".
7. A canvas the account cannot open and a canvas that does not exist show the same no-access screen ("Ask
   Playstack for access"), so a guessed link learns nothing. A signed-out visitor still sees Doop's sign-in or
   not-found card.
8. The wrong-account screen is the invite page's: only there does the server know who the link was shared
   with. A canvas link opened by the wrong account gets the no-access screen, which names the signed-in
   address and offers Switch account.
9. Share and comment emails are one switch, `NOTIFICATION_EMAILS`, off in production. It also turns off the
   immediate @mention emails, which are part of the same module. Sign-in codes, verification, password reset
   and email-change mail are always sent.
10. Clients keep the editor page in this phase with the menu and Settings removed; the Agents panel still
    shows as its Comments tab. Phase 4 replaces the client's canvas screen and makes comments their own panel.
11. `shared/brand.ts` holds the product name and the few colours an email needs, since a mail client reads no
    theme tokens. The app's own colours stay in `src/styles.css` (Phase 6).

### Phase 2

1. A client's socket is not in the canvas room at all. The room's fan-out (`broadcast`) never reaches it; a
   second, small list (`toClients`) names what a client is sent: comments of client threads, the canvas name,
   the page list. Leaving something off that list can only hide it, so a message type added upstream later is
   withheld by default.
2. A published version is the whole composed document, frozen: the canvas's token and component blocks are
   kept in it under `data-published-*` names, so the browser neither strips nor re-adds them. A client is sent
   no tokens, components, guides or members.
3. The published frame keeps the live frame's id, so links, comments and drafts name one frame. Its
   `snapshotId` says which version it is.
4. Publishing first gives every element of the live frame a `data-doop-id` (an annotation write: no version,
   sign-off stands). A client's comment names the element by that id and never writes the live frame.
5. "A client" is the account flag from phase 1, not the comment role: a teammate invited to comment still
   joins the room and sees live frames.
6. `/i/<frameId>` is public by unguessable id upstream. On a canvas with anything published it now draws the
   live frame only for a signed-in account that is not a client and has a place on the canvas; everyone else
   gets the published version, or 404. Hotlinks made for agents (`export_layer`, screenshots pasted into chats)
   therefore show the published version on those canvases.
7. A client comments only on frames (not the bare canvas), cannot move pins, mentions nobody and calls no
   agent: its text is never read for @mentions. `GET /people` answers empty for a client.
8. Which comments a client sees is a mark on the comment (`client_thread`): a root a client left, a note the
   team sent with a draft, and each person's reply under one. A reply that @mentions an agent, and an agent's
   own reply, are not marked: they stay with the team, and what the agent wrote goes out through a draft.
9. A draft is the frames a fix is in plus the reply. The fix itself is the live frame, which no client sees, so
   nothing is copied until Send and publish. Its reply is posted in the name of whoever sends it.
10. A frame deleted or hidden is taken from clients at the next publish that names it (a `removed` row), not
    the moment it is deleted.
11. Staff opening a client's thread see the frame as the version commented on, read-only, with Show live in
    the thread. Closing the thread puts the live frame back.
12. Page status is phase 3, so "Ready for review publishes" is wired there; this phase adds the publish it
    calls and a REST route for it.

### Phase 3

1. Page status lives on the page (`CanvasPageInfo.status`, in the canvas's pages JSON), with who set it and
   when. No table and no migration: a page already carries its colour and flow start the same way.
2. The team (edit role) sets not started, in progress and ready for review. Anyone who may comment answers a
   page that is ready with changes requested or approved; nothing else can be answered, so a client cannot
   approve work it was never asked about. Staff may answer too, for an approval given by phone.
3. Reopening an approved page puts it back to ready for review, by any contact. Asking for changes on an
   approved page is allowed as well.
4. "N comments still open" counts the client's open threads on that page, not the team's internal ones. The
   server refuses the approval with a code and the count; the browser asks and sends it again with `confirm`.
5. Asking for changes needs a note or at least one open client thread on the page. The note is kept on the
   status only while the page is in that state.
6. Editing an approved page sets it in progress: a change to a frame's design, a new frame or a deleted one.
   Renames, moves and sign-off do not count.
7. Ready for review publishes the page first. A reopen by the client does not publish: nothing new is shown.
8. A thread's state is on its first comment: unset is received, then working, then changed. "Changed" is only
   set by sending a draft, with the published versions before and after (the before is what the client had
   just before the send, not the version commented on, which may be older).
9. "Looks good" is resolve. "Not quite" opens the reply field, and the client's reply sets the thread back to
   received, so the board shows it as waiting on us again.
10. The before and after of a change are read through the published-version route, now open to whoever may
    comment: every published version is one the client was already shown.
11. Comments past the newest hundred are read in pages over REST; every open thread is always sent at join,
    whatever its age. The in-memory cap on a canvas's comments is gone, since resolving an old thread failed.
12. A pin whose element is gone sits on its frame at the point it was left on, with "This part changed". It
    can flicker on for a moment while an agent streams into the frame.
13. Staff see a page's status as a tag in the pages panel (hover or focus says who approved or asked for
    changes, with the note) and move it from the page's menu. A client has no pages panel, so the open page's
    status sits in a bar at the foot of the canvas with Approve, Request changes and Reopen. Phase 4 gives
    clients their own screens. On a phone a thread near the left edge is cut off, as upstream; phase 4
    replaces it.
14. Ready for review is refused (409) while an agent is still writing a frame on the page, rather than
    asking the client about a page with a frame missing.
15. A copy of a canvas starts with no page statuses.
16. A review by a separate agent found seven defects (no client control, the note never shown, the approved
    line only a native title, the older-comments cursor skipping threads, status copied with a canvas,
    skipped frames ignored, stale before and after). All are fixed. Left for later: `(at, id)` paging
    cursors for comments sharing a millisecond; replying to a thread only reached by paging; thread state
    over MCP (phase 5); the comments panel's own client wording (phase 4).

### Phase 4

1. A client gets pages of its own (`ClientHome`, `ClientReview`) instead of the editor with parts hidden. The
   staff canvas page is back to upstream apart from the no-access screen, which keeps merges with Doop small.
2. Home lists pages, not canvases: each row is a page with its status. With more than one canvas the canvas
   name heads its group; with one it is left out.
3. The review page reuses the editor's stage with the tool rail off and the Comment tool held on. Panning is
   by scroll, trackpad or the zoom pill. A selected frame still shows its outline and size.
4. "All pages" is the first control in the header on every client screen.
5. Not started, or a page with nothing published, shows only "We're starting on this page. We'll email you
   when it's ready." In progress shows the last published version under "Updating after your feedback".
6. Comments are the existing comments panel, which for a non-editor has no other tab; it opens beside the
   page on desktop. Its wording for non-editors no longer mentions agents or tools.
7. On a phone a page is its frames as pictures of the published version, one under another. A tap leaves a
   comment at that point on the frame (not on an element: a picture has none); a tap on a pin opens the
   thread in a sheet. Before and after on a phone change nothing visible yet, since the list shows pictures.
8. The hint shows once per browser: it goes for good on "Got it" or when the first comment arrives.
9. Motion is three one-shot classes (`client-rise`, `client-slide`, `client-pop`) for rows, cards, the hint,
   toasts, the panel and a changed status tag. Under reduced motion each only fades.
10. A client's answer to a page is said back in a toast; the team's own moves are not.
11. A client is shown a page only once the team gave it a status or published something of it. A page with
    neither (components, scratch) is the team's own, so "Not started" is something the team says, not a
    default every internal page wears.
12. On the client's stage a press on the bare canvas pans. Clients comment on frames, not on the space
    between them; the server never accepted a client's canvas comment.
13. A signed-in page now waits for `/api/me` before it draws, so a client never flashes the editor and staff
    never flash the client's home. Staff see the blank sign-in ground for that one round trip.
14. The hint goes on the person's own first comment, not on anyone's. The status bar shows only when there is
    something to answer or a name and date to add; the header's tag says the rest.
15. Left for later: an exit motion for the comments panel, 44px touch targets for the header controls and
    pins, the editor's outline and size badge on a selected frame, and a comment list on the phone beyond
    pins and linked threads.

### Phase 5

1. The client board sits at the top of the team's Home, above the prompt, and shows nothing until a canvas
   is shared with a client. Home itself stays Doop's, so merges with upstream stay small.
2. A canvas is on the board once something of it was published or someone was invited to it.
3. "Waiting on us" means a client thread has had no change sent for it, a page has changes requested, or a
   draft waits to be sent. "Waiting on client" means a page or a sent change waits for their answer.
4. "Oldest unanswered" is when the oldest waiting thread was last written in. A plain reply from the team
   moves that time too; only a sent change takes the thread off our side.
5. "Not in Linear" is one flag per canvas, in its own small table. Flows sets it with the MCP tool
   `set_not_in_linear` or `PUT /api/canvases/:id/board-flag`. Canvas does not talk to Linear itself.
6. To check shows each frame as the client has it beside the live frame, as pictures. Edit changes the
   reply only; the frames are edited on the canvas.
7. MCP `publish` takes a draft, a page or frames, so there is one tool for sending work to a client.
8. The `invite_to_canvas` tool does not email the invite. It answers the URL, and whoever asked passes it on.
9. Every new webhook event carries `actor.userId` and `actor.agentKey`, null when there is none. The agent
   key is the hash Doop already uses to tell agents apart (account plus agent name), not the secret.
10. `page.approved` and `page.changes_requested` are sent as well as `page.status_changed`, so a receiver
    can subscribe to only the answers.
11. An approved page that goes back to In progress because someone edited it sends `page.status_changed`
    with the editor's name and no account id.
12. Setting a page to the state it already has changes nothing: no event, and nothing is published again.
    To publish a ready page again, use `publish` with the page.
13. `invite.accepted` is put down to the invited account when it takes the invite up, and to the inviter
    and its agent when an account of that address already existed and was added at once.
14. Rejecting a draft asks first. Its buttons stay off until the board has been read again, so a draft
    cannot be sent twice.
15. Left for later: the board appearing after Home has drawn (it pushes the prompt down), rows as links for
    opening in a new tab, an exit motion for a sent card, and the account id on the automatic "approved to
    in progress" event, which the store does not have where that change is made.

### Staff and Admin → Clients (merged onto p7)

1. `STAFF_EMAIL_DOMAINS` replaces `SIGNUP_EMAIL_DOMAINS`. On p7 a `SIGNUP_EMAIL_DOMAINS` domain already made
   an account staff; with `STAFF_EMAIL_DOMAINS` set, that list is its value and `SIGNUP_EMAIL_DOMAINS` is
   ignored, with a line at boot when both are set. Unset, everything is p7's.
2. With `STAFF_EMAIL_DOMAINS` set, sign-up is invite only even where `SIGNUP_INVITE_ONLY` is off, so a
   development server with the portal behaves like production.
3. Staff are instance admins and team accounts on a staff domain. A client account is never staff, whatever
   its address, since `user.client` is decided once when the account is made.
4. Admin → Clients is built on p7's canvas invites rather than its own membership writes: each person of a
   client holds an invite to each of the client's canvases. Their row shows the invite link to the first
   canvas; the invite page signs them in with a code and takes up every open invite of the address.
5. Client people get `view` or `comment`. `edit` is not offered, since p7 caps client accounts at comment.
6. Invites are not emailed unless `NOTIFICATION_EMAILS` is on (off in production), as with p7's own invites.
   Staff copy the link from the person's menu. "Invite again" restarts the 30 days and copies the link.
7. Staff sign in with Microsoft, or OIDC, once either is configured; a password or a code is refused for a
   staff address then. Until one is configured, a password or a code works, so the studio is never locked
   out. Clients sign in with a code, a password or Microsoft. Google, GitHub and Apple are refused for
   everyone and not offered.
8. `MICROSOFT_TENANT_ID` stays `common`: clients sign in from their own tenants, and staff are told apart by
   their verified address, not their tenant.
9. A client cannot change their email to a staff address, and staff cannot change theirs away from one.
10. The PLY mark is the app's logo, favicon and wordmark. p7's P with its dot stays as the agent's glyph.
