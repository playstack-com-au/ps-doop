import type { ElementComment } from './types.ts'

/** A comment pinned to a point on the canvas rather than to an element. */
export type CanvasComment = ElementComment & { frameId?: undefined; pageId: string; x: number; y: number }

export function isCanvasComment(c: ElementComment): c is CanvasComment {
  return c.frameId === undefined && c.pageId !== undefined && c.x !== undefined && c.y !== undefined
}

/** What the frame runtime answers for a click on the frame's own background,
 *  where no element sits under the pointer; the server reads it, like an
 *  empty selector, as "no element": the comment goes on the frame at the point. */
export const FRAME_COMMENT_SELECTOR = 'body'

/** A comment on one element inside a frame, found again by its `data-doop-id`. */
export type ElementAnchoredComment = ElementComment & { frameId: string; elementId: string }

export function isElementComment(c: ElementComment): c is ElementAnchoredComment {
  return c.frameId !== undefined && c.elementId !== undefined
}

/** A comment on a frame as a whole, pinned at the point clicked (design px
 *  from the frame's top-left): a Comment-tool click on the frame's own
 *  background, where no element sits under the pointer. */
export type FrameComment = ElementComment & { frameId: string; elementId?: undefined; x: number; y: number }

export function isFrameComment(c: ElementComment): c is FrameComment {
  return c.frameId !== undefined && c.elementId === undefined && c.x !== undefined && c.y !== undefined
}

/** Where a thread is pinned after a move. On a frame, `selector` is the
 *  positional path of the element under the pointer in the live document
 *  (the server stamps its `data-doop-id` from it), `elementId` the id it
 *  already carries if any, and the point is where the pin was let go. `elementOrigin` records
 *  the element top-left then, so a later move can fall back to its new top-left. Off every frame it is
 *  a page and a world point. The root and every reply take the new anchor
 *  together, so a thread never straddles two. */
export type CommentAnchorInput =
  | {
      frameId: string
      selector?: string
      elementId?: string
      snippet?: string
      x: number
      y: number
      elementOrigin?: { x: number; y: number }
    }
  | { pageId: string; x: number; y: number }

/** Whether a dropped anchor is where the thread already sits: the same
 *  element and placement, or a frame-wide or canvas pin at the same point. */
export function sameCommentAnchor(c: ElementComment, anchor: CommentAnchorInput): boolean {
  if ('frameId' in anchor) {
    if (c.frameId !== anchor.frameId) return false
    if (anchor.selector || anchor.elementId)
      return (
        c.elementId !== undefined &&
        c.elementId === anchor.elementId &&
        c.x === anchor.x &&
        c.y === anchor.y &&
        c.elementOrigin?.x === anchor.elementOrigin?.x &&
        c.elementOrigin?.y === anchor.elementOrigin?.y
      )
    return c.elementId === undefined && c.x === anchor.x && c.y === anchor.y
  }
  return c.frameId === undefined && c.pageId === anchor.pageId && c.x === anchor.x && c.y === anchor.y
}

/** Where a thread's pin sits in its frame (design px). A comment whose element is gone
 *  (`origin` null: looked for and not found; or an anchor already lost) is not hidden: its
 *  pin moves to the frame, at the point it was left on, marked `lost` so the pin can say the
 *  part it was about has changed. `origin` undefined: not looked for yet, no pin. */
export function commentPinPlace(
  comment: ElementComment,
  origin: { x: number; y: number } | null | undefined,
  frame: { width: number; height: number },
): { x: number; y: number; lost?: true } | null {
  if (isFrameComment(comment)) return { x: comment.x, y: comment.y }
  if (isElementComment(comment) && origin) return elementCommentPosition(comment, origin)
  if (isElementComment(comment) && origin === undefined) return null
  const within = (at: number | undefined, side: number) => Math.min(Math.max(at ?? LOST_PIN_INSET, 0), side)
  return { x: within(comment.x, frame.width), y: within(comment.y, frame.height), lost: true }
}

/* a pin with no point of its own sits just inside its frame's top-left corner */
const LOST_PIN_INSET = 12

/** Keep the clicked point while the element stays put. Older comments and moved elements
 * use the current top-left. */
export function elementCommentPosition(
  comment: ElementComment,
  origin: { x: number; y: number } | null | undefined,
): { x: number; y: number } | null {
  if (!origin) return null
  if (
    comment.x !== undefined &&
    comment.y !== undefined &&
    comment.elementOrigin &&
    Math.abs(origin.x - comment.elementOrigin.x) < 0.5 &&
    Math.abs(origin.y - comment.elementOrigin.y) < 0.5
  )
    return { x: comment.x, y: comment.y }
  return { x: origin.x, y: origin.y }
}
