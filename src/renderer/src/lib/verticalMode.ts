/**
 * Vertical Mode (F-55): the app laid out for a tall screen, with the paper
 * taking the window and everything else in a deck beneath it.
 */

/**
 * ⌥⌘V, or Ctrl+Alt+V off the Mac. By `code`, since Option changes what the
 * key types. Not AltGr, which Windows reports as Ctrl+Alt: on some keyboards
 * AltGr+V types a character.
 */
export function isVerticalModeKey(e: KeyboardEvent): boolean {
  return (
    (e.metaKey || e.ctrlKey) &&
    e.altKey &&
    !e.shiftKey &&
    e.code === 'KeyV' &&
    !e.getModifierState('AltGraph')
  )
}

/** The columns the carriage scale marks: every fifth, up to the last that
 *  fits on a line. */
export function carriageMarks(columns: number): number[] {
  const marks: number[] = []
  for (let n = 0; n <= columns; n += 5) marks.push(n)
  return marks
}

/**
 * Where a menu opened by a right click goes. Downwards from the pointer as
 * usual; in the lower half of the window it opens upwards instead, because
 * the binder is down there in Vertical Mode and the menu ran off the screen.
 */
export function menuPlace(
  at: { x: number; y: number },
  viewportHeight: number
): { left: number; top: number | 'auto'; bottom?: number } {
  return at.y > viewportHeight / 2
    ? // `auto` said out loud: a dropdown's own rule is `top: 100%`, which would
      // hold it open at no height.
      { left: at.x, top: 'auto', bottom: viewportHeight - at.y }
    : { left: at.x, top: at.y }
}
