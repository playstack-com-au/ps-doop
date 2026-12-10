import { useState, type ReactNode } from 'react'
import type { CanvasPageInfo } from '../../shared/types'
import { MAX_STATUS_NOTE, pageState, type PageState, type PageStatus } from '../../shared/pageStatus'
import { BRAND } from '../../shared/brand'
import { ApiError, api, errorMessage } from '../lib/api'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from '../lib/store'
import { useLocale, useT, type Translate } from '../lib/i18n'
import { cn } from '../lib/utils'
import { Tooltip } from './ui/tooltip'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { ConfirmDialog } from './ui/alert-dialog'
import { Modal, ModalActions, ModalLede, ModalTitle } from './ui/modal'
import { Textarea } from './ui/textarea'

const LABEL = {
  not_started: 'client.statusNotStarted',
  in_progress: 'client.statusInProgress',
  ready_for_review: 'client.statusReady',
  changes_requested: 'client.statusChanges',
  approved: 'client.statusApproved',
} as const

const TONE = {
  not_started: 'default',
  in_progress: 'outline',
  ready_for_review: 'brand',
  changes_requested: 'accent',
  approved: 'success',
} as const

const SAID: Partial<Record<PageState, 'client.saidApproved' | 'client.saidChanges'>> = {
  approved: 'client.saidApproved',
  changes_requested: 'client.saidChanges',
}

const pageStateLabel = (state: PageState, t: Translate) => t(LABEL[state])

/** A page state as a tag, with nothing more: for a list that knows only the state. */
export function PageStateTag({ state }: { state: PageState }) {
  const t = useT()
  return (
    <Badge tone={TONE[state]} data-page-status={state}>
      {pageStateLabel(state, t)}
    </Badge>
  )
}

/** Where a page stands, as the tag beside its name. Hover or focus says who put it there and
 *  when, with the client's note when changes were asked for. */
export function PageStatusBadge({
  page,
  className,
  plain = false,
}: {
  page: CanvasPageInfo
  className?: string
  /** the tag alone, where it sits inside a row that is itself a button */
  plain?: boolean
}) {
  const t = useT()
  const { locale } = useLocale()
  const state = pageState(page)
  const detail = !plain && page.status && statusDetail(page.status, t, locale)
  return (
    <Tooltip label={detail && [detail.line, detail.note].filter(Boolean).join(' ')}>
      <Badge tone={TONE[state]} className={className} data-page-status={state} tabIndex={detail ? 0 : undefined}>
        {pageStateLabel(state, t)}
      </Badge>
    </Tooltip>
  )
}

/** "Approved by Casey, 10 Dec 2026" or "Changes requested by Casey, 10 Dec 2026", and the
 *  note that came with the request. Nothing for the states the team sets. */
function statusDetail(status: PageStatus, t: Translate, locale: string): { line: string; note?: string } | undefined {
  if (status.state !== 'approved' && status.state !== 'changes_requested') return undefined
  const date = new Date(status.at).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  return {
    line: t(status.state === 'approved' ? 'client.approvedBy' : 'client.changesBy', { name: status.by, date }),
    ...(status.note ? { note: `“${status.note}”` } : {}),
  }
}

/**
 * Where the open page stands and what the person looking may answer, at the foot of the
 * canvas: a client's way to approve a page, ask for changes or reopen it.
 */
export function PageStatusBar({ canvasId, docked = false }: { canvasId: string; docked?: boolean }) {
  const t = useT()
  const { locale } = useLocale()
  const page = useStore((s) => s.canvas?.pages?.find((p) => p.id === s.activePageId))
  const status = usePageStatusMoves(canvasId)
  if (!page?.status) return null
  const state = pageState(page)
  const detail = statusDetail(page.status, t, locale)
  const answers = status.moves(page)
  /* with nothing to answer and nothing to add, the page's badge has said it */
  if (!detail && answers.length === 0) return null
  return (
    <div
      role="status"
      data-page-status-bar
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-surface text-body text-ink',
        docked
          ? 'flex-none justify-between border-t border-line-soft px-4 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom))]'
          : 'client-rise pointer-events-auto absolute bottom-3.5 left-[calc((100%-var(--chrome-right,0px))/2)] z-30 max-w-[min(560px,calc(100%-var(--chrome-right,0px)-32px))] -translate-x-1/2 rounded-panel py-1.5 pr-1.5 pl-3.5 shadow-pop',
      )}
    >
      {detail ? (
        <span className="min-w-0 py-1">
          {detail.line}
          {detail.note && <span className="line-clamp-2 text-ink-soft">{detail.note}</span>}
        </span>
      ) : (
        <span className="min-w-0 py-1">{pageStateLabel(state, t)}</span>
      )}
      {answers.length > 0 && (
        <span className="flex flex-none items-center gap-1.5">
          {[...answers].reverse().map((answer) => (
            <Button
              key={answer.state}
              size="sm"
              variant={answer.state === 'approved' ? 'primary' : 'default'}
              onClick={() => status.move(page.id, answer.state)}
            >
              {answer.label}
            </Button>
          ))}
        </span>
      )}
      {status.dialogs}
    </div>
  )
}

interface PageMove {
  state: PageState
  label: string
}

/**
 * The moves the person looking may make on a page, and the two questions some of them ask
 * first: a note when asking for changes, and "Approve anyway?" while comments are open
 * (the server decides both: server/actions.ts `setPageStatus`). Render `dialogs` once.
 */
export function usePageStatusMoves(canvasId: string): {
  moves(page: CanvasPageInfo): PageMove[]
  move(pageId: string, state: PageState): void
  dialogs: ReactNode
} {
  const t = useT()
  const canEdit = useStore(canEditOpenCanvas)
  const canComment = useStore(canCommentOpenCanvas)
  const [asking, setAsking] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [noteNeeded, setNoteNeeded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [openComments, setOpenComments] = useState<{ pageId: string; count: number } | null>(null)

  const send = (pageId: string, state: PageState, extra: { note?: string; confirm?: boolean } = {}) =>
    api.setPageStatus(canvasId, pageId, { state, ...extra }).then((pages) => {
      const s = useStore.getState()
      s.setPages(pages, canvasId)
      /* an answer is said back; the team's own moves show in the tag */
      if (!canEdit) s.pushNotice(t(SAID[state] ?? 'client.saidReopened'))
    })
  const failed = (err: unknown) => useStore.getState().pushNotice(errorMessage(err, t('client.statusFailed')))

  function move(pageId: string, state: PageState) {
    if (busy) return
    if (state === 'changes_requested') {
      setNote('')
      setNoteNeeded(false)
      setAsking(pageId)
      return
    }
    setBusy(true)
    send(pageId, state)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.body.code === 'OPEN_COMMENTS')
          setOpenComments({ pageId, count: Number(err.body.open) || 0 })
        else failed(err)
      })
      .finally(() => setBusy(false))
  }

  function requestChanges() {
    if (!asking || busy) return
    setBusy(true)
    send(asking, 'changes_requested', { note })
      .then(() => setAsking(null))
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.body.code === 'NOTE_REQUIRED') setNoteNeeded(true)
        else failed(err)
      })
      .finally(() => setBusy(false))
  }

  function moves(page: CanvasPageInfo): PageMove[] {
    const current = pageState(page)
    const team: PageState[] = canEdit ? ['not_started', 'in_progress', 'ready_for_review'] : []
    const answers: PageMove[] = !canComment
      ? []
      : current === 'ready_for_review'
        ? [
            { state: 'approved', label: t('client.approve') },
            { state: 'changes_requested', label: t('client.requestChanges') },
          ]
        : current === 'approved' && !canEdit
          ? [{ state: 'ready_for_review', label: t('client.reopen') }]
          : []
    return [
      ...team.filter((state) => state !== current).map((state) => ({ state, label: pageStateLabel(state, t) })),
      ...answers,
    ]
  }

  const dialogs = (
    <>
      {asking && (
        <Modal size="sm" onClose={() => setAsking(null)}>
          <>
            <ModalTitle>{t('client.requestTitle')}</ModalTitle>
            <ModalLede>{t('client.requestLede', { company: BRAND.company })}</ModalLede>
            <Textarea
              variant="well"
              className="mt-5"
              rows={4}
              autoFocus
              value={note}
              maxLength={MAX_STATUS_NOTE}
              disabled={busy}
              aria-label={t('client.requestTitle')}
              aria-invalid={noteNeeded}
              aria-describedby={noteNeeded ? 'page-note-needed' : undefined}
              onChange={(event) => {
                setNote(event.target.value)
                setNoteNeeded(false)
              }}
            />
            {noteNeeded && (
              <p id="page-note-needed" className="mt-2 text-caption text-accent-ink">
                {t('client.requestNoteNeeded')}
              </p>
            )}
            <ModalActions>
              <Button onClick={() => setAsking(null)} disabled={busy}>
                {t('common.cancel')}
              </Button>
              <Button variant="primary" onClick={requestChanges} disabled={busy}>
                {t('client.requestChanges')}
              </Button>
            </ModalActions>
          </>
        </Modal>
      )}
      <ConfirmDialog
        open={!!openComments}
        onOpenChange={(open) => !open && setOpenComments(null)}
        title={t('client.approveAnywayTitle')}
        description={t('client.approveAnywayBody', { count: openComments?.count ?? 0 })}
        confirmLabel={t('client.approve')}
        onConfirm={() => {
          if (openComments) send(openComments.pageId, 'approved', { confirm: true }).catch(failed)
        }}
      />
    </>
  )
  return { moves, move, dialogs }
}
