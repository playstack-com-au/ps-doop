import { useCallback, useEffect, useRef, useState } from 'react'
import type { BoardDraft, BoardRow } from '../../shared/clientBoard'
import { api, errorMessage } from '../lib/api'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/navigate'
import { timeAgo } from '../lib/time'
import { PageStateTag } from './PageStatus'
import { ConfirmDialog } from './ui/alert-dialog'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { MetaLine } from './ui/tile'
import { Pressable } from './ui/pressable'
import { Textarea } from './ui/textarea'

/**
 * The team's client board, at the top of Home: the fixes waiting to be checked and sent
 * ("To check"), then one row per client canvas with where its pages stand, its open comments
 * and whose move it is, the oldest unanswered first. Nothing shows until a canvas is shared
 * with a client.
 */
export function ClientBoard() {
  const t = useT()
  const [rows, setRows] = useState<BoardRow[]>([])
  const ticket = useRef(0)
  /* only the newest read lands: a refetch begun before an action never puts a sent draft back */
  const load = useCallback(() => {
    const mine = ++ticket.current
    return api
      .clientBoard()
      .then((read) => {
        if (mine === ticket.current) setRows(read)
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    void load()
    const again = () => void load()
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [load])

  const queue = rows.flatMap((row) => row.drafts.map((draft) => ({ draft, canvas: row.name })))
  if (!rows.length) return null

  return (
    <div className="flex flex-col gap-8 px-4 pt-6 pb-8 md:px-8 md:pt-8" data-client-board>
      {queue.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="board-to-check">
          <h2 id="board-to-check" className="flex items-baseline gap-2 text-heading font-semibold text-ink">
            {t('home.boardToCheck')}
            <span className="font-mono text-caption font-normal text-ink-soft">{queue.length}</span>
          </h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {queue.map(({ draft, canvas }) => (
              <DraftCard key={draft.id} draft={draft} canvas={canvas} reload={load} />
            ))}
          </div>
        </section>
      )}
      <section className="flex flex-col gap-3" aria-labelledby="board-clients">
        <h2 id="board-clients" className="text-heading font-semibold text-ink">
          {t('home.boardClients')}
        </h2>
        <Card className="overflow-hidden p-0">
          <ul>
            {rows.map((row) => (
              <li key={row.canvasId} className="border-b border-line-soft last:border-b-0">
                <ClientRow row={row} />
              </li>
            ))}
          </ul>
        </Card>
      </section>
    </div>
  )
}

function ClientRow({ row }: { row: BoardRow }) {
  const t = useT()
  return (
    <Pressable
      data-board-row={row.canvasId}
      data-waiting-on={row.waitingOn ?? 'none'}
      className="flex w-full flex-col gap-2 px-4 py-3 text-left transition-colors hover:bg-sub md:flex-row md:items-center md:gap-4"
      onClick={() => navigate(`/c/${row.canvasId}`)}
    >
      <span className="flex min-w-0 flex-col gap-1 md:w-72 md:flex-none">
        <span className="truncate text-copy font-medium text-ink" title={row.name}>
          {row.name}
        </span>
        {/* what there is to do; whose move it is, is the tag's to say */}
        <MetaLine className="flex-wrap">
          {row.openComments > 0 && t('home.boardOpenComments', { count: row.openComments })}
          {row.drafts.length > 0 && t('home.boardDraftsWaiting', { count: row.drafts.length })}
          {row.waitingOn === 'us' &&
            !!row.oldestUnanswered &&
            t('home.boardWaitingUsSince', { since: timeAgo(row.oldestUnanswered) })}
          {row.openComments === 0 && row.drafts.length === 0 && t('home.boardUpToDate')}
        </MetaLine>
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
        {row.pages.map((page) => (
          <span key={page.id} className="flex items-center gap-1.5 text-label text-ink">
            {page.name}
            <PageStateTag state={page.state} />
          </span>
        ))}
      </span>
      <span className="flex flex-none items-center gap-1.5">
        {row.waitingOn === 'us' && <Badge tone="accent">{t('home.boardTagUs')}</Badge>}
        {row.waitingOn === 'client' && <Badge tone="outline">{t('home.boardTagClient')}</Badge>}
        {row.notInLinear && (
          <Badge tone="outline" data-not-in-linear>
            {t('home.boardNotInLinear')}
          </Badge>
        )}
      </span>
    </Pressable>
  )
}

/** One fix to check: the client's comment, each frame as the client has it beside how it is
 *  now, the reply, and what to do with it. Its buttons stay off until the board has been read
 *  again, so a draft is never sent twice. */
function DraftCard({ draft, canvas, reload }: { draft: BoardDraft; canvas: string; reload: () => Promise<void> }) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [reply, setReply] = useState(draft.reply)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState(false)
  const run = (work: Promise<unknown>, then?: () => void) => {
    setBusy(true)
    setFailed(null)
    void work
      .then(then, (err: unknown) => setFailed(errorMessage(err, t('home.boardFailed'))))
      .then(reload)
      .finally(() => setBusy(false))
  }
  return (
    <Card className="flex flex-col gap-3 p-4" data-draft={draft.id} aria-busy={busy}>
      <header className="flex items-baseline justify-between gap-3">
        <Pressable
          layout="inline"
          focus="ring"
          className="min-w-0 truncate text-copy font-medium text-ink hover:underline"
          onClick={() => navigate(`/c/${draft.canvasId}`)}
        >
          {canvas}
        </Pressable>
        <span className="flex-none text-caption text-ink-soft">
          {t('home.boardDraftBy', { name: draft.createdBy, when: timeAgo(draft.createdAt) })}
        </span>
      </header>
      {draft.comment && (
        <blockquote className="border-l-2 border-line pl-3 text-body text-ink">
          <span className="block text-caption text-ink-soft">{draft.comment.from}</span>
          {draft.comment.text}
        </blockquote>
      )}
      {draft.frames.map((frame) => (
        <figure key={frame.id} className="flex flex-col gap-1.5">
          <figcaption className="text-label text-ink-soft">{frame.name}</figcaption>
          <div className="grid grid-cols-2 gap-2">
            <Shot
              label={t('stage.before')}
              name={frame.name}
              src={frame.published ? `/i/${frame.id}.png?published&v=${draft.id}` : null}
            />
            <Shot label={t('stage.after')} name={frame.name} src={`/i/${frame.id}.png?v=${frame.updatedAt}`} />
          </div>
        </figure>
      ))}
      {editing ? (
        <Textarea
          variant="well"
          rows={3}
          autoFocus
          disabled={busy}
          value={reply}
          aria-label={t('home.boardReply')}
          onChange={(e) => setReply(e.target.value)}
        />
      ) : (
        draft.reply && (
          <p className="whitespace-pre-wrap text-copy text-ink">
            <span className="block text-caption text-ink-soft">{t('home.boardReply')}</span>
            {draft.reply}
          </p>
        )
      )}
      {failed && (
        <p role="alert" className="text-body text-accent-ink">
          {failed}
        </p>
      )}
      <footer className="flex flex-wrap items-center gap-2">
        {editing ? (
          <>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => run(api.editDraft(draft.canvasId, draft.id, { reply }), () => setEditing(false))}
            >
              {t('home.boardSave')}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                setEditing(false)
                setReply(draft.reply)
              }}
            >
              {t('home.boardCancel')}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              disabled={busy}
              data-send
              onClick={() => run(api.publishDraft(draft.canvasId, draft.id))}
            >
              {t('home.boardSend')}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                setReply(draft.reply)
                setEditing(true)
              }}
            >
              {t('home.boardEdit')}
            </Button>
            <Button disabled={busy} onClick={() => setRejecting(true)}>
              {t('home.boardReject')}
            </Button>
          </>
        )}
      </footer>
      <ConfirmDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={t('home.boardRejectTitle')}
        description={t('home.boardRejectBody')}
        confirmLabel={t('home.boardReject')}
        onConfirm={() => run(api.rejectDraft(draft.canvasId, draft.id))}
      />
    </Card>
  )
}

function Shot({ label, name, src }: { label: string; name: string; src: string | null }) {
  const t = useT()
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-ink-soft">{label}</span>
      <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-row bg-sub shadow-ring">
        {src && failedSrc !== src ? (
          <img
            src={src}
            alt={`${name}, ${label}`}
            loading="lazy"
            className="size-full object-contain"
            onError={() => setFailedSrc(src)}
          />
        ) : (
          <span className="px-3 text-center text-caption text-ink-soft">
            {src ? t('home.boardNoPicture') : t('home.boardNotSentYet')}
          </span>
        )}
      </div>
    </div>
  )
}
