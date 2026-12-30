import { createContext, useContext } from 'react'
import { useWyrm } from '../store'
import type { MainView } from '../store'

/**
 * Which window a component is drawn in (F-54).
 *
 * The second window is drawn from this same page, so the global `document` is
 * always the *main* window's. A component that can be drawn in either must ask
 * for its own: a drag tracked on the main document hears nothing of a pointer
 * in the other window, and `document.activeElement` there is whatever the
 * writer left focused on the page. The house way is to shadow the globals at
 * the top of the component —
 *
 *     const document = useOwnDocument()
 *
 * — so that every line below, and every line added later, means the right one.
 * And never `instanceof Node` or `Element` on something from an event: each
 * window has its own classes, and an element of the other's is not one.
 */
export interface OwnWindow {
  document: Document
  /** Drawn in the second window. */
  companion: boolean
  /** A dialog drawn as the second window's view, filling it, not over it. */
  embedded: boolean
  /** Shows an entry's notes beside the view, in the second window. */
  openNotes?: (id: string) => void
}

export const OwnWindowContext = createContext<OwnWindow | null>(null)

export function useOwnDocument(): Document {
  return useContext(OwnWindowContext)?.document ?? document
}

export function useOwnWindow(): Window & typeof globalThis {
  return useOwnDocument().defaultView ?? window
}

export function useInCompanion(): boolean {
  return useContext(OwnWindowContext)?.companion ?? false
}

export function useEmbedded(): boolean {
  return useContext(OwnWindowContext)?.embedded ?? false
}

/**
 * Changes when documents have changed under a view that stays open beside the
 * page; always 0 in the main window, where a view and the page take turns and
 * each reads afresh as it opens.
 */
export function useDocsVersion(): number {
  const companion = useInCompanion()
  return useWyrm((s) => (companion ? s.docsVersion : 0))
}

/**
 * Opens a scene. From the second window it opens on the page in the main one,
 * which comes forward to be written in — and as an arrival, with nowhere for
 * Esc to go back to: the view it came from is still on the other screen.
 */
export function useOpenDoc(): (id: string, returnTo?: MainView) => Promise<void> {
  const companion = useInCompanion()
  const selectDoc = useWyrm((s) => s.selectDoc)
  if (!companion) return selectDoc
  return async (id) => {
    window.focus()
    await selectDoc(id)
  }
}

/**
 * Opens an entry: in place of the page in the main window, or, from the second
 * window, as notes beside the view there. The page the writer is in the middle
 * of is not taken away to answer a question asked on the other screen.
 */
export function useOpenEntity(): (id: string, from?: MainView) => void {
  const notes = useContext(OwnWindowContext)?.openNotes
  const showEntity = useWyrm((s) => s.showEntity)
  return notes ? (id) => notes(id) : showEntity
}

/** Opens a map, in the window the card for it is in. */
export function useOpenMap(): (id: string, from?: MainView) => void {
  const companion = useInCompanion()
  const showMapSheet = useWyrm((s) => s.showMapSheet)
  if (!companion) return showMapSheet
  return (id) => {
    useWyrm.getState().chooseMap(id)
    useWyrm.getState().openCompanion('map')
  }
}
