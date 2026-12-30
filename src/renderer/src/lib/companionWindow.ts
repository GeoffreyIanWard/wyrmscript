import { trackKeys } from './keys'

/**
 * F-54: the second window, for another monitor.
 *
 * It is a window this page opens and draws into (`components/Companion.tsx`
 * renders through a portal), not a second copy of the app: one store, one
 * editor, one queue of writes, whichever window the writer is in. A second
 * copy would hold its own version of every scene, and keeping two versions in
 * step is how one window's save writes over the other's. There is nothing
 * here to keep in step.
 *
 * What that costs: the second window has its own `document`, so anything drawn
 * in it must listen, focus and look things up there (`lib/ownWindow.ts`).
 *
 * In the desktop app main allows exactly this one window, by its name, and
 * decides where it goes (`main/wyrm/companion.ts`).
 */
import { COMPANION_FRAME } from '../../../shared/types'

let win: Window | null = null
let root: HTMLElement | null = null
let stop: (() => void) | null = null

/** The app's styles, in the second window: linked sheets by their full
 *  address, and (in development) the inline ones. */
function copyStyles(to: Document): void {
  to.head.querySelectorAll('link, style').forEach((el) => el.remove())
  for (const el of document.head.querySelectorAll('link[rel="stylesheet"], style')) {
    const copy = to.importNode(el, true)
    if (el instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = el.href
    to.head.append(copy)
  }
}

/**
 * Opens it, or brings it forward if it is open. `onClosed` runs if the writer
 * closes it by its own close button. False if it could not be opened (a
 * browser's pop-up blocker; never the desktop app).
 */
export function openCompanionWindow(onClosed: () => void): boolean {
  if (win && !win.closed) {
    win.focus()
    return true
  }
  const opened = window.open('', COMPANION_FRAME, 'popup,width=1100,height=760')
  if (!opened) return false
  const doc = opened.document
  doc.title = 'WyrmStar'
  doc.documentElement.lang = document.documentElement.lang
  copyStyles(doc)
  // Development swaps styles as they are edited.
  const observer = new MutationObserver(() => copyStyles(doc))
  observer.observe(document.head, { childList: true, subtree: true, characterData: true })
  root = doc.createElement('div')
  root.id = 'root'
  doc.body.replaceChildren(root)

  const untrack = trackKeys(opened)
  const closed = (): void => onClosed()
  // `beforeunload`, so what it shows is taken down, and saves as it goes
  // (the back of a card, a name being typed), while its page still exists.
  opened.addEventListener('beforeunload', closed)
  // The app reloading or closing takes it along: it would be left with
  // nothing behind it.
  const leave = (): void => opened.close()
  window.addEventListener('pagehide', leave)
  stop = () => {
    observer.disconnect()
    untrack()
    opened.removeEventListener('beforeunload', closed)
    window.removeEventListener('pagehide', leave)
  }
  win = opened
  return true
}

export function closeCompanionWindow(): void {
  const was = win
  stop?.()
  stop = null
  win = null
  root = null
  if (was && !was.closed) was.close()
}

export function focusCompanionWindow(): void {
  win?.focus()
}

/** Its title, in its frame and the taskbar. */
export function nameCompanionWindow(title: string): void {
  if (win) win.document.title = title
}

/** Where the second window's contents are drawn, while it is open. */
export function companionRoot(): HTMLElement | null {
  return root
}
