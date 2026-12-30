import type { WindowGeometry } from '../../shared/types'

/**
 * F-54: where the second window opens. Pure, so it is tested without a second
 * monitor (`tests/companion-place.test.ts`).
 */

export const COMPANION_MIN = { width: 560, height: 420 }
const USUAL = { width: 1100, height: 760 }
/** How much of a remembered window must be on a monitor to be put back. */
const ENOUGH = { width: 200, height: 100 }

const overlap = (a: WindowGeometry, b: WindowGeometry): { width: number; height: number } => ({
  width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
  height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
})

/**
 * Where it was last left, if that is still on a monitor; otherwise filling the
 * monitor the main window is not on; with only one monitor, beside the main
 * window's top left corner, where both can be seen to be there.
 *
 * `monitors` are the usable areas (without the taskbar or menu bar).
 */
export function placeCompanion(
  main: WindowGeometry,
  monitors: WindowGeometry[],
  remembered?: WindowGeometry
): WindowGeometry {
  // The title bar has to be in reach, so it is the top edge that is asked
  // about: a window whose top is above every monitor cannot be moved back.
  if (
    remembered &&
    monitors.some((m) => {
      const on = overlap(remembered, m)
      return on.width >= ENOUGH.width && on.height >= ENOUGH.height && remembered.y >= m.y
    })
  )
    return remembered

  const area = (m: WindowGeometry): number => {
    const on = overlap(main, m)
    return Math.max(0, on.width) * Math.max(0, on.height)
  }
  const home = monitors.reduce<WindowGeometry | undefined>(
    (best, m) => (best && area(best) >= area(m) ? best : m),
    undefined
  )
  const other = monitors.find((m) => m !== home)
  if (other) return { x: other.x, y: other.y, width: other.width, height: other.height }
  if (!home) return { x: main.x + 40, y: main.y + 40, ...USUAL }
  const width = Math.min(USUAL.width, home.width)
  const height = Math.min(USUAL.height, home.height)
  return {
    x: Math.max(home.x, Math.min(main.x + 40, home.x + home.width - width)),
    y: Math.max(home.y, Math.min(main.y + 40, home.y + home.height - height)),
    width,
    height
  }
}
