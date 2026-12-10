import { useLayoutEffect, useRef } from 'react'
import { motion } from 'framer-motion'

/** Use the wall at its actual scroll position for both sides of the opening shot. */
export function Curtain({
  snapshot,
  scroll,
}: {
  snapshot: HTMLElement
  scroll: number
}) {
  const frame = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = frame.current
    if (!el) return
    el.inert = true
    const panels = el.querySelectorAll<HTMLDivElement>('.curtain-copy')
    panels.forEach((node) => {
      const copy = snapshot.cloneNode(true) as HTMLElement
      copy.querySelector('.player-bar')?.remove()
      node.appendChild(copy)
    })
    return () => panels.forEach((node) => node.replaceChildren())
  }, [snapshot])
  return (
    <div className="curtain" ref={frame} aria-hidden="true">
      {[-1, 1].map((side) => (
        <motion.div
          className={'curtain-panel ' + (side < 0 ? 'left' : 'right')}
          key={side}
          initial={{ x: 0 }}
          animate={{ x: side * 103 + '%' }}
          transition={{ duration: 0.84, ease: [0.6, 0.035, 0.2, 1] }}
        >
          <div className="curtain-copy" style={{ top: -scroll }} />
          <motion.div
            className="curtain-shadow"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.78 }}
            transition={{ duration: 0.77, ease: [0.42, 0, 0.32, 1] }}
          />
        </motion.div>
      ))}
    </div>
  )
}
