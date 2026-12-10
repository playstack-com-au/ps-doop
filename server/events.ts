import { afterCommit } from './journal.ts'
import type { Draft } from '../shared/drafts.ts'
import type { PageState } from '../shared/pageStatus.ts'
import type { Actor, ActorKind, AgentTask, CanvasPageInfo, ElementComment, Frame } from '../shared/types.ts'

/** Who caused an event: the account, and for an agent the key that names it
 *  (shared/agentIdentity.ts). A receiver that writes back through its own account or agent
 *  compares these to skip what it caused itself. */
export interface Cause {
  name: string
  userId?: string
  agentKey?: string
}

/**
 * Canvas events, for the things that happen AFTER a mutation has been stored
 * and broadcast to the room: email, outbound webhooks, anything that tells
 * people who are not looking at the canvas right now. The room itself never
 * goes through here — the ws broadcast is the mutation's own job.
 *
 * Emitted from the action layer (one call per mutation, so REST and MCP both
 * fire it); listeners register at boot. A listener that throws is logged and
 * skipped: a broken notifier must never fail the comment it was told about.
 */
export type CanvasEvent =
  /* `frame` is an element comment's frame; a canvas comment has none */
  /* `mentions`: the people the text @mentions (shared/personMentions.ts) */
  | {
      type: 'comment.created'
      comment: ElementComment
      frame: Frame | undefined
      actorKind: ActorKind
      mentions?: string[]
    }
  | {
      type: 'comment.replied'
      comment: ElementComment
      frame: Frame | undefined
      actorKind: ActorKind
      mentions?: string[]
    }
  /** the root of a thread (or a lone reply) was resolved; `by` is a display name */
  | { type: 'comment.resolved'; comment: ElementComment; frame: Frame | undefined; by: string }
  | { type: 'frame.created'; frame: Frame; actor: Actor }
  /** a board card an agent finished — status tasks ending are not events */
  | { type: 'task.completed'; task: AgentTask }
  | { type: 'task.failed'; task: AgentTask; reason: string }
  /** a page's status was set (shared/pageStatus.ts). `page.approved` and
   *  `page.changes_requested` are the same change, sent again under the name of the answer,
   *  for a receiver that only wants those */
  | {
      type: 'page.status_changed' | 'page.approved' | 'page.changes_requested'
      page: CanvasPageInfo
      from: PageState
      by: Cause
    }
  /** a draft was sent: its frames published and its reply posted (server/drafts.ts) */
  | {
      type: 'drafts.published'
      draft: Draft
      /** the threads it answered, each with the reply posted there */
      threads: { id: string; reply: string; replyId?: string }[]
      by: Cause
    }
  /** an invited address became a member of the canvas (server/canvasInvites.ts) */
  | { type: 'invite.accepted'; invite: { id: string; email: string; role: string; name?: string }; by: Cause }
  /** an image landed in object storage for a canvas (fonts, avatars and svg are not events) */
  | { type: 'asset.stored'; asset: { id: string; mime: string; ext: string; size: number; canvasId: string } }

export type CanvasEventListener = (canvasId: string, event: CanvasEvent) => void

const listeners = new Set<CanvasEventListener>()

/** Observe every canvas event; returns the unsubscribe. */
export function onCanvasEvent(listener: CanvasEventListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Emit once the operation this runs in has committed (at once when none is open), so a
 *  listener never hears of a write that was undone, nor before it is stored. */
export function emitAfterCommit(canvasId: string, event: CanvasEvent): void {
  afterCommit(() => emitCanvasEvent(canvasId, event))
}

export function emitCanvasEvent(canvasId: string, event: CanvasEvent): void {
  for (const listener of listeners) {
    try {
      listener(canvasId, event)
    } catch (err) {
      console.error(`[events] ${event.type} listener failed`, err)
    }
  }
}
