import { useEffect, useState } from 'react'
import { BRAND } from '../../shared/brand'
import { Button } from '../components/ui/button'
import { ChoiceList, ChoiceRow } from '../components/ui/choice-list'
import { DashTitle } from '../components/ui/dash'
import { FrameThumb } from '../components/FramePreview'
import { Wordmark } from '../components/ui/wordmark'
import { authClient } from '../lib/auth'
import { useT } from '../lib/i18n'
import { navigate } from '../lib/navigate'

interface SharedCanvas {
  id: string
  name: string
  previewFrameId?: string
}

/**
 * A client's home: what has been shared with them, and nothing to make. No rail, no New
 * canvas, no Settings, no agents: a client account has none of those (server/clientGate.ts).
 */
export function ClientHome({ email }: { email: string }) {
  const t = useT()
  const [canvases, setCanvases] = useState<SharedCanvas[] | null>(null)

  useEffect(() => {
    let live = true
    void fetch('/api/canvases')
      .then((res) => (res.ok ? (res.json() as Promise<SharedCanvas[]>) : []))
      .catch(() => [])
      .then((list) => live && setCanvases(list))
    return () => {
      live = false
    }
  }, [])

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
        {canvases && canvases.length === 0 && (
          <p className="max-w-prose text-copy text-ink">{t('client.homeEmpty', { company: BRAND.company })}</p>
        )}
        {canvases && canvases.length > 0 && (
          <ChoiceList>
            {canvases.map((canvas) => (
              <ChoiceRow
                key={canvas.id}
                icon={<FrameThumb frameId={canvas.previewFrameId} size="sm" empty={null} />}
                title={canvas.name}
                onClick={() => navigate(`/c/${canvas.id}`)}
              />
            ))}
          </ChoiceList>
        )}
      </main>
    </div>
  )
}
