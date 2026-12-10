import { useState, type ReactNode } from 'react'
import type { CanvasPageInfo } from '../../shared/types'
import { MAX_STATUS_NOTE, pageState, type PageState, type PageStatus } from '../../shared/pageStatus'
import { BRAND } from '../../shared/brand'
import { ApiError, api, errorMessage } from '../lib/api'
import { canCommentOpenCanvas, canEditOpenCanvas, useStore } from '../lib/store'
import { useT, type Translate } from '../lib/i18n'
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

const pageStateLabel = (state: PageState, t: Translate) => t(LABEL[state])

/** Where a page stands, as the tag beside its name. */
export function PageStatusBadge({ page, className }: { page: CanvasPageInfo; className?: string }) {
  const t = useT()
  const state = pageState(page)
  return (
    <Badge
      tone={TONE[state]}
      className={className}
      data-page-status={state}
      title={page.status && state === 'approved' ? approvedLine(page.status, t) : undefined}
    >
      {pageStateLabel(state, t)}
    </Badge>
  )
}

/** "Approved by Casey, 10 Dec 2026": who signed a page off and when. */
function approvedLine(status: PageStatus, t: Translate, locale?: string): string {
  const date = new Date(status.at).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  return t('client.approvedBy', { name: status.by, date })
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
      useStore.getState().setPages(pages, canvasId)
    })
  const failed = (err: unknown) => useStore.getState().pushNotice(errorMessage(err, t('client.statusFailed')))

  function move(pageId: string, state: PageState) {
    if (state === 'changes_requested') {
      setNote('')
      setNoteNeeded(false)
      setAsking(pageId)
      return
    }
    send(pageId, state).catch((err: unknown) => {
      if (err instanceof ApiError && err.body.code === 'OPEN_COMMENTS')
        setOpenComments({ pageId, count: Number(err.body.open) || 0 })
      else failed(err)
    })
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
              onChange={(event) => {
                setNote(event.target.value)
                setNoteNeeded(false)
              }}
            />
            {noteNeeded && <p className="mt-2 text-caption text-accent-ink">{t('client.requestNoteNeeded')}</p>}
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
