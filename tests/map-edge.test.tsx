// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { MapBounds, MapShape, MapShapeKind, ProjectInfo } from '../src/shared/types'
import { useWyrm } from '../src/renderer/src/store'
import { WorldMap } from '../src/renderer/src/components/WorldMap'
import {
  coastFromLoop,
  coastOf,
  edgeAt,
  groundOf,
  inside,
  moveCoastPoint,
  nearestOnEdge,
  onEdge,
  outlineOf,
  smallerWay,
  snapToEdge,
  wayTo
} from '../src/renderer/src/lib/mapEdge'
import { grow } from '../src/renderer/src/lib/worldMap'
import {
  DEFAULT_PICTURE_OPTIONS,
  legendSwatch,
  lettering,
  mapPictureSvg,
  pictureFrame,
  type MapPictureInput
} from '../src/renderer/src/lib/mapPicture'
import { legendOf, mapIndex } from '../src/renderer/src/lib/mapPrint'
import { referenceGrid } from '../src/renderer/src/lib/mapPicture'

/**
 * Land and water that run off the map, and one lying on another: a coast is
 * drawn from edge to edge, and the side of it that is land is then chosen.
 */

const B: MapBounds = { x: 0, y: 0, width: 1000, height: 600 }
const pt = (x: number, y: number): { x: number; y: number } => ({ x, y })
/** A coast from the top of the map to the bottom. */
const COAST = [pt(400, 0), pt(450, 300), pt(380, 600)]

let made = 0
const shape = (
  kind: MapShapeKind,
  points: { x: number; y: number }[],
  extra: Partial<MapShape> = {}
): MapShape => {
  const at = new Date(Date.UTC(2026, 0, 1) + made++ * 1000).toISOString()
  return { id: `s${made}`, kind, points, created: at, modified: at, ...extra }
}
const box = (x: number, y: number, w: number, h = w): { x: number; y: number }[] => [
  pt(x, y),
  pt(x + w, y),
  pt(x + w, y + h),
  pt(x, y + h)
]

describe('the edge of the map', () => {
  it('catches a point near it on screen, at any zoom, and both sides at a corner', () => {
    expect(snapToEdge(B, pt(400, 9), 1)).toEqual(pt(400, 0))
    expect(snapToEdge(B, pt(400, 9), 2)).toEqual(pt(400, 9))
    expect(snapToEdge(B, pt(995, 590), 1)).toEqual(pt(1000, 600))
    expect(onEdge(B, pt(400, 0))).toBe(true)
    expect(onEdge(B, pt(400, 9))).toBe(false)
  })

  it('goes round the edge either way, taking in the side meant', () => {
    const east = outlineOf({ points: COAST, edge: edgeAt(B, 'anticlockwise') }, B)
    expect(east).toEqual([...COAST, pt(1000, 600), pt(1000, 0)])
    const west = outlineOf({ points: COAST, edge: edgeAt(B, 'clockwise') }, B)
    expect(west).toEqual([...COAST, pt(0, 600), pt(0, 0)])
    // Whichever way the coast was drawn.
    const up = [...COAST].reverse()
    expect(outlineOf({ points: up, edge: edgeAt(B, 'clockwise') }, B)).toEqual([
      ...up,
      pt(1000, 0),
      pt(1000, 600)
    ])
    expect(wayTo(COAST, B, pt(900, 300))).toBe('anticlockwise')
    expect(wayTo(COAST, B, pt(10, 10))).toBe('clockwise')
    expect(smallerWay(COAST, B)).toBe('clockwise')
  })

  it('takes a bay on one side, or everything else', () => {
    const bay = [pt(200, 0), pt(300, 200), pt(400, 0)]
    const small = outlineOf({ points: bay, edge: edgeAt(B, smallerWay(bay, B)) }, B)
    expect(small).toEqual(bay)
    const rest = outlineOf({ points: bay, edge: edgeAt(B, 'clockwise') }, B)
    expect(rest).toHaveLength(7)
    expect(inside(rest, pt(300, 100))).toBe(false)
    expect(inside(rest, pt(300, 400))).toBe(true)
  })

  it('still runs off the map once the map has grown, on every side', () => {
    const land = { points: COAST, edge: edgeAt(B, 'anticlockwise') }
    let b = B
    for (const side of ['north', 'south', 'east', 'west'] as const) b = grow(b, side, 100)
    expect(coastOf(land, b)).toEqual([pt(400, -100), ...COAST, pt(380, 700)])
    expect(outlineOf(land, b)).toEqual([
      pt(400, -100),
      ...COAST,
      pt(380, 700),
      pt(1100, 700),
      pt(1100, -100)
    ])
    expect(outlineOf({ points: box(0, 0, 9), edge: edgeAt(B, 'all') }, b)).toEqual(
      box(-100, -100, 1200, 800)
    )
  })

  it('is drawn past the edge, so no coast shows along it', () => {
    const drawn = outlineOf({ points: COAST, edge: edgeAt(B, 'anticlockwise') }, B, 40)
    expect(drawn).toEqual([...COAST, pt(380, 640), pt(1040, 640), pt(1040, -40), pt(400, -40)])
    // A shape that stays on the map is its own points.
    expect(outlineOf({ points: COAST }, B, 40)).toBe(COAST)
  })

  it('is not thrown by an extent that ends on half a pixel', () => {
    const half = { ...B, y: -12.5, height: 612.5 }
    const coast = [pt(400, Math.round(-12.5)), pt(380, 600)]
    const land = { points: coast, edge: edgeAt(half, 'anticlockwise') }
    expect(coastOf(land, half)).toEqual(coast)
    expect(outlineOf(land, half)).toHaveLength(4)
  })

  it('slides an end along the edge, never off it and never onto the other end', () => {
    expect(nearestOnEdge(B, pt(700, 40))).toEqual(pt(700, 0))
    expect(moveCoastPoint(COAST, 0, pt(700, 40), B)[0]).toEqual(pt(700, 0))
    expect(moveCoastPoint(COAST, 1, pt(700, 40), B)[1]).toEqual(pt(700, 40))
    expect(moveCoastPoint(COAST, 0, pt(380, 590), B)).toBe(COAST)
    // An end taken out: the one now last goes to the edge.
    const short = { points: COAST.slice(0, 2), edge: edgeAt(B, 'clockwise') }
    expect(onEdge(B, coastOf(short, B).at(-1)!)).toBe(true)
  })

  it('turns a loop drawn along the edge into a coast', () => {
    const loop = [pt(500, 300), pt(400, 0), pt(380, 600)]
    expect(coastFromLoop(loop, B)).toEqual([pt(380, 600), pt(500, 300), pt(400, 0)])
    // One point touching the edge is only a point.
    expect(coastFromLoop([pt(500, 300), pt(400, 0), pt(380, 500)], B)).toBeNull()
  })
})

describe('land and water, one on another', () => {
  const ids = (shapes: MapShape[]): string[] => groundOf(shapes, B).map((g) => g.shape.id)

  it('draws each over what was there, except round it', () => {
    const lake = shape('water', box(300, 200, 100))
    const land = shape('land', box(200, 100, 400))
    const island = shape('land', box(330, 230, 20))
    // The continent was drawn after the lake, and still goes under it.
    expect(ids([lake, land, island])).toEqual([land.id, lake.id, island.id])
    // However the files were read.
    expect(ids([island, lake, land])).toEqual([land.id, lake.id, island.id])
    // Not wholly round it: over it, as it was drawn.
    const across = shape('land', box(350, 100, 400))
    expect(ids([lake, across])).toEqual([lake.id, across.id])
  })

  it('puts all land under everything on the map, a lake at its edge included', () => {
    const lake = shape('water', [pt(0, 100), pt(100, 150), pt(0, 200)], {
      edge: edgeAt(B, 'anticlockwise')
    })
    const all = shape('land', box(0, 0, 9), { edge: edgeAt(B, 'all') })
    const ground = groundOf([lake, all], B)
    expect(ground.map((g) => g.shape.id)).toEqual([all.id, lake.id])
    expect(ground[1].within).toBeUndefined()
  })

  it('keeps water that crosses a coast to the land, and leaves a lake whole', () => {
    const land = shape('land', box(200, 100, 400))
    const bay = shape('water', box(150, 200, 100))
    const lake = shape('water', box(400, 200, 50))
    const alone = shape('water', box(800, 400, 50))
    const within = new Map(groundOf([land, bay, lake, alone], B).map((g) => [g.shape.id, g.within]))
    expect(within.get(bay.id)?.map((l) => l.id)).toEqual([land.id])
    expect(within.get(lake.id)).toBeUndefined()
    expect(within.get(alone.id)).toBeUndefined()
  })
})

/* ---------- drawing them ---------- */

const REAL = (({ createMapShape, updateMapShapeAt, loadMapShapes, loadMapPins }) => ({
  createMapShape,
  updateMapShapeAt,
  loadMapShapes,
  loadMapPins
}))(useWyrm.getState())

const createMapShape = vi.fn(async (): Promise<MapShape | null> => null)
const updateMapShapeAt = vi.fn(async () => {})

async function renderMap(shapes: MapShape[] = [], mapBounds: MapBounds = B): Promise<void> {
  const project: ProjectInfo = {
    path: '/demo',
    data: { version: 1, title: 'T', binder: [], trash: [], mapBounds }
  }
  useWyrm.setState({
    project,
    entities: [],
    mapPins: [],
    mapShapes: [],
    mapMarks: [],
    mainView: { kind: 'map' },
    loadMapPins: vi.fn(async () => {}),
    loadMapShapes: vi.fn(async () => useWyrm.setState({ mapShapes: shapes })),
    createMapShape,
    updateMapShapeAt
  })
  await act(async () => {
    render(<WorldMap />)
  })
}

const sizer = (): Element => document.querySelector('.map-sizer')!
const scroll = (): HTMLElement => document.querySelector<HTMLElement>('.map-scroll')!
function pointer(el: Element, type: string, x: number, y: number): void {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  el.dispatchEvent(e)
}
const click = async (x: number, y: number, on: Element = sizer()): Promise<void> => {
  await act(async () => pointer(on, 'pointerdown', x, y))
  await act(async () => pointer(on, 'pointerup', x, y))
}
const move = async (x: number, y: number): Promise<void> => {
  await act(async () => pointer(sizer(), 'pointermove', x, y))
}
const press = async (name: string): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}
const key = async (k: string, mods: { altKey?: boolean } = {}): Promise<void> => {
  await act(async () => {
    fireEvent.keyDown(scroll(), { key: k, code: k, ...mods })
    fireEvent.keyUp(scroll(), { key: k, code: k, ...mods })
  })
}
const hint = (): string => document.querySelector('.map-hint')?.textContent ?? ''
const side = (): string | null | undefined =>
  document.querySelector('.map-draft.side')?.getAttribute('d')

afterEach(() => {
  cleanup()
  window.dispatchEvent(new Event('blur'))
  vi.clearAllMocks()
  vi.restoreAllMocks()
  useWyrm.setState({ ...REAL, project: null, mapShapes: [], mainView: { kind: 'doc' } })
})

describe('drawing land that runs off the map', () => {
  const coast = async (): Promise<void> => {
    await press('Land')
    await click(400, 5)
    await click(450, 300)
    await click(380, 596)
  }

  it('draws a coast from edge to edge, then asks which side is land', async () => {
    await renderMap()
    await coast()
    expect(createMapShape).not.toHaveBeenCalled()
    expect(hint()).toContain('Click the side that is land.')
    // The side under the pointer is shown as it would be.
    await move(900, 300)
    const east = side()
    expect(east).toContain('L 1040 640')
    await move(50, 300)
    expect(side()).not.toBe(east)
    await click(900, 300)
    expect(createMapShape).toHaveBeenCalledExactlyOnceWith(
      'land',
      COAST,
      edgeAt(B, 'anticlockwise')
    )
    expect(document.querySelector('.map-draft')).toBeNull()
  })

  it('takes a click on the desk past the map as a point on its edge', async () => {
    await renderMap()
    vi.spyOn(scroll(), 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(scroll(), 'clientHeight', 'get').mockReturnValue(800)
    await press('Land')
    await click(400, -15, scroll())
    await click(450, 300)
    await click(380, 640, scroll())
    expect(hint()).toContain('Click the side that is land.')
    await key('Enter')
    // Return keeps the side shown: the smaller, until the writer points.
    expect(createMapShape).toHaveBeenCalledWith('land', COAST, edgeAt(B, 'clockwise'))
  })

  it('does not take the desk for a point with any other tool, nor its scroll bar with this one', async () => {
    await renderMap()
    vi.spyOn(scroll(), 'clientWidth', 'get').mockReturnValue(1200)
    vi.spyOn(scroll(), 'clientHeight', 'get').mockReturnValue(800)
    await press('Road')
    await click(400, -15, scroll())
    expect(document.querySelector('.map-draft')).toBeNull()
    await press('Land')
    await click(1205, 100, scroll())
    expect(document.querySelector('.map-draft')).toBeNull()
  })

  it('does not choose a side with the second click of a double-click', async () => {
    await renderMap()
    await coast()
    await click(380, 596)
    expect(createMapShape).not.toHaveBeenCalled()
    expect(hint()).toContain('Click the side that is land.')
  })

  it('goes back to drawing on Backspace, and drops it all on Esc', async () => {
    await renderMap()
    await coast()
    await key('Backspace')
    expect(side()).toBeUndefined()
    expect(document.querySelector('.map-draft')!.getAttribute('d')).toBe('M 400 0 L 450 300')
    await click(380, 600)
    await key('Escape')
    expect(document.querySelector('.map-draft')).toBeNull()
    expect(createMapShape).not.toHaveBeenCalled()
  })

  it('works for a loop that goes off the map and comes back on', async () => {
    await renderMap()
    await press('Water')
    await click(500, 200)
    await click(400, 3)
    expect(hint()).toContain('Click where it comes back onto the map')
    // Along the edge, then back: no line is drawn along it.
    await click(998, 300)
    await click(700, 597)
    expect(document.querySelector('.map-draft')!.getAttribute('d')).toBe(
      'M 500 200 L 400 0 M 700 600 L 700 600'
    )
    await click(650, 400)
    await click(502, 203)
    expect(hint()).toContain('Click the side that is water.')
    await click(900, 300)
    expect(createMapShape).toHaveBeenCalledWith(
      'water',
      [pt(700, 600), pt(650, 400), pt(500, 200), pt(400, 0)],
      edgeAt(B, 'clockwise')
    )
  })

  it('says so when an outline would run off the map twice', async () => {
    await renderMap()
    await press('Land')
    await click(500, 300)
    await click(400, 0)
    await click(600, 0)
    await click(700, 300)
    await click(700, 600)
    await click(600, 600)
    expect(hint()).toContain('only once')
  })

  it('moves the start, rather than draw nothing, for a second click along the same edge', async () => {
    await renderMap()
    await press('Land')
    await click(400, 0)
    await click(600, 0)
    expect(side()).toBeUndefined()
    await click(600, 600)
    await click(900, 300)
    expect(createMapShape).toHaveBeenCalledWith(
      'land',
      [pt(600, 0), pt(600, 600)],
      edgeAt(B, 'anticlockwise')
    )
  })

  it('chooses the side from the keyboard', async () => {
    await renderMap()
    await press('Land')
    // The cursor starts in the corner: along the top, then down across.
    for (let i = 0; i < 5; i++) await key('ArrowRight', { altKey: true })
    await key(' ')
    for (let i = 0; i < 5; i++) await key('ArrowLeft', { altKey: true })
    for (let i = 0; i < 5; i++) await key('ArrowDown', { altKey: true })
    await key(' ')
    expect(hint()).toContain('Click the side that is land.')
    for (let i = 0; i < 9; i++) await key('ArrowRight', { altKey: true })
    await key(' ')
    expect(createMapShape).toHaveBeenCalledWith(
      'land',
      [pt(40, 0), pt(0, 40)],
      edgeAt(B, 'anticlockwise')
    )
  })

  it('leaves a coast that stays on the map as it always was', async () => {
    await renderMap()
    await press('Land')
    for (const p of box(100, 100, 200)) await click(p.x, p.y)
    await click(103, 102)
    expect(createMapShape).toHaveBeenCalledWith('land', box(100, 100, 200))
  })

  it('finishes on a double-click', async () => {
    await renderMap()
    await press('River')
    await click(100, 100)
    await click(300, 200)
    await click(300, 200)
    await act(async () => {
      fireEvent.doubleClick(sizer())
    })
    expect(createMapShape).toHaveBeenCalledWith('river', [pt(100, 100), pt(300, 200)])
  })

  it('makes the whole map land, once', async () => {
    createMapShape.mockImplementationOnce(async () => {
      const all = shape('land', box(0, 0, 1000, 600), { edge: edgeAt(B, 'all') })
      useWyrm.setState({ mapShapes: [all] })
      return all
    })
    await renderMap()
    await press('Land')
    await press('All Land')
    expect(createMapShape).toHaveBeenCalledWith('land', box(0, 0, 1000, 600), edgeAt(B, 'all'))
    expect(hint()).toContain('The whole map is land.')
    await press('All Land')
    expect(createMapShape).toHaveBeenCalledTimes(1)
    expect(hint()).toBe('The whole map is land already.')
  })
})

describe('changing one with the hand', () => {
  const land = (): MapShape => shape('land', COAST, { edge: edgeAt(B, 'anticlockwise') })
  const choose = async (id: string): Promise<void> =>
    click(5, 5, document.querySelector(`[data-shape="${id}"] .map-shape-body`)!)

  it('has handles on the coast only, whose ends slide along the edge', async () => {
    const it = land()
    await renderMap([it])
    await choose(it.id)
    const corners = document.querySelectorAll('.map-handle.corner')
    expect(corners).toHaveLength(3)
    expect(document.querySelectorAll('.map-handle.middle')).toHaveLength(2)
    await act(async () => pointer(corners[0], 'pointerdown', 400, 0))
    await act(async () => pointer(document.body, 'pointermove', 500, 60))
    await act(async () => pointer(document.body, 'pointerup', 500, 60))
    expect(updateMapShapeAt).toHaveBeenCalledWith(
      '/demo',
      it.id,
      [pt(500, 0), COAST[1], COAST[2]],
      it.edge
    )
  })

  it('is kept against the map as it is now when changed after the map has grown', async () => {
    const it = land()
    const grown = grow(B, 'north', 100)
    await renderMap([it], grown)
    await choose(it.id)
    expect(document.querySelectorAll('.map-handle.corner')).toHaveLength(4)
    await press('Other Side')
    expect(updateMapShapeAt).toHaveBeenCalledWith(
      '/demo',
      it.id,
      [pt(400, -100), ...COAST],
      edgeAt(grown, 'clockwise')
    )
  })

  it('gives the whole map no corners to drag, and no other side', async () => {
    const all = shape('land', box(0, 0, 9), { edge: edgeAt(B, 'all') })
    await renderMap([all])
    await choose(all.id)
    expect(hint()).toContain('The whole map.')
    expect(document.querySelector('.map-handle')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Other Side' })).toBeNull()
  })

  it('draws a bay only on the land — but whole while it is chosen', async () => {
    const shore = land()
    const bay = shape('water', box(350, 200, 200))
    await renderMap([shore, bay])
    const group = (): Element => document.querySelector(`[data-shape="${bay.id}"]`)!
    expect(group().getAttribute('mask')).toBe(`url(#map-land-${bay.id})`)
    await choose(bay.id)
    expect(group().getAttribute('mask')).toBeNull()
  })
})

describe('in the picture and on paper', () => {
  const input = (shapes: MapShape[]): MapPictureInput => ({
    mapBounds: B,
    shapes,
    marks: [],
    pins: [],
    nameOf: () => ''
  })

  it('shows land that runs off the map all the way to its edge, named in its middle', () => {
    const land = shape('land', COAST, { edge: edgeAt(B, 'anticlockwise'), name: 'Vast' })
    const frame = pictureFrame(input([land]), true)
    expect([frame.x + frame.width, frame.y, frame.height]).toEqual([1000, 0, 600])
    expect(frame.x).toBeGreaterThan(200)
    const [name] = lettering(input([land]))
    expect(name.at.x).toBeGreaterThan(650)
    // Its square in the index is where the name is, not where the coast is.
    const [entry] = mapIndex(input([land]), referenceGrid(B))
    expect(entry.ref).toMatch(/^F/)
    // Drawn past the frame, which cuts off the line along the edge.
    const { svg, width } = mapPictureSvg(input([land]), { ...DEFAULT_PICTURE_OPTIONS, trim: false })
    const xs = [...svg.matchAll(/L (-?\d+) /g)].map((m) => Number(m[1]))
    expect(Math.max(...xs)).toBeGreaterThan(width)
  })

  it('draws a lake over the land and an island over the lake, and a bay through a mask', () => {
    const lake = shape('water', box(600, 200, 100))
    const land = shape('land', COAST, { edge: edgeAt(B, 'anticlockwise') })
    const bay = shape('water', box(350, 200, 200))
    const { svg } = mapPictureSvg(input([lake, land, bay]), DEFAULT_PICTURE_OPTIONS, 'p-')
    expect(svg.indexOf('fill="url(#p-water)"')).toBeGreaterThan(
      svg.indexOf('stroke-dasharray="1 3"')
    )
    expect(svg.match(/<mask /g)).toHaveLength(1)
    // Named, not #fff: the corkboard repaints that in the palette's paper.
    expect(svg).toMatch(/<mask [^>]*><path [^>]*fill="white"/)
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
    expect(doc.querySelector('parsererror')).toBeNull()
    const ids = [...doc.querySelectorAll('[id]')].map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(id)
  })

  it('explains water in the legend, and no sea where the whole map is land', () => {
    const all = shape('land', box(0, 0, 9), { edge: edgeAt(B, 'all') })
    const lake = shape('water', box(600, 200, 100))
    expect(legendOf(input([all, lake])).map((e) => e.label)).toEqual(['Land', 'Water'])
    const swatch = legendSwatch({ kind: 'shape', shape: 'water' }, 'k-')
    for (const [, id] of swatch.matchAll(/url\(#([^)]+)\)/g)) expect(swatch).toContain(`id="${id}"`)
  })
})
