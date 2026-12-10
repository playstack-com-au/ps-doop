import * as React from 'react'

import { cn } from '@/lib/utils'
import { PlyMark } from '../Logo'

/** Playstack's name where a page names itself: the bare PLY mark in the text
 *  colour, used in headers, the auth card and the footer. The brand has no
 *  lockup of the mark beside words, so nothing is set next to it. */
function Wordmark({ size = 'md', className, ...props }: React.ComponentProps<'span'> & { size?: 'sm' | 'md' }) {
  return (
    <span data-slot="wordmark" className={cn('flex items-center', className)} {...props}>
      {/* at least 40px wide on screen (brand minimum): 18px tall is 56px wide */}
      <PlyMark height={size === 'sm' ? 18 : 22} />
    </span>
  )
}

export { Wordmark }
