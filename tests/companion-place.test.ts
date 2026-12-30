import { describe, expect, it } from 'vitest'
import { COMPANION_MIN, placeCompanion } from '../src/main/wyrm/companion'

const LAPTOP = { x: 0, y: 25, width: 1440, height: 875 }
const DESK = { x: 1440, y: 0, width: 2560, height: 1400 }
const MAIN = { x: 80, y: 60, width: 1280, height: 800 }

describe('where the second window opens (F-54)', () => {
  it('fills the monitor the main window is not on', () => {
    expect(placeCompanion(MAIN, [LAPTOP, DESK])).toEqual(DESK)
    // And the other way round, with the main window out on the desk.
    expect(placeCompanion({ ...MAIN, x: 1600 }, [LAPTOP, DESK])).toEqual(LAPTOP)
  })

  it('goes back to where it was last left', () => {
    const left = { x: 1700, y: 200, width: 900, height: 700 }
    expect(placeCompanion(MAIN, [LAPTOP, DESK], left)).toEqual(left)
  })

  it('does not go back to a monitor that has been unplugged', () => {
    const left = { x: 1700, y: 200, width: 900, height: 700 }
    const at = placeCompanion(MAIN, [LAPTOP], left)
    expect(at.x).toBeGreaterThanOrEqual(LAPTOP.x)
    expect(at.x + at.width).toBeLessThanOrEqual(LAPTOP.x + LAPTOP.width)
  })

  it('does not go back to where its title bar cannot be reached', () => {
    const above = { x: 100, y: -300, width: 900, height: 700 }
    expect(placeCompanion(MAIN, [LAPTOP], above).y).toBeGreaterThanOrEqual(LAPTOP.y)
  })

  it('stays on the one monitor there is, beside the main window', () => {
    const at = placeCompanion(MAIN, [LAPTOP])
    expect(at).toEqual({ x: 120, y: 100, width: 1100, height: 760 })
    const small = { x: 0, y: 0, width: 1024, height: 700 }
    const fit = placeCompanion({ x: 0, y: 0, width: 1024, height: 700 }, [small])
    expect(fit.x + fit.width).toBeLessThanOrEqual(1024)
    expect(fit.y + fit.height).toBeLessThanOrEqual(700)
    expect(fit.width).toBeGreaterThanOrEqual(COMPANION_MIN.width)
  })
})
