import { useEffect, useMemo, useState } from 'react'
import type { ElementComment, Frame } from '../../shared/types'
import { FRAME_COMMENT_SELECTOR, commentPinPlace } from '../../shared/comments'
import { readingOrder } from '../../shared/frameOrder'
import { pageState } from '../../shared/pageStatus'
import { colorFor } from '../../shared/types'
import { ActivityPanel } from '../components/ActivityPanel'
import { NoAccess } from '../components/AccessScreens'
import { CommentThread } from '../components/CommentPopovers'
import { PageStatusBadge, PageStatusBar } from '../components/PageStatus'
import { Stage } from '../components/Stage'
import { Button } from '../components/ui/button'
import { ChevronLeftIcon, CommentIcon } from '../components/ui/icons'
import { Pressable } from '../components/ui/pressable'
import { Skeleton } from '../components/ui/skeleton'
import { Sheet, SheetContent, SheetTitle } from '../components/ui/sheet'
import { Textarea } from '../components/ui/textarea'
import { Toast } from '../components/ui/toast'
import { useIsMobile } from '../hooks/use-mobile'
import { api, errorMessage } from '../lib/api'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/navigate'
import { usePageFramesIgnoringBoxes, usePageLoading } from '../lib/pages'
import { followPageInUrl } from '../lib/pageUrl'
import { useStore } from '../lib/store'
import { cn } from '../lib/utils'
import { connect, disconnect } from '../lib/ws'

const HINT_SEEN = 'playstack:comment-hint-seen'
/* storage may be blocked: then the hint shows each visit and is never remembered */
function hintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_SEEN) === '1'
  } catch {
    return false
  }
}
function markHintSeen() {
  try {
    localStorage.setItem(HINT_SEEN, '1')
  } catch {
    /* not remembered */
  }
}
const PILL = 'client-rise rounded-pill bg-surface text-body text-ink shadow-ring'
const TOP_CENTRE = 'absolute top-3.5 left-[calc((100%-var(--chrome-right,0px))/2)] z-30 -translate-x-1/2'
const PANEL_WIDTH = 280
const EDGE = 14

/**
 * A page as a client reviews it: the published frames, zoomed to fit and already in comment
 * mode, with its comments beside it and its status at the foot. Nothing of the editor: no
 * tools, layers, cursors or agents. On a phone the frames are a list to scroll, and a tap on
 * one leaves a comment there.
 */
export function ClientReview({ canvasId, email, name }: { canvasId: string; email: string; name: string }) {
  const t = useT()
  const isMobile = useIsMobile()
  const canvas = useStore((s) => s.canvas)
  const canvasNotFound = useStore((s) => s.canvasNotFound)
  const page = useStore((s) => s.canvas?.pages?.find((p) => p.id === s.activePageId))
  const frames = usePageFramesIgnoringBoxes()
  const loading = usePageLoading()
  const notice = useStore((s) => s.notice)
  const tool = useStore((s) => s.tool)
  const frameIds = useMemo(() => new Set(frames.map((f) => f.id)), [frames])
  const openThreads = useStore(
    (s) => s.comments.filter((c) => !c.parentId && !c.resolvedAt && !!c.frameId && frameIds.has(c.frameId)).length,
  )
  const [panel, setPanel] = useState(!isMobile)

  useEffect(() => followPageInUrl(canvasId), [canvasId])
  useEffect(() => {
    connect(canvasId)
    return () => {
      disconnect()
      const s = useStore.getState()
      s.setCanvas(null)
      s.setCanvasNotFound(false)
      s.select(null)
      s.setTool('select')
    }
  }, [canvasId])
  /* a client is here to comment: the Comment tool is the only one, whatever puts it away */
  useEffect(() => {
    if (canvas && tool !== 'comment') useStore.getState().setTool('comment')
  }, [canvas, tool])

  if (canvasNotFound) return <NoAccess signedInAs={email} />

  const state = pageState(page)
  const ready = !!canvas && !loading
  const waiting = ready && (state === 'not_started' || frames.length === 0)
  const inset = panel ? PANEL_WIDTH + EDGE * 2 : EDGE

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      <header className="flex h-14 flex-none items-center gap-2 border-b border-line-soft bg-surface px-2 sm:gap-3 sm:px-4">
        <Button variant="bare" size="bar" className="flex-none" onClick={() => navigate('/')}>
          <ChevronLeftIcon size="rail" />
          {t('client.allPages')}
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-copy font-medium text-ink">{page?.name ?? canvas?.name}</h1>
        </div>
        {page && <PageStatusBadge key={state} page={page} className="client-pop flex-none max-sm:hidden" />}
        {!isMobile && ready && !waiting && (
          <Button size="bar" className="flex-none" aria-pressed={panel} onClick={() => setPanel(!panel)}>
            <CommentIcon size="rail" />
            {t('client.comments')}
            {openThreads > 0 && <span className="font-mono text-caption text-ink-soft">{openThreads}</span>}
          </Button>
        )}
      </header>

      {waiting ? (
        <div className="grid min-h-0 flex-1 place-items-center px-6">
          <p className="client-rise max-w-sm text-center text-lead text-ink" data-page-waiting>
            {t('client.pageNotStarted')}
          </p>
        </div>
      ) : isMobile && !ready ? (
        <div className="flex flex-col gap-3 p-3" aria-hidden>
          <Skeleton shape="card" />
          <Skeleton shape="card" />
        </div>
      ) : isMobile ? (
        <FrameList frames={frames} updating={state === 'in_progress'} name={name} />
      ) : (
        /* the zoom pill, the status bar and the pills above keep clear of the comments panel */
        <div
          className="relative min-h-0 flex-1 overflow-hidden"
          style={{ '--chrome-right': `${inset}px` } as React.CSSProperties}
        >
          <Stage
            onAddFrame={noAddFrame}
            tools={false}
            insets={{ top: 48, right: panel ? inset : 0, bottom: 64, left: 0 }}
          />
          {ready && state === 'in_progress' && <Updating className={TOP_CENTRE} />}
          {ready && state !== 'in_progress' && <CommentHint className={TOP_CENTRE} name={name} />}
          {/* once the canvas is here: before it, the role reads as an editor's */}
          {panel && canvas && (
            <ActivityPanel
              canvasId={canvasId}
              onClose={() => setPanel(false)}
              surface="floating"
              className="client-slide"
              style={{ right: EDGE }}
            />
          )}
          <PageStatusBar canvasId={canvasId} />
        </div>
      )}
      {isMobile && !waiting && <PageStatusBar canvasId={canvasId} docked />}
      {/* at the top on a phone, clear of the sheets and the status bar */}
      {notice && <Toast className="client-rise max-sm:top-16 max-sm:bottom-auto">{notice.text}</Toast>}
    </div>
  )
}

/* a client adds no frames; the stage's menu never offers it to a commenter */
const noAddFrame = () => {}

function Updating({ className }: { className?: string }) {
  const t = useT()
  return (
    <div role="status" className={cn(PILL, 'px-3.5 py-2', className)}>
      {t('client.pageUpdating')}
    </div>
  )
}

/** "Click anything to leave a comment", once: gone for good when put away or after the
 *  first comment this person leaves. */
function CommentHint({ className, touch = false, name }: { className?: string; touch?: boolean; name: string }) {
  const t = useT()
  const [seen, setSeen] = useState(hintSeen)
  /* their own comment arriving while it shows is the lesson learnt; anyone else's is not */
  useEffect(
    () =>
      useStore.subscribe((s, prev) => {
        if (s.comments === prev.comments) return
        const known = new Set(prev.comments.map((c) => c.id))
        if (!s.comments.some((c) => c.from === name && !known.has(c.id) && Date.now() - c.at < 60_000)) return
        markHintSeen()
        setSeen(true)
      }),
    [name],
  )
  const dismiss = () => {
    markHintSeen()
    setSeen(true)
  }
  if (seen) return null
  return (
    <div role="status" data-comment-hint className={cn(PILL, 'flex items-center gap-2 py-1 pr-1 pl-3.5', className)}>
      <CommentIcon size="rail" className="flex-none text-ink-soft" />
      <span className="whitespace-nowrap">{t(touch ? 'client.hintTouch' : 'client.hint')}</span>
      <Button size="sm" variant="bare" onClick={dismiss}>
        {t('client.hintDismiss')}
      </Button>
    </div>
  )
}

/** The phone's page: its frames one under another, each a picture of the published version.
 *  A tap on a frame leaves a comment at that point; a tap on a pin opens its thread. */
function FrameList({ frames, updating, name }: { frames: Frame[]; updating: boolean; name: string }) {
  const t = useT()
  const comments = useStore((s) => s.comments)
  const ordered = useMemo(() => readingOrder(frames), [frames])
  const [composing, setComposing] = useState<{ frame: Frame; x: number; y: number } | null>(null)
  /* a link from a reply email names its comment: its thread opens, its frame in view */
  const [openThread, setOpenThread] = useState(() => new URLSearchParams(location.search).get('comment'))
  const linked = comments.find((c) => c.id === openThread)
  const rootId = linked?.parentId ?? openThread
  const linkedFrame = comments.find((c) => c.id === rootId)?.frameId
  useEffect(() => {
    if (linkedFrame) document.querySelector(`[data-frame-item="${linkedFrame}"]`)?.scrollIntoView({ block: 'center' })
  }, [linkedFrame])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const opened = comments.find((c) => c.id === rootId && !c.resolvedAt)
  const thread = opened && [opened, ...comments.filter((c) => c.parentId === opened.id).sort((a, b) => a.at - b.at)]

  function send() {
    if (!composing || !text.trim() || sending) return
    setSending(true)
    api
      .addComment(composing.frame.id, {
        selector: FRAME_COMMENT_SELECTOR,
        snippet: '',
        text: text.trim(),
        x: composing.x,
        y: composing.y,
      })
      .then(() => {
        setComposing(null)
        setText('')
        useStore.getState().pushNotice(t('client.commentSent'))
      })
      .catch((err: unknown) => useStore.getState().pushNotice(errorMessage(err, t('client.commentFailed'))))
      .finally(() => setSending(false))
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-6">
      <div className="mb-3 flex justify-center">{updating ? <Updating /> : <CommentHint touch name={name} />}</div>
      <ol className="flex flex-col gap-6">
        {ordered.map((frame, index) => (
          <li
            key={frame.id}
            data-frame-item={frame.id}
            className="client-rise"
            style={{ animationDelay: `${Math.min(index, 6) * 50}ms` }}
          >
            <h2 className="mb-1.5 px-0.5 text-label font-medium text-ink-soft">{frame.name}</h2>
            <div className="relative overflow-hidden rounded-row bg-surface shadow-ring">
              <Pressable
                className="block w-full"
                aria-label={t('client.commentOn', { name: frame.name })}
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect()
                  /* a press from the keyboard has no point: the comment goes to the middle */
                  const at = (pointer: number, start: number, size: number, design: number) =>
                    e.detail === 0
                      ? Math.round(design / 2)
                      : Math.round(Math.min(Math.max((pointer - start) / size, 0), 1) * design)
                  setComposing({
                    frame,
                    x: at(e.clientX, box.left, box.width, frame.width),
                    y: at(e.clientY, box.top, box.height, frame.height),
                  })
                }}
              >
                <img
                  src={`/i/${frame.id}.png?scale=2&v=${frame.snapshotId ?? frame.updatedAt}`}
                  alt={frame.name}
                  loading={index > 1 ? 'lazy' : undefined}
                  className="block w-full"
                  style={{ aspectRatio: `${frame.width} / ${frame.height}` }}
                />
              </Pressable>
              {comments
                .filter((c) => c.frameId === frame.id && !c.parentId && !c.resolvedAt)
                .map((c) => (
                  <FramePin key={c.id} comment={c} frame={frame} onOpen={() => setOpenThread(c.id)} />
                ))}
            </div>
          </li>
        ))}
      </ol>

      <Sheet open={!!composing} onOpenChange={(open) => !open && setComposing(null)}>
        <SheetContent side="bottom" className="gap-3 rounded-t-panel border-line bg-surface p-4 shadow-pop">
          <SheetTitle className="text-copy font-medium">
            {t('client.commentOn', { name: composing?.frame.name ?? '' })}
          </SheetTitle>
          <Textarea
            variant="well"
            rows={3}
            autoFocus
            value={text}
            disabled={sending}
            placeholder={t('client.commentPlaceholder')}
            aria-label={t('client.commentPlaceholder')}
            onChange={(e) => setText(e.target.value)}
          />
          <Button variant="primary" disabled={!text.trim() || sending} onClick={send}>
            {t('client.send')}
          </Button>
        </SheetContent>
      </Sheet>

      <Sheet open={!!thread} onOpenChange={(open) => !open && setOpenThread(null)}>
        <SheetContent
          side="bottom"
          className="max-h-[80svh] gap-0 rounded-t-panel border-line bg-surface p-3 shadow-pop"
        >
          <SheetTitle className="sr-only">{t('client.comments')}</SheetTitle>
          {thread && opened && (
            <CommentThread
              layout="inline"
              thread={thread}
              onReply={(reply) => api.replyComment(opened.id, reply)}
              onResolve={() => {
                api.resolveComment(opened.id).catch(console.error)
                setOpenThread(null)
              }}
              onRetry={() => {}}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  )
}

/** A thread's pin over a frame's picture, at the point it was left on. */
function FramePin({ comment, frame, onOpen }: { comment: ElementComment; frame: Frame; onOpen: () => void }) {
  const at = commentPinPlace(comment, null, frame)
  if (!at) return null
  return (
    <Pressable
      focus="ring"
      data-frame-pin={comment.id}
      aria-label={`${comment.from}: ${comment.text}`}
      className="absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-pin border-2 border-white text-white shadow-card"
      style={{
        left: `${(at.x / frame.width) * 100}%`,
        top: `${(at.y / frame.height) * 100}%`,
        background: colorFor(comment.from),
      }}
      onClick={onOpen}
    >
      <CommentIcon size={14} />
    </Pressable>
  )
}
