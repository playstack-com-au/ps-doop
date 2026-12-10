/** A fix and its reply waiting to be sent to the client together (server/drafts.ts). */
export interface Draft {
  id: string
  canvasId: string
  /** the frames the fix is in: sending the draft publishes these and no others */
  frameIds: string[]
  /** the thread the reply answers (its first comment); unset for a fix nobody asked for */
  commentId?: string
  reply: string
  status: 'open' | 'published' | 'rejected'
  createdBy: string
  createdAt: number
  closedAt?: number
  closedBy?: string
  /** the publish it went out in (`published_frames.publish_id`) */
  publishId?: string
}

export interface DraftInput {
  frameIds: string[]
  commentId?: string
  reply: string
}
