/** Where a page stands with the client. Its own field on the page, not Doop's frame approval
 *  (which needs edit access and is per frame): the team moves a page through the first three,
 *  the client answers with the last two. */
export const PAGE_STATES = ['not_started', 'in_progress', 'ready_for_review', 'changes_requested', 'approved'] as const

export type PageState = (typeof PAGE_STATES)[number]

export interface PageStatus {
  state: PageState
  /** who set it, by name, and when */
  by: string
  byUserId?: string
  at: number
  /** what the client wrote when asking for changes */
  note?: string
}

export const isPageState = (value: unknown): value is PageState => PAGE_STATES.includes(value as PageState)

/** The states the team sets (edit access). The other two are the client's answer. */
export const TEAM_STATES: readonly PageState[] = ['not_started', 'in_progress', 'ready_for_review']

export const pageState = (page: { status?: PageStatus } | undefined): PageState => page?.status?.state ?? 'not_started'

export const MAX_STATUS_NOTE = 2000
