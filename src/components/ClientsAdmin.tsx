import { useEffect, useState } from 'react'
import { ApiError, clientsApi, type ClientCanvasChoice } from '../lib/api'
import { navigate } from '../App'
import { timeAgo } from '../lib/time'
import { useT } from '../lib/i18n'
import type { CanvasRole } from '../../shared/canvasRole'
import {
  CLIENT_ROLES,
  DEFAULT_CLIENT_ROLE,
  MAX_CLIENT_NAME,
  type ClientPerson,
  type ClientSummary,
} from '../../shared/clients'
import { Avatar } from './ui/avatar'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Callout } from './ui/callout'
import { CardBody, CardDescription, CardHeader, CardTitle, SettingsCard } from './ui/card'
import { ConfirmDialog } from './ui/alert-dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu'
import { EmptyState } from './ui/empty-state'
import { Field } from './ui/field'
import { IconButton } from './ui/icon-button'
import { Input } from './ui/input'
import { PersonRow } from './ui/list'
import { Modal, ModalActions, ModalLede, ModalTitle } from './ui/modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Skeleton } from './ui/skeleton'
import { Textarea } from './ui/textarea'
import { CopyIcon, EditIcon, MailIcon, MoreHorizontalIcon, PlusIcon, TrashIcon, XIcon } from './ui/icons'

type T = ReturnType<typeof useT>

const ROLE_LABEL = { view: 'clients.roleView', comment: 'clients.roleComment', edit: 'clients.roleEdit' } as const

/* a Select needs a non-empty value for "none" */
const NO_CANVAS = '-'

/** What the server said, or the generic line. */
function failure(e: unknown, t: T): string {
  if (e instanceof ApiError && typeof e.body.error === 'string') return e.body.error
  return t('clients.failed')
}

/** Puts an invite link on the clipboard. False when the browser would not. */
async function copyLink(url: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url)
    return true
  } catch {
    return false
  }
}

/**
 * Admin → Clients (server/clientCompanies.ts): make a client, put it on a canvas, invite its
 * people by email with a role, and pass each one their invite link. Staff only; the server
 * checks.
 */
export function ClientsAdmin() {
  const t = useT()
  const [clients, setClients] = useState<ClientSummary[] | null>(null)
  const [emailInvites, setEmailInvites] = useState(true)
  const [canvases, setCanvases] = useState<ClientCanvasChoice[]>([])
  const [loadFailed, setLoadFailed] = useState(false)
  const [creating, setCreating] = useState(false)

  function load() {
    setLoadFailed(false)
    clientsApi
      .list()
      .then(({ clients: list, emailInvites: emails }) => {
        setClients(list)
        setEmailInvites(emails)
      })
      .catch(() => setLoadFailed(true))
    clientsApi
      .canvases()
      .then(({ canvases: list }) => setCanvases(list))
      .catch(() => {})
  }

  // oxlint-disable-next-line react/set-state-in-effect -- the lists load once when the page opens
  useEffect(() => load(), [])

  /** A write answered with the client as it is now: swap it in, and keep the
   *  canvas picker's "held by" marks in step. */
  function replace(next: ClientSummary) {
    setClients((list) => list && list.map((c) => (c.id === next.id ? next : c)))
    setCanvases((list) =>
      list.map((c) => {
        const held = next.canvases.some((x) => x.id === c.id)
        if (held) return { ...c, clientId: next.id }
        if (c.clientId === next.id) return { id: c.id, name: c.name, updatedAt: c.updatedAt }
        return c
      }),
    )
  }

  function removed(id: string) {
    setClients((list) => list && list.filter((c) => c.id !== id))
    setCanvases((list) => list.map((c) => (c.clientId === id ? { id: c.id, name: c.name, updatedAt: c.updatedAt } : c)))
  }

  return (
    <div className="mt-4">
      <div className="flex max-w-[1000px] flex-col gap-3 sm:flex-row sm:items-start">
        <p className="max-w-[44em] flex-1 text-copy text-ink-soft">{t('clients.subtitle')}</p>
        <Button variant="primary" size="bar" onClick={() => setCreating(true)}>
          <PlusIcon width={15} height={15} strokeWidth={1.75} /> {t('clients.newClient')}
        </Button>
      </div>

      {!emailInvites && <Callout className="mt-4 max-w-[1000px]">{t('clients.noMailer')}</Callout>}

      {loadFailed ? (
        <p className="mt-6 text-copy text-ink-soft">
          {t('clients.loadFailed')}{' '}
          <Button variant="link" size="inline" onClick={load}>
            {t('clients.tryAgain')}
          </Button>
        </p>
      ) : clients === null ? (
        <div className="mt-5 flex max-w-[1000px] flex-col gap-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} index={i} shape="card" />
          ))}
        </div>
      ) : clients.length === 0 ? (
        <EmptyState
          className="mt-5 max-w-[1000px]"
          title={t('clients.emptyTitle')}
          description={t('clients.emptyDescription')}
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              {t('clients.newClient')}
            </Button>
          }
        />
      ) : (
        clients.map((client) => (
          <ClientCard
            key={client.id}
            client={client}
            clients={clients}
            canvases={canvases}
            onChange={replace}
            onDeleted={() => removed(client.id)}
          />
        ))
      )}

      {creating && (
        <NewClientModal
          canvases={canvases}
          clients={clients ?? []}
          onClose={() => setCreating(false)}
          onCreated={(client) => {
            setClients((list) => [...(list ?? []), client].sort((a, b) => a.name.localeCompare(b.name)))
            replace(client)
            setCreating(false)
          }}
        />
      )}
    </div>
  )
}

/** The canvases a picker offers: the ones no other client holds. */
function canvasOptions(canvases: ClientCanvasChoice[], clients: ClientSummary[], current?: ClientSummary) {
  const held = new Set(current?.canvases.map((c) => c.id))
  return canvases
    .filter((c) => !held.has(c.id))
    .map((c) => ({ ...c, holder: c.clientId ? clients.find((x) => x.id === c.clientId)?.name : undefined }))
}

function NewClientModal({
  canvases,
  clients,
  onClose,
  onCreated,
}: {
  canvases: ClientCanvasChoice[]
  clients: ClientSummary[]
  onClose: () => void
  onCreated: (client: ClientSummary) => void
}) {
  const t = useT()
  const [name, setName] = useState('')
  const [canvasId, setCanvasId] = useState(NO_CANVAS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const options = canvasOptions(canvases, clients)

  async function create() {
    setBusy(true)
    setError(null)
    try {
      const { client } = await clientsApi.create(name.trim(), canvasId === NO_CANVAS ? undefined : canvasId)
      onCreated(client)
    } catch (e) {
      setError(failure(e, t))
      setBusy(false)
    }
  }

  return (
    <Modal onClose={onClose} size="md">
      <ModalTitle>{t('clients.newTitle')}</ModalTitle>
      <ModalLede>{t('clients.newLede')}</ModalLede>
      <form
        className="mt-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <Field label={t('clients.name')}>
          <Input
            variant="well"
            value={name}
            maxLength={MAX_CLIENT_NAME}
            placeholder={t('clients.namePlaceholder')}
            disabled={busy}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label={t('clients.canvas')}>
          <Select value={canvasId} disabled={busy} onValueChange={setCanvasId}>
            <SelectTrigger aria-label={t('clients.canvas')}>
              <SelectValue placeholder={t('clients.pickCanvas')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CANVAS}>{t('clients.noCanvasChoice')}</SelectItem>
              {options.map((c) => (
                <SelectItem key={c.id} value={c.id} disabled={!!c.holder}>
                  {c.holder ? `${c.name} · ${t('clients.heldByOther', { name: c.holder })}` : c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {error && <p className="text-body text-accent-ink">{error}</p>}
        <ModalActions>
          <Button type="button" variant="bare" disabled={busy} onClick={onClose}>
            {t('clients.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {t('clients.create')}
          </Button>
        </ModalActions>
      </form>
    </Modal>
  )
}

function RenameClientModal({
  client,
  onClose,
  onRenamed,
}: {
  client: ClientSummary
  onClose: () => void
  onRenamed: (client: ClientSummary) => void
}) {
  const t = useT()
  const [name, setName] = useState(client.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const { client: next } = await clientsApi.rename(client.id, name.trim())
      onRenamed(next)
    } catch (e) {
      setError(failure(e, t))
      setBusy(false)
    }
  }

  return (
    <Modal onClose={onClose} size="md">
      <ModalTitle>{t('clients.renameTitle')}</ModalTitle>
      <form
        className="mt-5 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label={t('clients.name')}>
          <Input
            variant="well"
            value={name}
            maxLength={MAX_CLIENT_NAME}
            disabled={busy}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {error && <p className="text-body text-accent-ink">{error}</p>}
        <ModalActions>
          <Button type="button" variant="bare" disabled={busy} onClick={onClose}>
            {t('clients.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim() || name.trim() === client.name}>
            {t('clients.save')}
          </Button>
        </ModalActions>
      </form>
    </Modal>
  )
}

type Confirm =
  { kind: 'delete' } | { kind: 'person'; person: ClientPerson } | { kind: 'canvas'; canvasId: string; name: string }

function ClientCard({
  client,
  clients,
  canvases,
  onChange,
  onDeleted,
}: {
  client: ClientSummary
  clients: ClientSummary[]
  canvases: ClientCanvasChoice[]
  onChange: (client: ClientSummary) => void
  onDeleted: () => void
}) {
  const t = useT()
  const [renaming, setRenaming] = useState(false)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null)
  const options = canvasOptions(canvases, clients, client)

  /** Run one write: its answer replaces the client and its note (or its
   *  failure) is said under the card. True when it went through. */
  async function run(write: () => Promise<{ client?: ClientSummary; note?: string }>): Promise<boolean> {
    setBusy(true)
    setNote(null)
    try {
      const answer = await write()
      if (answer.client) onChange(answer.client)
      if (answer.note) setNote({ text: answer.note, failed: false })
      return true
    } catch (e) {
      setNote({ text: failure(e, t), failed: true })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function confirmed() {
    const what = confirm
    setConfirm(null)
    if (!what) return
    if (what.kind === 'delete') {
      setBusy(true)
      try {
        await clientsApi.remove(client.id)
        onDeleted()
      } catch (e) {
        setNote({ text: failure(e, t), failed: true })
        setBusy(false)
      }
      return
    }
    if (what.kind === 'person') await run(() => clientsApi.removePerson(client.id, what.person.id))
    else await run(() => clientsApi.detachCanvas(client.id, what.canvasId))
  }

  return (
    <SettingsCard>
      <CardHeader className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <CardTitle className="truncate">{client.name}</CardTitle>
          <CardDescription>
            {t('clients.summary', {
              canvases: t('clients.canvasCount', { count: client.canvases.length }),
              people: t('clients.peopleCount', { count: client.people.length }),
            })}
          </CardDescription>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton aria-label={t('clients.actionsFor', { name: client.name })} disabled={busy}>
              <MoreHorizontalIcon className="size-4" />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent width="md" align="end">
            <DropdownMenuItem onSelect={() => setRenaming(true)}>
              <EditIcon className="size-4" /> {t('clients.rename')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setConfirm({ kind: 'delete' })}>
              <TrashIcon className="size-4" /> {t('clients.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </CardHeader>

      <CardBody className="flex flex-col gap-5">
        <section className="flex flex-col gap-2.5">
          <h3 className="text-label font-medium text-ink-soft">{t('clients.canvases')}</h3>
          {client.canvases.length === 0 && <p className="text-body text-ink-faint">{t('clients.noCanvases')}</p>}
          {client.canvases.map((c) => (
            <div key={c.id} className="flex items-center gap-2.5">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">{c.name}</span>
              <Button variant="ghost" size="sm" onClick={() => navigate(`/c/${c.id}`)}>
                {t('clients.open')}
              </Button>
              <IconButton
                size="sm"
                variant="danger"
                aria-label={t('clients.removeCanvas', { name: c.name })}
                disabled={busy}
                onClick={() => setConfirm({ kind: 'canvas', canvasId: c.id, name: c.name })}
              >
                <XIcon className="size-3.5" />
              </IconButton>
            </div>
          ))}
          {options.length > 0 && (
            <Select
              value=""
              disabled={busy}
              onValueChange={(canvasId) => void run(() => clientsApi.attachCanvas(client.id, canvasId))}
            >
              <SelectTrigger size="sm" className="sm:w-[280px]" aria-label={t('clients.addCanvas')}>
                <SelectValue placeholder={t('clients.addCanvas')} />
              </SelectTrigger>
              <SelectContent>
                {options.map((c) => (
                  <SelectItem key={c.id} value={c.id} disabled={!!c.holder}>
                    {c.holder ? `${c.name} · ${t('clients.heldByOther', { name: c.holder })}` : c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </section>

        <section className="flex flex-col gap-2.5">
          <h3 className="text-label font-medium text-ink-soft">{t('clients.people')}</h3>
          {client.people.length === 0 && <p className="text-body text-ink-faint">{t('clients.noPeople')}</p>}
          {client.people.map((person) => (
            <PersonLine
              key={person.id}
              person={person}
              busy={busy}
              onRole={(role) => void run(() => clientsApi.setRole(client.id, person.id, role))}
              onCopy={() =>
                void run(async () => {
                  const copied = person.inviteUrl ? await copyLink(person.inviteUrl) : false
                  return { note: copied ? t('clients.linkCopied', { email: person.email }) : t('clients.failed') }
                })
              }
              onReinvite={() =>
                void run(async () => {
                  const result = await clientsApi.reinvite(client.id, person.id)
                  if (result.emailed)
                    return { client: result.client, note: t('clients.resent', { email: person.email }) }
                  const copied = result.url ? await copyLink(result.url) : false
                  return {
                    client: result.client,
                    note: t(copied ? 'clients.renewed' : 'clients.renewedNotCopied', { email: person.email }),
                  }
                })
              }
              onRemove={() => setConfirm({ kind: 'person', person })}
            />
          ))}
          <AddPeople
            busy={busy}
            onAdd={(emails, role) =>
              run(async () => {
                const result = await clientsApi.addPeople(client.id, emails, role)
                const note = [
                  result.added.length ? t('clients.addedSome', { count: result.added.length }) : '',
                  result.existing.length ? t('clients.alreadyThere', { count: result.existing.length }) : '',
                ]
                  .filter(Boolean)
                  .join(' ')
                return { client: result.client, note }
              })
            }
          />
        </section>

        {note && <p className={note.failed ? 'text-body text-accent-ink' : 'text-body text-ink-soft'}>{note.text}</p>}
      </CardBody>

      {renaming && (
        <RenameClientModal
          client={client}
          onClose={() => setRenaming(false)}
          onRenamed={(next) => {
            onChange(next)
            setRenaming(false)
          }}
        />
      )}
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
        destructive
        title={
          confirm?.kind === 'delete'
            ? t('clients.deleteTitle', { name: client.name })
            : confirm?.kind === 'person'
              ? t('clients.removePersonTitle', { email: confirm.person.email })
              : t('clients.removeCanvasTitle', {
                  name: confirm?.kind === 'canvas' ? confirm.name : '',
                  client: client.name,
                })
        }
        description={
          confirm?.kind === 'delete'
            ? t('clients.deleteDescription')
            : confirm?.kind === 'person'
              ? t('clients.removePersonDescription')
              : t('clients.removeCanvasDescription')
        }
        confirmLabel={confirm?.kind === 'delete' ? t('clients.delete') : t('clients.removePerson')}
        cancelLabel={t('clients.cancel')}
        onConfirm={() => void confirmed()}
      />
    </SettingsCard>
  )
}

function PersonLine({
  person,
  busy,
  onRole,
  onCopy,
  onReinvite,
  onRemove,
}: {
  person: ClientPerson
  busy: boolean
  onRole: (role: CanvasRole) => void
  onCopy: () => void
  onReinvite: () => void
  onRemove: () => void
}) {
  const t = useT()
  return (
    <PersonRow
      avatar={<Avatar name={person.name ?? person.email} size={28} />}
      name={
        <span className="flex items-center gap-2">
          <span className="truncate">{person.name ?? person.email}</span>
          {!person.joined && <Badge tone="outline">{t('clients.pending')}</Badge>}
        </span>
      }
      detail={
        person.joined
          ? `${person.name ? `${person.email} · ` : ''}${t('clients.joined')}`
          : t('clients.invited', { when: timeAgo(person.invitedAt) })
      }
      trailing={
        <>
          <Select value={person.role} disabled={busy} onValueChange={(role) => onRole(role as CanvasRole)}>
            <SelectTrigger size="sm" className="w-[140px]" aria-label={t('clients.roleFor', { email: person.email })}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CLIENT_ROLES.map((role) => (
                <SelectItem key={role} value={role}>
                  {t(ROLE_LABEL[role])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="sm" aria-label={t('clients.personActions', { email: person.email })} disabled={busy}>
                <MoreHorizontalIcon className="size-4" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent width="md" align="end">
              {!person.joined && person.inviteUrl && (
                <DropdownMenuItem onSelect={onCopy}>
                  <CopyIcon className="size-4" /> {t('clients.copyLink')}
                </DropdownMenuItem>
              )}
              {!person.joined && (
                <DropdownMenuItem onSelect={onReinvite}>
                  <MailIcon className="size-4" /> {t('clients.reinvite')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={onRemove}>
                <TrashIcon className="size-4" /> {t('clients.removePerson')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    />
  )
}

function AddPeople({
  busy,
  onAdd,
}: {
  busy: boolean
  /** true once they were added: the field empties */
  onAdd: (emails: string, role: CanvasRole) => Promise<boolean>
}) {
  const t = useT()
  const [emails, setEmails] = useState('')
  const [role, setRole] = useState<CanvasRole>(DEFAULT_CLIENT_ROLE)

  return (
    <form
      className="mt-1 flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        void onAdd(emails, role).then((added) => added && setEmails(''))
      }}
    >
      <Field label={t('clients.addPeople')} hint={t('clients.emailsHint')}>
        <Textarea
          value={emails}
          rows={2}
          disabled={busy}
          aria-label={t('clients.emailsLabel')}
          placeholder={t('clients.emailsPlaceholder')}
          onChange={(e) => setEmails(e.target.value)}
        />
      </Field>
      <div className="flex items-center gap-2.5">
        <Select value={role} disabled={busy} onValueChange={(next) => setRole(next as CanvasRole)}>
          <SelectTrigger size="sm" className="w-[160px]" aria-label={t('clients.newRole')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CLIENT_ROLES.map((r) => (
              <SelectItem key={r} value={r}>
                {t(ROLE_LABEL[r])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" variant="default" size="sm" disabled={busy || !emails.trim()}>
          {t('clients.add')}
        </Button>
      </div>
    </form>
  )
}
