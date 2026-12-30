import { useEffect } from 'react'
import type { FocusEvent, RefObject } from 'react'
import { useOwnDocument } from './ownWindow'

/**
 * A panel hung from the map's toolbar (Export…, Print…) closes as the stamp
 * palette does: on a press anywhere but in it or on its own button
 * (`toggle`, a selector), and on Tab or a click taking focus somewhere else
 * — but not on the window losing focus (a save or print dialog, ⌘Tab), which
 * leaves it where it was, nor by focus while it is busy. The press is heard
 * on the document; the blur handler returned goes on the panel.
 */
export function usePanelDismiss(
  root: RefObject<HTMLElement | null>,
  toggle: string,
  busy: boolean,
  onAway: () => void
): (e: FocusEvent<HTMLElement>) => void {
  const document = useOwnDocument()
  useEffect(() => {
    const away = (e: PointerEvent): void => {
      const t = e.target as Element
      if (root.current?.contains(t) || t.closest?.(toggle)) return
      onAway()
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [document, root, toggle, onAway])

  return (e) => {
    const to = e.relatedTarget as Element | null
    if (to && (root.current?.contains(to) || to.closest?.(toggle))) return
    if (!to && !document.hasFocus()) return
    if (!busy) onAway()
  }
}
