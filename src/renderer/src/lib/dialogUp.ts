/**
 * Is a window (a dialog, the Save To drawer, the command palette…) already up?
 *
 * One at a time (I-29): they all sit at the same height, so a second one was
 * drawn over or *under* the first depending only on where each comes in App.
 * The menu bar sits above them all and the shortcuts are heard everywhere, so
 * both ask here before opening another. A window that opens the next one
 * itself (the palette, New Project going on to Save To) does not ask.
 *
 * Asked of the page rather than a list of booleans, like Esc-as-back: every
 * dialog renders `.dialog-overlay`, so one added later is counted too. The
 * home screen renders one as well, but it is where things are opened *from*.
 */
export function dialogUp(): boolean {
  return document.querySelector('.dialog-overlay:not(.home-screen)') != null
}
