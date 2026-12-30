/**
 * Waiting for the keyboard to let go.
 *
 * Moving focus onto a button while the key that caused the move is still
 * down lets Chromium deliver that same Return or Space to the new button:
 * the Return that made a card on the corkboard opened it the moment it had
 * focus. Anything that hands focus to a button after a keypress goes
 * through `afterKeysUp`.
 */

/** Keys held right now, for `afterKeysUp`. One listener for the app's life:
 *  cheap, and a component-scoped one would miss a key pressed before it
 *  mounted — exactly the Return that opened what is now closing. */
const keysDown = new Set<string>()
/** Called on every key let go, in either window. */
const waiting = new Set<() => void>()

/** Listens for keys in a window: the app's own, and the second one while it
 *  is open (F-54), whose keys never reach the first. Returns the way out. */
export function trackKeys(win: Window): () => void {
  const down = (e: KeyboardEvent): void => void keysDown.add(e.code)
  const up = (e: KeyboardEvent): void => {
    keysDown.delete(e.code)
    for (const check of [...waiting]) check()
  }
  const blur = (): void => keysDown.clear()
  win.addEventListener('keydown', down, true)
  win.addEventListener('keyup', up, true)
  win.addEventListener('blur', blur)
  return () => {
    win.removeEventListener('keydown', down, true)
    win.removeEventListener('keyup', up, true)
    win.removeEventListener('blur', blur)
  }
}
if (typeof window !== 'undefined') trackKeys(window)

/** Runs `fn` once no key is held, and after the current event has finished. */
export function afterKeysUp(fn: () => void): void {
  if (keysDown.size === 0) {
    setTimeout(fn, 0)
    return
  }
  const onUp = (): void => {
    if (keysDown.size > 0) return
    waiting.delete(onUp)
    setTimeout(fn, 0)
  }
  waiting.add(onUp)
}

/**
 * ⌥⌘2, or Ctrl+Alt+2 off the Mac: the second window (F-54). By `code`, since
 * Option changes what the key types. Not AltGr, which Windows reports as
 * Ctrl+Alt: on a Spanish keyboard AltGr+2 is how "@" is typed.
 */
export function isSecondWindowKey(e: KeyboardEvent): boolean {
  return (
    (e.metaKey || e.ctrlKey) &&
    e.altKey &&
    !e.shiftKey &&
    e.code === 'Digit2' &&
    !e.getModifierState('AltGraph')
  )
}
