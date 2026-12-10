import { cn } from '@/lib/utils'

/* Playstack's PLY mark (brand guide: Logo), the three letters as drawn on the
   24-unit stroke, 97.65 units tall. Copied from the brand's own SVG; never
   redrawn or set in type. */
const PLY_VIEWBOX = { w: 305.2942, h: 97.6471 }
const PLY_PATHS = [
  'M0 0L86.6587 0A10.9884 10.9884 0 0 1 97.6471 10.9884L97.6471 48.3352A10.9884 10.9884 0 0 1 86.6587 59.3235L24.9768 59.3235A0.9768 0.9768 0 0 0 24 60.3003L24 97.6471L0 97.6471ZM24.9768 21A0.9768 0.9768 0 0 0 24 21.9768L24 37.3468A0.9768 0.9768 0 0 0 24.9768 38.3235L72.6703 38.3235A0.9768 0.9768 0 0 0 73.6471 37.3468L73.6471 21.9768A0.9768 0.9768 0 0 0 72.6703 21Z',
  'M112.6471 0L136.6471 0L136.6471 75.6703A0.9768 0.9768 0 0 0 137.6239 76.6471L196.6471 76.6471L196.6471 97.6471L123.6355 97.6471A10.9884 10.9884 0 0 1 112.6471 86.6587Z',
  'M207.6471 0L231.6471 0L231.6471 37.3468A0.9768 0.9768 0 0 0 232.6239 38.3235L280.3174 38.3235A0.9768 0.9768 0 0 0 281.2942 37.3468L281.2942 0L305.2942 0L305.2942 48.3352A10.9884 10.9884 0 0 1 294.3058 59.3235L269.4474 59.3235A0.9768 0.9768 0 0 0 268.4706 60.3003L268.4706 97.6471L244.4706 97.6471L244.4706 60.3003A0.9768 0.9768 0 0 0 243.4939 59.3235L218.6355 59.3235A10.9884 10.9884 0 0 1 207.6471 48.3352Z',
]

/* the square: light PLY on black at 62% of the width, the brand's profile
   picture, so it reads the same as Playstack's own avatars */
const TILE = 200
const TILE_MARK_W = TILE * 0.62
const TILE_SCALE = TILE_MARK_W / PLY_VIEWBOX.w
const TILE_X = (TILE - TILE_MARK_W) / 2
const TILE_Y = (TILE - PLY_VIEWBOX.h * TILE_SCALE) / 2

/** Playstack's square: the PLY mark on its black tile, for the square slots
 *  (the rail's home button, the canvas bar, the desktop tab strip). The tile is
 *  part of the mark, so every call site gets the same lockup without having to
 *  supply its own background. */
export function Logo({ className = 'size-[30px]' }: { className?: string }) {
  return (
    <svg className={className} viewBox={`0 0 ${TILE} ${TILE}`} aria-hidden>
      <rect width={TILE} height={TILE} rx="48" fill="#0e0e0e" />
      <g fill="#f1f0ee" transform={`translate(${TILE_X},${TILE_Y}) scale(${TILE_SCALE})`}>
        {PLY_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  )
}

/** The bare PLY mark in the text colour (ink on paper, white on black, as the
 *  brand allows), sized by its height in px. Never set beside words: the brand
 *  has no lockup, so it stands alone wherever the name would go. */
export function PlyMark({ height = 18, className }: { height?: number; className?: string }) {
  return (
    <svg
      className={cn('block flex-none', className)}
      /* inline so Button's descendant-svg rule (16px unless a size- class) cannot override it */
      style={{ height, width: Math.round((height * PLY_VIEWBOX.w) / PLY_VIEWBOX.h) }}
      viewBox={`0 0 ${PLY_VIEWBOX.w} ${PLY_VIEWBOX.h}`}
      fill="currentColor"
      role="img"
      aria-label="Playstack"
    >
      {PLY_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}

/* the P: a stem from the top to the foot and a bowl closing on it two thirds down */
const P_GLYPH = 'M56 36 H108 A 42 42 0 0 1 108 120 H88 V164 H56 Z'
const DOT = { cx: 128, cy: 150, r: 14 }

/* the mark's own box, and the one the hop needs: 12 units of headroom above
   the stem so the resting layout already leaves room for the dot's arc */
const MARK_BOX = { x: 50, y: 32, w: 98, h: 137 }
const HOP_HEADROOM = 12

/** The agent's glyph, no tile: Playstack's P with its dot, set inline next to
 *  text (presence chips, cursor pills, activity rows). Inherits the
 *  text colour unless a fill is given. The viewBox crops to the mark itself
 *  so it sits on the text baseline like a letter.
 *
 *  `animated` makes the dot hop (the loading mark, as the home greeting wears
 *  it; still under reduced motion). `size` is the height in px, or `fill` to
 *  take the box a parent sizes, for a mark that changes size across
 *  breakpoints. */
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
      <g>
        <path d={P_GLYPH} />
        <circle
          className={cn(
            animated &&
              'origin-center animate-[disc-hop_2.4s_cubic-bezier(.5,0,.5,1)_infinite] [transform-box:fill-box] motion-reduce:animate-none',
          )}
          cx={DOT.cx}
          cy={DOT.cy}
          r={DOT.r}
        />
      </g>
    </svg>
  )
}
