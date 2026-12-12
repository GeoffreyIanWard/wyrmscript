// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Entity, MapMark, MapPin, MapScale, MapShape, ProjectInfo } from '../src/shared/types'
import { useWyrm } from '../src/renderer/src/store'
import { api } from '../src/renderer/src/lib/api'
import { WorldMap } from '../src/renderer/src/components/WorldMap'
import {
  columnLetter,
  legendSwatch,
  mapPictureSvg,
  pictureFrame,
  referenceGrid,
  referenceOf,
  REF_LONG
} from '../src/renderer/src/lib/mapPicture'
import type { MapPictureInput } from '../src/renderer/src/lib/mapPicture'
import {
  DEFAULT_MAP_PRINT_OPTIONS,
  fileUnder,
  legendOf,
  letterScaleFor,
  mapHeightOnPage,
  mapIndex,
  mapPrintHtml
} from '../src/renderer/src/lib/mapPrint'
import { labelAnchor, STAMP_ART } from '../src/renderer/src/lib/mapMarks'

/**
 * F-52: a map printed on its own — headed with its name, the picture the
 * book uses, a legend of what is drawn on it, and an index of every name
 * with the square it is in, the squares lettered and numbered round the
 * map's border.
 */

const at = '2026-01-01T00:00:00.000Z'
const shape = (
  id: string,
  kind: MapShape['kind'],
  points: MapShape['points'],
  name?: string
): MapShape => ({ id, kind, points, ...(name ? { name } : {}), created: at, modified: at })
const mark = (
  id: string,
  kind: MapMark['kind'],
  x: number,
  y: number,
  extra: Partial<MapMark> = {}
): MapMark => ({ id, kind, x, y, created: at, modified: at, ...extra })
const pin = (
  id: string,
  entityId: string,
  x: number,
  y: number,
  extra: Partial<MapPin> = {}
): MapPin => ({ id, entityId, x, y, created: at, modified: at, ...extra })

const square = (x: number, y: number, w: number, h: number): MapShape['points'] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
]

const valdor = shape('s1', 'land', square(100, 100, 1600, 600), 'Valdor')

function input(extra: Partial<MapPictureInput> = {}): MapPictureInput {
  return {
    mapBounds: { x: 0, y: 0, width: 2400, height: 1600 },
    shapes: [valdor],
    marks: [],
    pins: [],
    nameOf: () => '',
    ...extra
  }
}

const scale: MapScale = {
  pixels: 100,
  distance: 20,
  unit: 'miles',
  perDay: { foot: 20, horse: 40, ship: 100 }
}

const parse = (svg: string): Document => new DOMParser().parseFromString(svg, 'image/svg+xml')
const page = (html: string): Document => new DOMParser().parseFromString(html, 'text/html')
/** The SVG behind an <img> on the page. */
const svgOf = (img: Element): string => {
  const b64 = img.getAttribute('src')!.replace(/^data:image\/svg\+xml;base64,/, '')
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
}

describe('the squares', () => {
  it('cut the long side into eight and the short side into near squares', () => {
    expect(referenceGrid({ x: 0, y: 0, width: 1600, height: 1000 })).toMatchObject({
      cols: REF_LONG,
      rows: 5
    })
    expect(referenceGrid({ x: 0, y: 0, width: 600, height: 1200 })).toMatchObject({
      cols: 4,
      rows: REF_LONG
    })
    expect(referenceGrid({ x: 0, y: 0, width: 900, height: 900 })).toMatchObject({
      cols: 8,
      rows: 8
    })
    // Never one row: a strip of a map is still two squares deep.
    expect(referenceGrid({ x: 0, y: 0, width: 4000, height: 200 }).rows).toBe(2)
    expect(referenceGrid({ x: 0, y: 0, width: 200, height: 4000 }).cols).toBe(2)
  })

  it('name the square a point is in, from the frame’s corner, whatever the origin', () => {
    const grid = referenceGrid({ x: -400, y: -200, width: 1600, height: 1000 })
    // Squares of 200 across and 200 down.
    expect(referenceOf(grid, { x: -400, y: -200 })).toBe('A1')
    expect(referenceOf(grid, { x: -201, y: -1 })).toBe('A1')
    expect(referenceOf(grid, { x: -200, y: 0 })).toBe('B2')
    expect(referenceOf(grid, { x: 1199, y: 799 })).toBe('H5')
    // The far edge is the last square, and outside, the nearest.
    expect(referenceOf(grid, { x: 1200, y: 800 })).toBe('H5')
    expect(referenceOf(grid, { x: -900, y: 5000 })).toBe('A5')
    expect(columnLetter(0) + columnLetter(7)).toBe('AH')
  })
})

describe('the picture, for print', () => {
  it('is drawn as it always was without the print options', () => {
    const base = { grid: true, trim: true, scaleBar: true }
    const plain = mapPictureSvg(input({ scale }), base, 'x-').svg
    expect(
      mapPictureSvg(input({ scale }), { ...base, references: false, letterScale: 1 }, 'x-').svg
    ).toBe(plain)
  })

  it('letters every square round a wider border, and rules them faintly across', () => {
    const pic = mapPictureSvg(input(), {
      grid: false,
      trim: true,
      scaleBar: false,
      references: true
    })
    const doc = parse(pic.svg)
    const frame = pictureFrame(input(), true)
    const grid = referenceGrid(frame)
    // The border is wider, to carry them.
    expect(pic.width).toBe(frame.width + 44)
    const words = [...doc.querySelectorAll('text')].map((t) => t.textContent)
    for (let i = 0; i < grid.cols; i++)
      expect(words.filter((w) => w === columnLetter(i))).toHaveLength(2)
    for (let i = 0; i < grid.rows; i++)
      expect(words.filter((w) => w === String(i + 1))).toHaveLength(2)
    // A faint rule where each square meets the next, across the map.
    const rules = [...doc.querySelectorAll('path')].filter(
      (p) => p.getAttribute('stroke-dasharray') === '2 4'
    )
    expect(rules).toHaveLength(grid.cols - 1 + grid.rows - 1)
    // A's letter sits over the first square's middle.
    const a = [...doc.querySelectorAll('text')].find((t) => t.textContent === 'A')!
    expect(Number(a.getAttribute('x'))).toBeCloseTo(22 + frame.width / grid.cols / 2, 0)
  })

  it('letters names, places and the border larger when asked, and leaves room for them', () => {
    const named = input({
      pins: [pin('p1', 'e1', 900, 400)],
      nameOf: () => 'Harrowgate',
      scale
    })
    const big = mapPictureSvg(named, {
      grid: false,
      trim: true,
      scaleBar: true,
      references: true,
      letterScale: 2
    })
    const doc = parse(big.svg)
    const harrow = [...doc.querySelectorAll('text')].find((t) => t.textContent === 'Harrowgate')!
    expect(harrow.getAttribute('font-size')).toBe('20')
    expect(harrow.getAttribute('stroke-width')).toBe('6')
    expect(doc.querySelector('circle')!.getAttribute('r')).toBe('7')
    const a = [...doc.querySelectorAll('text')].find((t) => t.textContent === 'A')!
    expect(a.getAttribute('font-size')).toBe('22')
    const miles = [...doc.querySelectorAll('text')].find((t) => /miles/.test(t.textContent!))!
    expect(miles.getAttribute('font-size')).toBe('20')
    // Names twice the size need more room than at the map's own size.
    const wide = shape('s2', 'land', square(100, 100, 300, 200), 'The Very Long Name of a Place')
    const one = pictureFrame(input({ shapes: [wide] }), true)
    const two = pictureFrame(input({ shapes: [wide] }), true, 2)
    expect(two.width).toBeGreaterThan(one.width)
  })
})

describe('the legend', () => {
  it('explains only what this map draws, in the order it is drawn', () => {
    const legend = legendOf({
      shapes: [
        shape('r', 'river', square(0, 0, 10, 10)),
        valdor,
        shape('b', 'border', square(0, 0, 10, 10))
      ],
      marks: [
        mark('m1', 'castle', 0, 0),
        mark('m2', 'mountain', 0, 0),
        mark('m3', 'castle', 5, 5),
        mark('m4', 'label', 0, 0, { name: 'The Narrow Sea' })
      ],
      pins: [pin('p1', 'e1', 0, 0), pin('p2', 'e2', 0, 0, { stamp: 'city' })]
    })
    expect(legend.map((e) => e.label)).toEqual([
      'Land',
      'Sea',
      'River',
      'Border',
      'Place',
      // The palette's order, not the order they were stamped: and a place
      // drawn as a city is a city.
      'Mountain',
      'City',
      'Castle'
    ])
  })

  it('has no sea without land, no place without an unstamped one, nothing for a label', () => {
    expect(
      legendOf({
        shapes: [shape('a', 'area', square(0, 0, 10, 10))],
        marks: [mark('m', 'label', 0, 0, { name: 'Here' })],
        pins: [pin('p', 'e', 0, 0, { stamp: 'town' })]
      }).map((e) => e.label)
    ).toEqual(['Area', 'Town'])
    expect(legendOf({ shapes: [], marks: [], pins: [] })).toEqual([])
  })

  it('draws each symbol as the map does, each with patterns of its own', () => {
    const land = parse(legendSwatch({ kind: 'shape', shape: 'land' }, 'k0-'))
    expect(land.querySelector('pattern#k0-sea')).not.toBeNull()
    expect(land.querySelector('rect[fill="url(#k0-sea)"]')).not.toBeNull()
    // The coast's ripple under the land, as the picture draws it.
    expect(land.querySelector('path[stroke-width="12"]')).not.toBeNull()
    const area = legendSwatch({ kind: 'shape', shape: 'area' }, 'k1-')
    expect(area).toContain('fill="url(#k1-hatch)"')
    const road = parse(legendSwatch({ kind: 'shape', shape: 'road' }))
    // The casing, then the body; the pattern's own path is not drawn.
    const drawn = [...road.querySelectorAll('path')].filter((p) => !p.closest('defs'))
    expect(drawn.map((p) => p.getAttribute('stroke-width'))).toEqual(['6', '3'])
    const castle = legendSwatch({ kind: 'stamp', stamp: 'castle' })
    expect(castle).toContain(STAMP_ART.castle.lines)
    expect(parse(legendSwatch({ kind: 'place' })).querySelectorAll('circle')).toHaveLength(2)
    expect(legendSwatch({ kind: 'sea' })).toContain('fill="url(#sea)"')
  })
})

describe('the index', () => {
  const grid = referenceGrid({ x: 0, y: 0, width: 1600, height: 1000 })
  const map = input({
    shapes: [
      valdor,
      shape(
        'r',
        'river',
        [
          { x: 100, y: 900 },
          { x: 700, y: 900 }
        ],
        'River Wend'
      ),
      shape('u', 'road', square(0, 0, 10, 10))
    ],
    marks: [
      mark('m1', 'mountain', 1050, 250, { name: 'Ashfall' }),
      mark('m2', 'label', 1500, 150, { name: 'The Narrow Sea' }),
      mark('m3', 'forest', 10, 10)
    ],
    pins: [
      pin('p1', 'e1', 820, 350),
      pin('p2', 'e2', 1550, 650, { stamp: 'city' }),
      pin('p3', 'e3', 30, 30)
    ],
    nameOf: (id) => ({ e1: 'Harrowgate', e2: 'Port Cray' })[id] ?? ''
  })

  it('lists every name A to Z, with what it is and its square', () => {
    const index = mapIndex(map, grid, (id) => (id === 'e1' ? 'Valdor' : undefined))
    expect(index).toEqual([
      { name: 'Ashfall', what: 'mountain', ref: 'F2' },
      { name: 'Harrowgate', what: 'place', within: 'Valdor', ref: 'E2' },
      // Filed under N: "The" is not where a reader looks.
      { name: 'The Narrow Sea', what: undefined, ref: 'H1' },
      { name: 'Port Cray', what: 'city', within: undefined, ref: 'H4' },
      { name: 'River Wend', what: 'river', ref: referenceOf(grid, labelAnchor(map.shapes[1])) },
      { name: 'Valdor', what: 'land', ref: referenceOf(grid, labelAnchor(valdor)) }
    ])
  })

  it('files a name without its leading "The", but keeps it as written', () => {
    expect(fileUnder('  The Narrows')).toBe('Narrows')
    expect(fileUnder('Theodric')).toBe('Theodric')
    const two = mapIndex(
      input({
        shapes: [],
        marks: [
          mark('a', 'label', 0, 0, { name: 'the marches' }),
          mark('b', 'label', 0, 0, { name: 'Lowmere' })
        ]
      }),
      grid
    )
    expect(two.map((e) => e.name)).toEqual(['Lowmere', 'the marches'])
  })

  it('keeps a name twice when it is on the map twice, in order of what and where', () => {
    const twice = mapIndex(
      input({
        shapes: [],
        marks: [
          mark('a', 'tower', 1500, 900, { name: 'Ward' }),
          mark('b', 'castle', 100, 100, { name: 'Ward' }),
          mark('c', 'castle', 50, 50, { name: 'ward' })
        ]
      }),
      grid
    )
    expect(twice.map((e) => `${e.what} ${e.ref}`)).toEqual(['castle A1', 'castle A1', 'tower H5'])
  })
})

describe('the page', () => {
  const named = input({
    marks: [mark('m1', 'castle', 900, 300, { name: 'Harrow <Keep> & "Yard"' })],
    pins: [pin('p1', 'e1', 600, 400)],
    nameOf: () => 'Harrowgate',
    scale
  })
  const title = { book: 'The Wyrm of Winter', map: 'World & <Sea>' }

  it('heads the map with its name, then the map, the legend and the index', () => {
    const { html } = mapPrintHtml(named, DEFAULT_MAP_PRINT_OPTIONS, title, () => 'Valdor')
    const doc = page(html)
    expect(doc.querySelector('.book')!.textContent).toBe('The Wyrm of Winter')
    expect(doc.querySelector('h1')!.textContent).toBe('World & <Sea>')
    expect(doc.title).toBe('World & <Sea>')
    const sections = [...doc.body.children].map((e) => e.className || e.tagName)
    expect(sections).toEqual(['HEADER', 'map', 'legend', 'index'])
    expect([...doc.querySelectorAll('.legend li')].map((li) => li.textContent)).toEqual([
      'Land',
      'Sea',
      'Place',
      'Castle'
    ])
    const rows = [...doc.querySelectorAll('.index li')]
    expect(rows.map((li) => li.querySelector('.name')!.textContent)).toEqual([
      'Harrow <Keep> & "Yard"',
      'Harrowgate, in Valdor',
      'Valdor'
    ])
    expect(rows.map((li) => li.querySelector('.what')!.textContent)).toEqual([
      'castle',
      'place',
      'land'
    ])
    for (const li of rows) expect(li.querySelector('.ref')!.textContent).toMatch(/^[A-H][1-8]$/)
    // Names are text, never markup.
    expect(html).not.toContain('<Keep>')
  })

  it('letters the squares round the map only when the index refers to them', () => {
    const withIndex = page(mapPrintHtml(named, DEFAULT_MAP_PRINT_OPTIONS, title).html)
    const svg = parse(svgOf(withIndex.querySelector('.map img')!))
    expect([...svg.querySelectorAll('text')].filter((t) => t.textContent === 'A')).toHaveLength(2)

    const without = page(
      mapPrintHtml(named, { ...DEFAULT_MAP_PRINT_OPTIONS, index: false }, title).html
    )
    expect(without.querySelector('.index')).toBeNull()
    const plain = parse(svgOf(without.querySelector('.map img')!))
    expect([...plain.querySelectorAll('text')].filter((t) => t.textContent === 'A')).toHaveLength(0)

    // Nothing named: no index, and nothing for squares to be lettered for.
    const bare = input({ shapes: [shape('s', 'land', square(100, 100, 1600, 600))] })
    const unnamed = page(mapPrintHtml(bare, DEFAULT_MAP_PRINT_OPTIONS, title).html)
    expect(unnamed.querySelector('.index')).toBeNull()
  })

  it('leaves the legend off when asked, or when nothing drawn has a symbol', () => {
    const off = page(
      mapPrintHtml(named, { ...DEFAULT_MAP_PRINT_OPTIONS, legend: false }, title).html
    )
    expect(off.querySelector('.legend')).toBeNull()
    const labelOnly = input({ shapes: [], marks: [mark('m', 'label', 10, 10, { name: 'Here' })] })
    expect(
      page(mapPrintHtml(labelOnly, DEFAULT_MAP_PRINT_OPTIONS, title).html).querySelector('.legend')
    ).toBeNull()
  })

  it('leaves the book’s line off when the book has no title', () => {
    const doc = page(
      mapPrintHtml(named, DEFAULT_MAP_PRINT_OPTIONS, { book: '', map: 'World' }).html
    )
    expect(doc.querySelector('.book')).toBeNull()
  })

  it('prints a wide map landscape and a tall one portrait, and says so on the page', () => {
    const wide = mapPrintHtml(named, DEFAULT_MAP_PRINT_OPTIONS, title)
    expect(wide.landscape).toBe(true)
    expect(wide.html).toContain('@page { size: landscape;')
    const tall = mapPrintHtml(
      input({ shapes: [shape('t', 'land', square(100, 100, 400, 1200))] }),
      DEFAULT_MAP_PRINT_OPTIONS,
      title
    )
    expect(tall.landscape).toBe(false)
    expect(tall.html).toContain('@page { size: portrait;')
    // Near square prints portrait: only a map clearly wider turns the page.
    const near = mapPrintHtml(
      input({ shapes: [shape('n', 'land', square(100, 100, 1100, 1000))] }),
      DEFAULT_MAP_PRINT_OPTIONS,
      title
    )
    expect(near.landscape).toBe(false)
  })

  it('fits the map and its legend on page one, the legend’s rows taken from the map', () => {
    expect(mapHeightOnPage(true, 0)).toBeGreaterThan(mapHeightOnPage(true, 5))
    expect(mapHeightOnPage(true, 5)).toBeGreaterThan(mapHeightOnPage(true, 6))
    expect(mapHeightOnPage(false, 4)).toBe(mapHeightOnPage(false, 1))
    expect(mapHeightOnPage(false, 4)).toBeGreaterThan(mapHeightOnPage(true, 4))
    // Never squeezed to nothing by a long legend.
    expect(mapHeightOnPage(true, 200)).toBe(3)
    const { html } = mapPrintHtml(named, DEFAULT_MAP_PRINT_OPTIONS, title)
    expect(html).toContain(`max-height: ${mapHeightOnPage(true, 4)}in;`)
    // The index's heading goes with its first names, not alone at a page's foot.
    expect(html).toContain('.index h2, .index .how { break-after: avoid; }')
  })

  it('letters a large map larger, so its names print at a readable size', () => {
    const big = { x: 0, y: 0, width: 2400, height: 1600 }
    // Shrunk to ten inches, a 10px name would be 4px: it is lettered 2.5 times.
    // (held here by the page's height, which is the tighter of the two).
    expect(letterScaleFor(big, true, 0)).toBeCloseTo(
      Math.max(2400 / 960, 1600 / (mapHeightOnPage(true, 0) * 96)),
      2
    )
    // Never smaller than the map's own, and never more than four times.
    expect(letterScaleFor({ x: 0, y: 0, width: 300, height: 200 }, true, 0)).toBe(1)
    expect(letterScaleFor({ x: 0, y: 0, width: 20000, height: 4000 }, true, 0)).toBe(4)
    // A tall map is held by the page's height.
    expect(letterScaleFor({ x: 0, y: 0, width: 600, height: 3000 }, false, 0)).toBeCloseTo(
      3000 / (mapHeightOnPage(false, 0) * 96),
      1
    )
    const doc = page(mapPrintHtml(named, DEFAULT_MAP_PRINT_OPTIONS, title).html)
    const svg = parse(svgOf(doc.querySelector('.map img')!))
    const harrow = [...svg.querySelectorAll('text')].find((t) => t.textContent === 'Harrowgate')!
    expect(Number(harrow.getAttribute('font-size'))).toBeGreaterThan(10)
  })

  it('refers each name to the square it is drawn in on the very picture printed', () => {
    const doc = page(mapPrintHtml(named, DEFAULT_MAP_PRINT_OPTIONS, title).html)
    const svg = parse(svgOf(doc.querySelector('.map img')!))
    const ref = [...doc.querySelectorAll('.index li')]
      .find((li) => li.textContent!.startsWith('Harrowgate'))!
      .querySelector('.ref')!.textContent!
    // The column's letter in the border sits over the place's ring.
    const ring = svg.querySelector('circle')!
    const col = [...svg.querySelectorAll('text')].filter((t) => t.textContent === ref[0])[0]
    const letters = [...svg.querySelectorAll('text')]
      .filter((t) => /^[A-H]$/.test(t.textContent!))
      .map((t) => Number(t.getAttribute('x')))
    const half = (letters.sort((a, b) => a - b)[2] - letters.sort((a, b) => a - b)[0]) / 2
    expect(Math.abs(Number(ring.getAttribute('cx')) - Number(col.getAttribute('x')))).toBeLessThan(
      half
    )
  })
})

/* ---------- the store ---------- */

const place = (id: string, name: string, parentId?: string): Entity =>
  ({
    id,
    type: 'world',
    name,
    aliases: [],
    body: '',
    ...(parentId ? { parentId } : {})
  }) as unknown as Entity

const REAL = (({ loadMapPins, loadMapShapes, loadMapMarks, printMap, flushSave }) => ({
  loadMapPins,
  loadMapShapes,
  loadMapMarks,
  printMap,
  flushSave
}))(useWyrm.getState())

function project(): ProjectInfo {
  return {
    path: '/demo',
    data: {
      version: 1,
      title: 'The Saltmarsh',
      binder: [],
      trash: [],
      maps: [{ id: 'port', name: 'Port Cray' }]
    }
  }
}

beforeEach(() => {
  window.dispatchEvent(new Event('blur'))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useWyrm.setState({
    ...REAL,
    project: null,
    mainView: { kind: 'doc' },
    viewHistory: [],
    mapPrintFor: null
  })
})

function onDisk(): void {
  vi.spyOn(api, 'listMapPins').mockResolvedValue([
    pin('p1', 'e1', 500, 500),
    pin('p2', 'gone', 520, 520),
    pin('p3', 'e2', 700, 300, { map: 'port' })
  ])
  vi.spyOn(api, 'listMapShapes').mockResolvedValue([valdor])
  vi.spyOn(api, 'listMapMarks').mockResolvedValue([])
  vi.spyOn(api, 'listEntities').mockResolvedValue([
    place('v', 'Valdor'),
    place('e1', 'Harrowgate', 'v'),
    place('e2', 'Quayside')
  ])
}

describe('printing from the store', () => {
  it('makes a save point, then prints the map read from disk, landscape when wide', async () => {
    onDisk()
    const commit = vi.spyOn(api, 'commit').mockResolvedValue(null as never)
    const printHtml = vi.spyOn(api, 'printHtml').mockResolvedValue(true)
    // The map has never been opened: the store's own copies are empty.
    useWyrm.setState({ project: project(), mapPins: [], mapShapes: [], mapMarks: [], entities: [] })
    expect(await useWyrm.getState().printMap(DEFAULT_MAP_PRINT_OPTIONS)).toBe(true)
    expect(commit).toHaveBeenCalledWith('/demo', 'Auto: before print')
    expect(commit.mock.invocationCallOrder[0]).toBeLessThan(printHtml.mock.invocationCallOrder[0])
    const [html, how] = printHtml.mock.calls[0]
    expect(how).toEqual({ landscape: true })
    const doc = page(html)
    expect(doc.querySelector('.book')!.textContent).toBe('The Saltmarsh')
    expect(doc.querySelector('h1')!.textContent).toBe('World')
    const rows = [...doc.querySelectorAll('.index li')].map((li) => li.textContent)
    // The place in its place; the one whose entry has gone left out; the
    // other map's place not on this one.
    expect(rows.some((r) => r!.startsWith('Harrowgate, in Valdor'))).toBe(true)
    expect(rows.some((r) => /gone|deleted|Quayside/.test(r!))).toBe(false)
  })

  it('prints the map it is asked for, under that map’s name', async () => {
    onDisk()
    vi.spyOn(api, 'commit').mockResolvedValue(null as never)
    const printHtml = vi.spyOn(api, 'printHtml').mockResolvedValue(false)
    useWyrm.setState({ project: project() })
    expect(await useWyrm.getState().printMap(DEFAULT_MAP_PRINT_OPTIONS, 'port')).toBe(false)
    const doc = page(printHtml.mock.calls[0][0])
    expect(doc.querySelector('h1')!.textContent).toBe('Port Cray')
    expect(doc.querySelector('.index')!.textContent).toContain('Quayside')
  })

  it('says why, and prints nothing, when nothing is drawn', async () => {
    vi.spyOn(api, 'listMapPins').mockResolvedValue([pin('p2', 'gone', 520, 520)])
    vi.spyOn(api, 'listMapShapes').mockResolvedValue([])
    vi.spyOn(api, 'listMapMarks').mockResolvedValue([])
    vi.spyOn(api, 'listEntities').mockResolvedValue([])
    const commit = vi.spyOn(api, 'commit')
    const printHtml = vi.spyOn(api, 'printHtml')
    useWyrm.setState({ project: project() })
    await expect(useWyrm.getState().printMap(DEFAULT_MAP_PRINT_OPTIONS)).rejects.toThrow(
      'Nothing is drawn on the map yet'
    )
    expect(commit).not.toHaveBeenCalled()
    expect(printHtml).not.toHaveBeenCalled()
  })

  it('opens Print on the map for the novel in front, and closes it as the map goes', () => {
    useWyrm.setState({ project: project(), mainView: { kind: 'doc' }, viewHistory: [] })
    useWyrm.getState().openMapPrint()
    expect(useWyrm.getState().mainView.kind).toBe('map')
    expect(useWyrm.getState().mapPrintFor).toBe('/demo')
    useWyrm.setState({ mainView: { kind: 'corkboard' } })
    expect(useWyrm.getState().mapPrintFor).toBeNull()
    // Nothing to print with no novel open.
    useWyrm.setState({ project: null })
    useWyrm.getState().openMapPrint()
    expect(useWyrm.getState().mapPrintFor).toBeNull()
  })
})

/* ---------- on the map ---------- */

async function renderMap(
  shapes: MapShape[] = [valdor],
  printMap = vi.fn(async () => true)
): Promise<typeof printMap> {
  useWyrm.setState({
    project: project(),
    entities: [],
    mapPins: [],
    mapShapes: shapes,
    mapMarks: [],
    mainView: { kind: 'map' },
    loadMapPins: vi.fn(async () => {}),
    loadMapShapes: vi.fn(async () => {}),
    loadMapMarks: vi.fn(async () => {}),
    printMap
  })
  await act(async () => {
    render(<WorldMap />)
  })
  return printMap
}

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1))
  })
}
const toggle = (): HTMLElement => screen.getByRole('button', { name: 'Print…' })
const openPrint = async (): Promise<void> => {
  await act(async () => {
    fireEvent.click(toggle())
  })
  await settle()
}
const panel = (): HTMLElement => screen.getByRole('dialog', { name: 'Print map' })
const printButton = (): HTMLElement => panel().querySelector('.btn.default') as HTMLElement

describe('Print on the map', () => {
  it('prints with the parts chosen, for the map in view, and says it went', async () => {
    const printMap = await renderMap()
    await openPrint()
    // The Print button has the keyboard: Return prints.
    expect(document.activeElement).toBe(printButton())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    // No scale yet: no scale bar to offer.
    expect(screen.queryByRole('checkbox', { name: 'The scale bar' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'A legend of what each symbol means' }))
    await act(async () => {
      fireEvent.click(printButton())
    })
    expect(printMap).toHaveBeenCalledWith(
      { legend: false, index: true, trim: true, scaleBar: false },
      'world'
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('.map-hint')!.textContent).toContain('Map sent to the printer.')
    await settle()
    expect(document.activeElement).toBe(toggle())
  })

  it('stays open when the print dialog is cancelled, and says what went wrong', async () => {
    const printMap = vi.fn(async () => false)
    await renderMap([valdor], printMap)
    await openPrint()
    await act(async () => {
      fireEvent.click(printButton())
    })
    expect(panel()).toBeTruthy()
    expect(printButton().textContent).toBe('Print')
    printMap.mockRejectedValueOnce(new Error('Printing needs the desktop app.'))
    await act(async () => {
      fireEvent.click(printButton())
    })
    expect(screen.getByRole('alert').textContent).toBe('Printing needs the desktop app.')
  })

  it('says why, rather than doing nothing, when nothing is drawn', async () => {
    const printMap = await renderMap([])
    await openPrint()
    await act(async () => {
      fireEvent.click(printButton())
    })
    expect(printMap).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('nothing to print')
  })

  it('closes on Esc without leaving the map, and gives focus back to its button', async () => {
    await renderMap()
    const back = vi.fn()
    window.addEventListener('keydown', back)
    await openPrint()
    await act(async () => {
      fireEvent.keyDown(printButton(), { key: 'Escape' })
      fireEvent.keyUp(document.body, { key: 'Escape' })
    })
    window.removeEventListener('keydown', back)
    expect(back).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(useWyrm.getState().mainView.kind).toBe('map')
    await settle()
    expect(document.activeElement).toBe(toggle())
  })

  it('is never open beside Export, and closes when a tool is chosen or the map is pressed', async () => {
    await renderMap()
    await openPrint()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Export…' }))
    })
    expect(screen.queryByRole('dialog', { name: 'Print map' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Export map image' })).toBeTruthy()
    await openPrint()
    expect(screen.queryByRole('dialog', { name: 'Export map image' })).toBeNull()
    expect(panel()).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Land' }))
    })
    expect(screen.queryByRole('dialog', { name: 'Print map' })).toBeNull()
    await openPrint()
    await act(async () => {
      fireEvent.pointerDown(document.querySelector('.map-scroll') ?? document.body)
    })
    expect(screen.queryByRole('dialog', { name: 'Print map' })).toBeNull()
    // Its own button toggles it shut.
    await openPrint()
    await act(async () => {
      fireEvent.pointerDown(toggle())
      fireEvent.click(toggle())
    })
    expect(screen.queryByRole('dialog', { name: 'Print map' })).toBeNull()
  })

  it('waits for the key that opened it to come up before giving Print the keyboard', async () => {
    await renderMap()
    // Return on File → Print Map…: still down as the panel comes up, it
    // would be handed to a button focused at once, and print.
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' })
      useWyrm.getState().openMapPrint()
    })
    await settle()
    expect(document.activeElement).not.toBe(printButton())
    await act(async () => {
      fireEvent.keyUp(window, { key: 'Enter', code: 'Enter' })
    })
    await settle()
    expect(document.activeElement).toBe(printButton())
  })

  it('keeps one panel open at a time, even before focus has moved into the new one', async () => {
    await renderMap()
    await act(async () => {
      useWyrm.setState({ project: { ...project(), data: { ...project().data, mapScale: scale } } })
    })
    // A key held: Print takes the keyboard only once it is up, so a panel
    // left open beside it would never hear a blur. The toolbar closes it.
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Shift', code: 'ShiftLeft' })
    })
    const open = (): string[] =>
      [...document.querySelectorAll('[role="dialog"]')].map((d) => d.getAttribute('aria-label')!)
    const click = async (el: Element): Promise<void> => {
      await act(async () => {
        fireEvent.click(el)
      })
      await settle()
    }
    await click(toggle())
    expect(open()).toEqual(['Print map'])
    await click(screen.getByRole('button', { name: 'Export…' }))
    expect(open()).toEqual(['Export map image'])
    await click(toggle())
    expect(open()).toEqual(['Print map'])
    await click(screen.getByRole('button', { name: 'Measure' }))
    expect(open()).toEqual([])
    await click(toggle())
    await click(document.querySelector('.map-scale-button')!)
    expect(open()).not.toContain('Print map')
    await click(toggle())
    expect(open()).toEqual(['Print map'])
    // From the scale bar too.
    await click(document.querySelector('.map-scale-bar')!)
    expect(open()).not.toContain('Print map')
    await act(async () => {
      fireEvent.keyUp(window, { key: 'Shift', code: 'ShiftLeft' })
    })
  })

  it('closes when focus goes elsewhere, but not when the window loses it to the print dialog', async () => {
    await renderMap()
    await openPrint()
    const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    await act(async () => {
      fireEvent.blur(printButton(), { relatedTarget: null })
    })
    away.mockRestore()
    expect(panel()).toBeTruthy()
    await act(async () => {
      fireEvent.blur(printButton(), { relatedTarget: screen.getByRole('button', { name: 'Land' }) })
    })
    expect(screen.queryByRole('dialog', { name: 'Print map' })).toBeNull()
  })

  it('opens from the store for this novel only', async () => {
    await renderMap()
    await act(async () => {
      useWyrm.setState({ mapPrintFor: '/another' })
    })
    expect(screen.queryByRole('dialog', { name: 'Print map' })).toBeNull()
    await act(async () => {
      useWyrm.getState().openMapPrint()
    })
    expect(panel()).toBeTruthy()
  })
})
