import { useEffect, useState } from 'react'
import { BRAND } from '../../shared/brand'
import type { CanvasPageInfo } from '../../shared/types'
import { pageState } from '../../shared/pageStatus'
import { Button } from '../components/ui/button'
import { ChoiceList, ChoiceRow } from '../components/ui/choice-list'
import { DashTitle } from '../components/ui/dash'
import { Skeleton } from '../components/ui/skeleton'
import { FrameThumb } from '../components/FramePreview'
import { PageStatusBadge } from '../components/PageStatus'
import { Wordmark } from '../components/ui/wordmark'
import { authClient } from '../lib/auth'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/navigate'

interface SharedCanvas {
  id: string
  name: string
  pages: (CanvasPageInfo & { previewFrameId?: string })[]
}

/**
 * A client's home: the pages shared with them and where each stands. No rail, no New canvas,
 * no Settings, no agents: a client account has none of those (server/clientGate.ts).
 */
export function ClientHome({ email }: { email: string }) {
  const t = useT()
  /* null while loading, 'failed' when the list could not be read: never an empty list */
  const [canvases, setCanvases] = useState<SharedCanvas[] | 'failed' | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    const read = async (): Promise<SharedCanvas[] | 'failed'> => {
      const res = await fetch('/api/canvases')
      return res.ok ? ((await res.json()) as SharedCanvas[]) : 'failed'
    }
    void read()
      .catch((): 'failed' => 'failed')
      .then((answer) => live && setCanvases(answer))
    return () => {
      live = false
    }
  }, [attempt])
  const list = canvases === 'failed' ? null : canvases

  return (
    <div className="min-h-dvh bg-paper">
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-8 sm:py-6">
        <Wordmark />
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden truncate text-label text-ink-soft sm:block">{t('client.signedInAs', { email })}</span>
          <Button
            size="sm"
            onClick={() =>
              void authClient
                .signOut()
                .catch(() => {})
                .then(() => location.assign('/'))
            }
          >
            {t('client.signOut')}
          </Button>
        </div>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 pb-16 pt-4 sm:px-8 sm:pt-10">
        <div>
          <DashTitle>{t('client.homeTitle')}</DashTitle>
          <p className="mt-1 break-words text-label text-ink-soft sm:hidden">{t('client.signedInAs', { email })}</p>
        </div>
        {!canvases && (
          <div className="flex flex-col gap-2" aria-hidden>
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </div>
        )}
        {canvases === 'failed' && (
          <div className="flex flex-col items-start gap-3" role="alert">
            <p className="max-w-prose text-copy text-ink">{t('client.homeFailed')}</p>
            <Button
              onClick={() => {
                setCanvases(null)
                setAttempt(attempt + 1)
              }}
            >
              {t('client.tryAgain')}
            </Button>
          </div>
        )}
        {list && list.length === 0 && (
          <p className="max-w-prose text-copy text-ink">{t('client.homeEmpty', { company: BRAND.company })}</p>
        )}
        {list?.map((canvas) => (
          <section key={canvas.id} className="flex flex-col gap-2" aria-label={canvas.name}>
            {/* one project needs no heading over its pages */}
            {list.length > 1 && <h2 className="text-label font-medium text-ink-soft">{canvas.name}</h2>}
            <ChoiceList>
              {canvas.pages.map((page, index) => (
                <ChoiceRow
                  key={page.id}
                  data-page-row={pageState(page)}
                  className="client-rise"
                  style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}
                  icon={<FrameThumb frameId={page.previewFrameId} size="sm" empty={null} />}
                  title={page.name}
                  trailing={<PageStatusBadge page={page} plain />}
                  onClick={() => navigate(`/c/${canvas.id}?page=${encodeURIComponent(page.id)}`)}
                />
              ))}
            </ChoiceList>
          </section>
        ))}
      </main>
    </div>
  )
}
