import { useCallback, useEffect, useState } from 'react'
import type { BoardDraft, BoardRow } from '../../shared/clientBoard'
import { api, errorMessage } from '../lib/api'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/navigate'
import { timeAgo } from '../lib/time'
import { PageStateTag } from './PageStatus'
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
  const [failed, setFailed] = useState<string | null>(null)
  const load = useCallback(() => {
    api
      .clientBoard()
      .then(setRows)
      .catch(() => {})
  }, [])
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])

  const queue = rows.flatMap((row) => row.drafts.map((draft) => ({ draft, canvas: row.name })))
  if (!rows.length) return null

  /* one action on a draft: said when it fails, and the board read again either way */
  const act = (work: Promise<unknown>) =>
    work
      .then(() => setFailed(null))
      .catch((err: unknown) => setFailed(errorMessage(err, t('home.boardFailed'))))
      .finally(load)

  return (
    <div className="flex flex-col gap-8 px-4 pt-6 md:px-8 md:pt-8" data-client-board>
      {failed && (
        <p role="alert" className="text-body text-accent-ink">
          {failed}
        </p>
      )}
      {queue.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="board-to-check">
          <h2 id="board-to-check" className="flex items-baseline gap-2 text-heading font-semibold text-ink">
            {t('home.boardToCheck')}
            <span className="font-mono text-caption font-normal text-ink-soft">{queue.length}</span>
          </h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {queue.map(({ draft, canvas }) => (
              <DraftCard key={draft.id} draft={draft} canvas={canvas} act={act} />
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
        <span className="truncate text-copy font-medium text-ink">{row.name}</span>
        <MetaLine className="whitespace-nowrap">
          {t('home.boardOpenComments', { count: row.openComments })}
          {row.waitingOn === 'us'
            ? row.oldestUnanswered
              ? t('home.boardWaitingUsSince', { since: timeAgo(row.oldestUnanswered) })
              : t('home.boardWaitingUs')
            : row.waitingOn === 'client'
              ? t('home.boardWaitingClient')
              : t('home.boardUpToDate')}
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
 *  now, the reply, and what to do with it. */
function DraftCard({
  draft,
  canvas,
  act,
}: {
  draft: BoardDraft
  canvas: string
  act: (work: Promise<unknown>) => Promise<void>
}) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [reply, setReply] = useState(draft.reply)
  const [busy, setBusy] = useState(false)
  const run = (work: Promise<unknown>) => {
    setBusy(true)
    void act(work).finally(() => setBusy(false))
  }
  return (
    <Card className="flex flex-col gap-3 p-4" data-draft={draft.id}>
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
              src={frame.published ? `/i/${frame.id}.png?published&v=${draft.id}` : null}
            />
            <Shot label={t('stage.after')} src={`/i/${frame.id}.png?v=${frame.updatedAt}`} />
          </div>
        </figure>
      ))}
      {editing ? (
        <Textarea
          variant="well"
          rows={3}
          autoFocus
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
      <footer className="flex flex-wrap items-center gap-2">
        {editing ? (
          <>
            <Button
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => {
                setEditing(false)
                run(api.editDraft(draft.canvasId, draft.id, { reply }))
              }}
            >
              {t('home.boardSave')}
            </Button>
            <Button
              size="sm"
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
              size="sm"
              disabled={busy}
              data-send
              onClick={() => run(api.publishDraft(draft.canvasId, draft.id))}
            >
              {t('home.boardSend')}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setEditing(true)}>
              {t('home.boardEdit')}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => run(api.rejectDraft(draft.canvasId, draft.id))}>
              {t('home.boardReject')}
            </Button>
          </>
        )}
      </footer>
    </Card>
  )
}

function Shot({ label, src }: { label: string; src: string | null }) {
  const t = useT()
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-ink-soft">{label}</span>
      <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-row bg-sub shadow-ring">
        {src ? (
          <img src={src} alt={label} loading="lazy" className="size-full object-contain" />
        ) : (
          <span className="px-3 text-center text-caption text-ink-soft">{t('home.boardNotSentYet')}</span>
        )}
      </div>
    </div>
  )
}
