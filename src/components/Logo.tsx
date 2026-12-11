import { cn } from '@/lib/utils'

/* The mark, drawn once in the tile's 200-unit box: a robot head (ears, eyes
   cut out, an antenna stem) and the antenna's dot, kept apart so it can hop.
   A plain glyph rather than a letter or a borrowed brand: it stands for the
   app and for its agents alike. The eyes are holes (evenodd), so they show
   whatever is behind the mark. */
const HEAD =
  'M72 75H128A26 26 0 0 1 154 101V133A26 26 0 0 1 128 159H72A26 26 0 0 1 46 133V101A26 26 0 0 1 72 75Z' +
  'M67 115a11 11 0 1 0 22 0a11 11 0 1 0-22 0Z' +
  'M111 115a11 11 0 1 0 22 0a11 11 0 1 0-22 0Z'
const EARS = 'M39 103h7v28h-7a5 5 0 0 1-5-5v-18a5 5 0 0 1 5-5Z' + 'M154 103h7a5 5 0 0 1 5 5v18a5 5 0 0 1-5 5h-7Z'
const STEM = 'M95 60h10v15H95Z'
const DOT = { cx: 100, cy: 53, r: 12 }

/** The app's mark on its dark tile. The tile is part of the mark, so every
 *  call site gets the same lockup without having to supply its own background. */
export function Logo({ className = 'size-[30px]' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 200" aria-hidden>
      <rect width="200" height="200" rx="48" fill="#111110" />
      <g fill="#fdfdfc">
        <path d={HEAD} fillRule="evenodd" />
        <path d={EARS} />
        <path d={STEM} />
        <circle {...DOT} />
      </g>
    </svg>
  )
}

/* the mark's own box, and the one the hop needs: 12 units of headroom above
   the dot so the resting layout already leaves room for its arc */
const MARK_BOX = { x: 34, y: 41, w: 132, h: 118 }
const HOP_HEADROOM = 12

/** The bare mark, no tile: the glyph that stands for an agent inline next to
 *  text (presence chips, cursor pills, activity rows, comment mentions).
 *  Inherits the text colour unless a fill is given. The viewBox crops to the
 *  mark itself so it sits on the text baseline like a letter.
 *
 *  `animated` makes the antenna's dot hop (the loading mark, as the home
 *  greeting wears it; still under reduced motion). `size` is the height in
 *  px, or `fill` to take the box a parent sizes, for a mark that changes size
 *  across breakpoints. */
export function DoopMark({
  size = 13,
  color,
  animated = false,
  className = 'mr-px inline-block align-[-2px]',
}: {
  size?: number | 'fill'
  color?: string
  animated?: boolean
  className?: string
}) {
  const top = animated ? MARK_BOX.y - HOP_HEADROOM : MARK_BOX.y
  const height = animated ? MARK_BOX.h + HOP_HEADROOM : MARK_BOX.h
  return (
    <svg
      className={cn(animated && 'overflow-visible', className)}
      /* inline so Button's descendant-svg rule (16px unless a size- class) cannot override it */
      style={
        size === 'fill'
          ? { width: '100%', height: '100%' }
          : { width: Math.round((size * MARK_BOX.w) / height), height: size }
      }
      viewBox={`${MARK_BOX.x} ${top} ${MARK_BOX.w} ${height}`}
      fill={color ?? 'currentColor'}
      aria-hidden
    >
      <path d={HEAD} fillRule="evenodd" />
      <path d={EARS} />
      <path d={STEM} />
      <circle
        className={cn(
          animated &&
            'origin-center animate-[disc-hop_2.4s_cubic-bezier(.5,0,.5,1)_infinite] [transform-box:fill-box] motion-reduce:animate-none',
        )}
        {...DOT}
      />
    </svg>
  )
}
