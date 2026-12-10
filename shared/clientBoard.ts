import type { PageState } from './pageStatus.ts'

/** A fix waiting to be checked and sent: a draft with what a person needs to judge it. */
export interface BoardDraft {
  id: string
  canvasId: string
  reply: string
  createdBy: string
  createdAt: number
  /** the client's comment it answers, when it answers one */
  comment?: { id: string; from: string; text: string }
  /** its frames; `published` when the client has a version to compare against */
  frames: { id: string; name: string; updatedAt: number; published: boolean }[]
}

/** One client canvas on the team's board. */
export interface BoardRow {
  canvasId: string
  name: string
  pages: { id: string; name: string; state: PageState }[]
  /** the client's threads still open */
  openComments: number
  /** whose move it is: ours while a thread is unanswered, a page has changes requested or a
   *  draft waits to be sent; the client's while a page or a change waits for their answer */
  waitingOn: 'us' | 'client' | null
  /** when the oldest thread still waiting on us was last written in */
  oldestUnanswered: number | null
  /** set from outside (Flows): this canvas's feedback has no Linear issue yet */
  notInLinear: boolean
  drafts: BoardDraft[]
}
