import type {
  MapBounds,
  MapMark,
  MapPin,
  MapScale,
  MapShape,
  MapShapeKind,
  MapStampKind
} from '../../../shared/types'
import { markSizeOf } from '../../../shared/types'
import { formatDistance, scaleBar } from './mapScale'
import {
  isStamp,
  labelAnchor,
  STAMP_ART,
  STAMP_H,
  STAMP_SCALE,
  STAMP_W,
  stampNameAt
} from './mapMarks'
import { BEYOND, groundOf, outlineOf } from './mapEdge'
import { corners, DRAW_ORDER, pathFor } from './mapShapes'
import { boundsOf } from './worldMap'
import type { Point } from './worldMap'

/**
 * F-12: the map as a picture for the book — a standalone SVG in two inks,
 * black on white, whatever palette the app is in. Pure, like the rest of the
 * map's maths: everything the screen gets from CSS is written out here as
 * attributes, because a picture leaves the app and takes no stylesheet with
 * it. The screen's tools (handles, the cursor, a route) never appear.
 *
 * Names are set in a book serif rather than the chrome's bitmap face: an SVG
 * drawn as an image loads no web fonts, and a map at the front of a novel is
 * lettered like the novel.
 */

const INK = '#000'
const PAPER = '#fff'
const FONT = "Georgia, 'Times New Roman', serif"

/** Room left round what is drawn when the picture is trimmed to it. */
export const TRIM_MARGIN = 48

/** The border's width: a double rule, as an engraved map is framed. */
const FRAME = 10

/** The border's width when it carries the grid squares' letters and
 *  numbers (F-52): room for a line of lettering between the two rules. */
const REF_BAND = 22

export interface MapPictureInput {
  /** The map's stored extent (`ProjectData.mapBounds`). */
  mapBounds: MapBounds | undefined
  shapes: MapShape[]
  marks: MapMark[]
  pins: MapPin[]
  /** A place's name, by its entry's id. */
  nameOf: (entityId: string) => string
  scale?: MapScale
}

export interface MapPictureOptions {
  /** The surveyor's grid. */
  grid: boolean
  /** Only what is drawn, with a margin, rather than the whole extent. */
  trim: boolean
  /** The scale bar, when there is a scale. */
  scaleBar: boolean
  /** F-52: the squares a printed map's index refers to — lettered across the
   *  top and bottom of a wider border, numbered down both sides, and ruled
   *  faintly across the map (`referenceGrid`). */
  references?: boolean
  /** F-52: how many times larger the lettering, the places' rings, the
   *  border's letters and the scale bar's words are drawn than the map's own
   *  — a map shrunk to fit a page keeps names a reader can read. 1 unless
   *  printing. */
  letterScale?: number
}

export const DEFAULT_PICTURE_OPTIONS: MapPictureOptions = {
  grid: false,
  trim: true,
  scaleBar: true
}

export interface MapPicture {
  svg: string
  /** The picture's size in map pixels: what the SVG is drawn at. */
  width: number
  height: number
}

/**
 * Every point the map's contents reach: a pin's point; a stamp's whole box
 * and the name under it; a label's rough box; every point of every shape.
 * The map widens to take these in, and a trimmed picture is cut to them.
 */
export function drawnExtent(pins: MapPin[], shapes: MapShape[], marks: MapMark[]): Point[] {
  return [
    // A place drawn as a stamp is a box, like a stamp (below); a pin, its point.
    ...pins.flatMap((p) => {
      if (!p.stamp) return [p]
      const size = markSizeOf(p.size)
      const w = STAMP_W * size
      const h = STAMP_H * size
      return [
        { x: p.x - w / 2, y: p.y - h / 2 },
        { x: p.x + w / 2, y: p.y + h / 2 + 16 }
      ]
    }),
    ...shapes.flatMap((s) => s.points),
    // A stamp's whole drawing and the name under it, not just its centre:
    // an XL castle at the corner was otherwise half off the map.
    ...marks.flatMap((m) => {
      const size = markSizeOf(m.size)
      const w = (isStamp(m.kind) ? STAMP_W : 120) * size
      const h = (isStamp(m.kind) ? STAMP_H : 20) * size
      return [
        { x: m.x - w / 2, y: m.y - h / 2 },
        { x: m.x + w / 2, y: m.y + h / 2 + (isStamp(m.kind) && m.name ? 16 : 0) }
      ]
    })
  ]
}

/** Whether there is anything on the map to make a picture of. */
export function mapHasDrawing(input: Pick<MapPictureInput, 'shapes' | 'marks' | 'pins'>): boolean {
  return input.shapes.length + input.marks.length + input.pins.length > 0
}

/** A name on the map as the picture letters it, in map pixels; `at` is the
 *  middle of the line. */
export interface Lettering {
  at: Point
  words: string
  size: number
  italic?: boolean
  /** Letter-spacing, in pixels. */
  spacing?: number
}

/**
 * Every name the picture letters, and where — as the screen letters them:
 * land and areas in spaced capitals at their middle, a lake in italics at
 * its own; a river in italics above its water; roads, railways and borders small, above the line; a stamp's
 * name under it; a free label large, italic and widely spaced; a place's name
 * under its ring, or under its stamp. In drawing order: features, marks,
 * places. `s` is the picture's `letterScale`: every size and every gap
 * between a name and what it names grows with it.
 */
export function lettering(input: MapPictureInput, s = 1): Lettering[] {
  const out: Lettering[] = []
  const whole = wholeMap(input)
  for (const shape of input.shapes) {
    if (!shape.name) continue
    const at = shapeNameAt(shape, whole)
    if (shape.kind === 'land' || shape.kind === 'area')
      out.push({ at, words: shape.name.toUpperCase(), size: 11 * s, spacing: 2.2 * s })
    // Water is named in italics, as a river is, set in the middle of it.
    else if (shape.kind === 'water')
      out.push({ at, words: shape.name, size: 12 * s, italic: true, spacing: 1.2 * s })
    else if (shape.kind === 'river')
      out.push({
        at: { x: at.x, y: at.y - 11 * s },
        words: shape.name,
        size: 11 * s,
        italic: true
      })
    else out.push({ at: { x: at.x, y: at.y - 11 * s }, words: shape.name, size: 10 * s })
  }
  for (const mark of input.marks) {
    if (!mark.name) continue
    const size = markSizeOf(mark.size)
    if (isStamp(mark.kind)) {
      // The name's top sits under the stamp; the text is set by its middle.
      const n = stampNameAt(mark, size)
      out.push({ at: { x: n.x, y: n.y + 5 * s }, words: mark.name, size: 10 * s })
    } else {
      const fs = 14 * size * s
      out.push({
        at: mark,
        words: mark.name.toUpperCase(),
        size: fs,
        italic: true,
        spacing: fs * 0.35
      })
    }
  }
  for (const pin of input.pins) {
    const name = input.nameOf(pin.entityId)
    if (!name) continue
    const n = pin.stamp ? stampNameAt(pin, markSizeOf(pin.size)) : { x: pin.x, y: pin.y + 6 * s }
    out.push({ at: { x: n.x, y: n.y + 5 * s }, words: name, size: 10 * s })
  }
  return out
}

/**
 * About how wide a line of lettering is drawn: a serif's capitals run near
 * three-quarters of an em, its lower case near three-fifths, and spacing is
 * added after every letter. An estimate on the generous side — it decides how
 * much room a trimmed picture leaves, and too little cuts a name in half.
 */
export function letteringWidth(l: Lettering): number {
  const caps = l.words === l.words.toUpperCase()
  return l.words.length * (l.size * (caps ? 0.75 : 0.6) + (l.spacing ?? 0))
}

/** The map's whole extent: its stored one, and everything drawn on it. */
export function wholeMap(
  input: Pick<MapPictureInput, 'mapBounds' | 'pins' | 'shapes' | 'marks'>
): MapBounds {
  return boundsOf(input.mapBounds, drawnExtent(input.pins, input.shapes, input.marks))
}

/** Where a shape's name goes, on a map this size: in the middle of all of
 *  it that is on the map, where it runs off the edge. */
export function shapeNameAt(shape: MapShape, whole: MapBounds): Point {
  return labelAnchor({ kind: shape.kind, points: outlineOf(shape, whole) })
}

/** The corners of each name's box. */
function letteringExtent(input: MapPictureInput, s: number): Point[] {
  return lettering(input, s).flatMap((l) => {
    const w = letteringWidth(l) / 2
    const h = l.size / 2 + 2
    return [
      { x: l.at.x - w, y: l.at.y - h },
      { x: l.at.x + w, y: l.at.y + h }
    ]
  })
}

/**
 * The part of the map the picture shows, in map pixels: the whole extent, or
 * what is drawn — and every name lettered on it, whole — with a margin round
 * it, never more than the extent, so a trimmed picture of a full map is the
 * whole map. `letterScale` as the picture letters it: larger names need
 * more room.
 */
export function pictureFrame(input: MapPictureInput, trim: boolean, letterScale = 1): MapBounds {
  const drawn = drawnExtent(input.pins, input.shapes, input.marks)
  const whole = wholeMap(input)
  if (!trim || drawn.length === 0) return whole
  const points = [
    ...drawn,
    // Land that runs off the map is drawn all the way to its edge.
    ...input.shapes.flatMap((shape) => (shape.edge ? outlineOf(shape, whole) : [])),
    ...letteringExtent(input, letterScale)
  ]
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const x0 = Math.max(whole.x, Math.floor(Math.min(...xs) - TRIM_MARGIN))
  const y0 = Math.max(whole.y, Math.floor(Math.min(...ys) - TRIM_MARGIN))
  const x1 = Math.min(whole.x + whole.width, Math.ceil(Math.max(...xs) + TRIM_MARGIN))
  const y1 = Math.min(whole.y + whole.height, Math.ceil(Math.max(...ys) + TRIM_MARGIN))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** How many squares the long side of a printed map is cut into (F-52). */
export const REF_LONG = 8

/**
 * F-52: the squares a printed map's index refers to, over the picture's
 * frame in map pixels. The long side is cut into `REF_LONG`, and the short
 * side into as many as keep the squares near square — never fewer than two —
 * so a map is lettered the same way whatever its size.
 */
export interface ReferenceGrid {
  frame: MapBounds
  cols: number
  rows: number
}

export function referenceGrid(frame: MapBounds): ReferenceGrid {
  const wide = frame.width >= frame.height
  const cell = Math.max(frame.width, frame.height) / REF_LONG
  return {
    frame,
    cols: wide ? REF_LONG : Math.max(2, Math.round(frame.width / cell)),
    rows: wide ? Math.max(2, Math.round(frame.height / cell)) : REF_LONG
  }
}

/** A column's letter, as the border letters it: A, B, C… */
export const columnLetter = (i: number): string => String.fromCharCode(65 + i)

/**
 * The square a point on the map falls in, as the border names it: "C4". A
 * point on the far edge is in the last square, and one outside the frame in
 * the nearest, so every name the map letters has a square.
 */
export function referenceOf(grid: ReferenceGrid, p: Point): string {
  const { frame, cols, rows } = grid
  const col = Math.floor(((p.x - frame.x) / frame.width) * cols)
  const row = Math.floor(((p.y - frame.y) / frame.height) * rows)
  const c = Math.min(cols - 1, Math.max(0, col))
  const r = Math.min(rows - 1, Math.max(0, row))
  return `${columnLetter(c)}${r + 1}`
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** A number for an attribute, to a tenth. */
const n1 = (v: number): number => Math.round(v * 10) / 10

/** How each kind of shape is drawn: the screen's `.map-shape.<kind>` rules. */
const SHAPE_STYLE: Record<MapShapeKind, string> = {
  land: `fill="${PAPER}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"`,
  water: `fill="url(#WATER)" stroke="${INK}" stroke-width="2" stroke-linejoin="round"`,
  area: `fill="url(#HATCH)" stroke="${INK}" stroke-width="1.5" stroke-dasharray="6 3"`,
  border: `fill="none" stroke="${INK}" stroke-width="2" stroke-dasharray="12 4 2 4"`,
  river: `fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"`,
  road: `fill="none" stroke="${PAPER}" stroke-width="3" stroke-linejoin="round"`,
  rail: `fill="none" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"`,
  wall: `fill="none" stroke="${INK}" stroke-width="4" stroke-linejoin="miter"`
}

/**
 * A line of lettering: ink with a paper halo, so a name reads over hatching,
 * sea dots and roads alike — the screen's text-shadow, as a stroke drawn
 * under the fill.
 */
function text(
  at: Point,
  words: string,
  {
    size,
    italic = false,
    spacing = 0,
    halo = 3
  }: { size: number; italic?: boolean; spacing?: number; halo?: number }
): string {
  return (
    `<text x="${n1(at.x)}" y="${n1(at.y)}" font-family="${FONT}" font-size="${size}"` +
    `${italic ? ' font-style="italic"' : ''}${spacing ? ` letter-spacing="${n1(spacing)}"` : ''}` +
    ` text-anchor="middle" dominant-baseline="central" fill="${INK}" stroke="${PAPER}"` +
    ` stroke-width="${n1(halo)}" stroke-linejoin="round" paint-order="stroke">${escapeXml(words)}</text>`
  )
}

/** A road's casing: the ink drawn wide under its paper body. Every road's
 *  casing goes down before any road's body, or junctions close. */
function roadCasing(d: string): string {
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`
}

/** One shape as the screen draws it: the coast's ripple under land, the
 *  body, and a wall's battlements and towers or a railway's sleepers. */
function shapeParts(
  kind: MapShapeKind,
  points: Point[],
  origin: Point,
  ids: { hatch: string; water: string; shore: string; grid?: string }
): string[] {
  const parts: string[] = []
  const d = pathFor(kind, points, origin)
  // The coast's ripple: a dotted halo under the land, whose fill hides
  // the inner half, leaving hachures offshore.
  if (kind === 'land')
    parts.push(
      `<path d="${d}" fill="none" stroke="${INK}" stroke-width="12" stroke-dasharray="1 3" stroke-linecap="butt" stroke-linejoin="miter"/>`
    )
  parts.push(
    `<path d="${d}" ${SHAPE_STYLE[kind].replace('#HATCH', `#${ids.hatch}`).replace('#WATER', `#${ids.water}`)}/>`
  )
  // Water's hachures stand off its shore into the water, as a coast's do: the
  // same ticks, cut to the inside of it.
  if (kind === 'water') {
    if (ids.grid) parts.push(`<path d="${d}" fill="url(#${ids.grid})"/>`)
    parts.push(
      `<clipPath id="${ids.shore}"><path d="${d}"/></clipPath>`,
      `<path d="${d}" clip-path="url(#${ids.shore})" fill="none" stroke="${INK}" stroke-width="12" stroke-dasharray="1 3" stroke-linecap="butt" stroke-linejoin="miter"/>`
    )
  }
  // A wall's battlements and corner towers, as the screen draws them.
  if (kind === 'wall') {
    parts.push(
      `<path d="${d}" fill="none" stroke="${INK}" stroke-width="7" stroke-dasharray="2 5" stroke-linecap="butt" stroke-linejoin="miter"/>`
    )
    for (const p of corners(points))
      parts.push(
        `<rect x="${n1(p.x - origin.x - 4.5)}" y="${n1(p.y - origin.y - 4.5)}" width="9" height="9" fill="${PAPER}" stroke="${INK}" stroke-width="2"/>`
      )
  }
  if (kind === 'rail')
    parts.push(
      `<path d="${d}" fill="none" stroke="${INK}" stroke-width="7" stroke-dasharray="1.5 5" stroke-linecap="butt"/>`
    )
  return parts
}

/** A place with no stamp of its own: the engraver's ring-and-dot. */
function placeRing(at: Point, s = 1): string {
  return (
    `<circle cx="${n1(at.x)}" cy="${n1(at.y)}" r="${n1(3.5 * s)}" fill="${PAPER}" stroke="${INK}" stroke-width="${n1(1.2 * s)}"/>` +
    `<circle cx="${n1(at.x)}" cy="${n1(at.y)}" r="${n1(1.3 * s)}" fill="${INK}"/>`
  )
}

/** The sea's dots and the area's hatching, as patterns under these ids. */
function patterns(sea: string, hatch: string): string {
  return (
    `<pattern id="${sea}" width="6" height="6" patternUnits="userSpaceOnUse">` +
    `<rect x="0" y="0" width="1" height="1" fill="${INK}"/><rect x="3" y="3" width="1" height="1" fill="${INK}"/>` +
    `</pattern>` +
    `<pattern id="${hatch}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<path d="M 0 0 V 8" stroke="${INK}" stroke-width="1"/>` +
    `</pattern>`
  )
}

/** The water's fill: the sea's dots, on paper, since there is land under it. */
function waterPattern(id: string): string {
  return (
    `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse">` +
    `<rect width="6" height="6" fill="${PAPER}"/>` +
    `<rect x="0" y="0" width="1" height="1" fill="${INK}"/><rect x="3" y="3" width="1" height="1" fill="${INK}"/>` +
    `</pattern>`
  )
}

/** A stamp's art, centred on `at`. */
function stamp(kind: keyof typeof STAMP_ART, at: Point, size: number): string {
  const art = STAMP_ART[kind]
  const w = STAMP_W * size
  const h = STAMP_H * size
  return (
    `<g transform="translate(${n1(at.x - w / 2)} ${n1(at.y - h / 2)}) scale(${n1(STAMP_SCALE * size * 100) / 100})">` +
    (art.body
      ? `<path d="${art.body}" fill="${PAPER}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>`
      : '') +
    `<path d="${art.lines}" fill="none" stroke="${INK}" stroke-width="1" stroke-linecap="round"/>` +
    (art.solid ? `<path d="${art.solid}" fill="${INK}"/>` : '') +
    `</g>`
  )
}

/**
 * The map as a standalone SVG: the sea, the grid if asked for, every shape
 * in drawing order (all road casings before any road, or junctions close),
 * stamps, places, names, the scale bar, and a double-ruled border.
 */
export function mapPictureSvg(
  input: MapPictureInput,
  options: MapPictureOptions,
  /** Put before the patterns' ids: several pictures drawn into one page (the
   *  board's minimap cards) must not share ids, or one card's sea would be
   *  painted with another's pattern, and with none once that card goes. */
  idPrefix = ''
): MapPicture {
  const id = (name: string): string => `${idPrefix}${name}`
  const s = options.letterScale ?? 1
  const frame = pictureFrame(input, options.trim, s)
  // Drawn at the frame's size with a border round it — a wider one when it
  // carries the squares' letters and numbers.
  const band = options.references ? REF_BAND * s : FRAME
  const width = frame.width + band * 2
  const height = frame.height + band * 2
  const origin = { x: frame.x - band, y: frame.y - band }
  const parts: string[] = []

  // The grid lines fall where they fall on the map: every hundred map pixels.
  const gx = (((-origin.x % 100) + 100) % 100).toString()
  const gy = (((-origin.y % 100) + 100) % 100).toString()
  parts.push(
    `<defs>` +
      patterns(id('sea'), id('hatch')) +
      (input.shapes.some((s) => s.kind === 'water') ? waterPattern(id('water')) : '') +
      `<pattern id="${id('grid')}" width="100" height="100" patternUnits="userSpaceOnUse" x="${gx}" y="${gy}">` +
      `<path d="M 0 0 H 100 M 0 0 V 100" fill="none" stroke="${INK}" stroke-width="1" stroke-dasharray="1 5"/>` +
      `</pattern>` +
      `</defs>`
  )
  parts.push(`<rect width="${width}" height="${height}" fill="${PAPER}"/>`)
  parts.push(`<rect width="${width}" height="${height}" fill="url(#${id('sea')})"/>`)
  if (options.grid)
    parts.push(`<rect width="${width}" height="${height}" fill="url(#${id('grid')})"/>`)

  const whole = wholeMap(input)
  // Past the map's edge, so an outline that runs off it shows no line there.
  const outline = (shape: MapShape): Point[] => outlineOf(shape, whole, BEYOND)
  const idsFor = (n: number): Parameters<typeof shapeParts>[3] => ({
    hatch: id('hatch'),
    water: id('water'),
    shore: id(`shore-${n}`),
    ...(options.grid ? { grid: id('grid') } : {})
  })
  groundOf(input.shapes, whole).forEach(({ shape, within }, n) => {
    const drawn = shapeParts(shape.kind, outline(shape), origin, idsFor(n))
    if (!within) {
      parts.push(...drawn)
      return
    }
    // Water lying partly off the land is drawn only on it, and over its coast
    // and hachures: a bay opens onto the sea. The mask's white is a word, not
    // #fff, because the board repaints that in the palette's paper.
    const mask = id(`land-${n}`)
    parts.push(
      `<mask id="${mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">` +
        within
          .map(
            (land) =>
              `<path d="${pathFor('land', outline(land), origin)}" fill="white" stroke="white" stroke-width="12"/>`
          )
          .join('') +
        `</mask><g mask="url(#${mask})">${drawn.join('')}</g>`
    )
  })
  for (const kind of DRAW_ORDER) {
    if (kind === 'land' || kind === 'water') continue
    const ofKind = input.shapes.filter((s) => s.kind === kind)
    if (kind === 'road')
      for (const s of ofKind) parts.push(roadCasing(pathFor(kind, s.points, origin)))
    for (const s of ofKind) parts.push(...shapeParts(kind, outline(s), origin, idsFor(0)))
  }

  const shift = (p: Point): Point => ({ x: p.x - origin.x, y: p.y - origin.y })
  for (const mark of input.marks)
    if (isStamp(mark.kind)) parts.push(stamp(mark.kind, shift(mark), markSizeOf(mark.size)))

  // Places: a stamp where the writer drew one as a stamp; otherwise the
  // engraver's ring-and-dot.
  for (const pin of input.pins) {
    const at = shift(pin)
    if (pin.stamp) parts.push(stamp(pin.stamp, at, markSizeOf(pin.size)))
    else parts.push(placeRing(at, s))
  }

  // The squares' rules, faint, over everything drawn and under the names,
  // which their halo keeps readable across them.
  const grid = options.references ? referenceGrid(frame) : null
  if (grid) {
    const cw = frame.width / grid.cols
    const ch = frame.height / grid.rows
    const rule = `stroke="${INK}" stroke-width="0.6" stroke-dasharray="2 4"`
    for (let i = 1; i < grid.cols; i++)
      parts.push(
        `<path d="M ${n1(band + i * cw)} ${band} V ${height - band}" fill="none" ${rule}/>`
      )
    for (let i = 1; i < grid.rows; i++)
      parts.push(`<path d="M ${band} ${n1(band + i * ch)} H ${width - band}" fill="none" ${rule}/>`)
  }

  // Names over everything drawn, so no stamp or road covers one.
  for (const l of lettering(input, s)) parts.push(text(shift(l.at), l.words, { ...l, halo: 3 * s }))

  // The scale bar, in the corner, sized to fit the picture it sits in: a
  // small picture gets a shorter round length, and one too small for any
  // goes without rather than have the bar run off its edge.
  const room = width - band * 2 - 48
  const bar =
    options.scaleBar && input.scale && room >= 24
      ? [Math.min(120, room * 0.8), room * 0.5]
          .map((target) => scaleBar(input.scale!, 1, target))
          .find((b) => b.screen <= room)
      : undefined
  if (bar && input.scale) {
    const x = band + 16
    const y = height - band - 30 * s
    const half = bar.screen / 2
    parts.push(
      `<g>` +
        `<rect x="${x}" y="${n1(y - 2 * s)}" width="${n1(bar.screen) + 16}" height="${n1(30 * s)}" fill="${PAPER}"/>` +
        `<rect x="${x + 8}" y="${n1(y + 4 * s)}" width="${n1(half)}" height="${n1(4 * s)}" fill="${INK}" stroke="${INK}" stroke-width="1"/>` +
        `<rect x="${n1(x + 8 + half)}" y="${n1(y + 4 * s)}" width="${n1(half)}" height="${n1(4 * s)}" fill="${PAPER}" stroke="${INK}" stroke-width="1"/>` +
        text(
          { x: x + 8 + bar.screen / 2, y: y + 18 * s },
          formatDistance(bar.units, input.scale.unit),
          { size: 10 * s, halo: 3 * s }
        ) +
        `</g>`
    )
  }

  // The border: a heavy outer rule and a fine inner one, with paper between.
  parts.push(
    `<rect x="0" y="0" width="${width}" height="${band}" fill="${PAPER}"/>` +
      `<rect x="0" y="${height - band}" width="${width}" height="${band}" fill="${PAPER}"/>` +
      `<rect x="0" y="0" width="${band}" height="${height}" fill="${PAPER}"/>` +
      `<rect x="${width - band}" y="0" width="${band}" height="${height}" fill="${PAPER}"/>` +
      `<rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" fill="none" stroke="${INK}" stroke-width="3"/>` +
      `<rect x="${band - 0.5}" y="${band - 0.5}" width="${width - band * 2 + 1}" height="${height - band * 2 + 1}" fill="none" stroke="${INK}" stroke-width="1"/>`
  )

  // In the border, each square's letter above and below it and its number
  // either side, with a tick across the band where one square meets the next.
  if (grid) {
    const cw = frame.width / grid.cols
    const ch = frame.height / grid.rows
    const mid = band / 2 + s
    const ref = (at: Point, words: string): string =>
      `<text x="${n1(at.x)}" y="${n1(at.y)}" font-family="${FONT}" font-size="${n1(11 * s)}"` +
      ` text-anchor="middle" dominant-baseline="central" fill="${INK}">${words}</text>`
    const tick = (x1: number, y1: number, x2: number, y2: number): string =>
      `<path d="M ${n1(x1)} ${n1(y1)} L ${n1(x2)} ${n1(y2)}" stroke="${INK}" stroke-width="1"/>`
    for (let i = 0; i < grid.cols; i++) {
      const x = band + (i + 0.5) * cw
      parts.push(ref({ x, y: mid }, columnLetter(i)), ref({ x, y: height - mid }, columnLetter(i)))
      if (i > 0) {
        const at = band + i * cw
        parts.push(tick(at, 3 * s, at, band), tick(at, height - band, at, height - 3 * s))
      }
    }
    for (let i = 0; i < grid.rows; i++) {
      const y = band + (i + 0.5) * ch
      parts.push(ref({ x: mid, y }, String(i + 1)), ref({ x: width - mid, y }, String(i + 1)))
      if (i > 0) {
        const at = band + i * ch
        parts.push(tick(3 * s, at, band, at), tick(width - band, at, width - 3 * s, at))
      }
    }
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    parts.join('') +
    `</svg>`
  return { svg, width, height }
}

/** F-52: a symbol the printed map's legend explains. */
export type LegendSymbol =
  | { kind: 'sea' }
  | { kind: 'shape'; shape: MapShapeKind }
  | { kind: 'place' }
  | { kind: 'stamp'; stamp: MapStampKind }

/** A legend symbol's box, in the picture's pixels. */
export const SWATCH_W = 44
export const SWATCH_H = 28

/** Where each kind of shape is drawn inside a swatch: an outline for the
 *  closed kinds, a line across for the rest, a river with its bends. */
const SWATCH_POINTS: Record<MapShapeKind, Point[]> = {
  land: [
    { x: 9, y: 9 },
    { x: 24, y: 5 },
    { x: 37, y: 11 },
    { x: 33, y: 22 },
    { x: 14, y: 23 }
  ],
  water: [
    { x: 8, y: 11 },
    { x: 20, y: 6 },
    { x: 36, y: 9 },
    { x: 34, y: 21 },
    { x: 13, y: 22 }
  ],
  area: [
    { x: 6, y: 6 },
    { x: 38, y: 6 },
    { x: 38, y: 22 },
    { x: 6, y: 22 }
  ],
  border: [
    { x: 4, y: 14 },
    { x: 40, y: 14 }
  ],
  river: [
    { x: 4, y: 18 },
    { x: 15, y: 9 },
    { x: 28, y: 19 },
    { x: 40, y: 10 }
  ],
  road: [
    { x: 4, y: 14 },
    { x: 40, y: 14 }
  ],
  rail: [
    { x: 4, y: 14 },
    { x: 40, y: 14 }
  ],
  wall: [
    { x: 8, y: 14 },
    { x: 36, y: 14 }
  ]
}

/**
 * F-52: one legend symbol as a standalone SVG, drawn exactly as the picture
 * draws it — the same strokes, patterns and stamp art — so the key on the
 * page matches the map above it. `idPrefix` keeps each swatch's patterns
 * its own.
 */
export function legendSwatch(symbol: LegendSymbol, idPrefix = ''): string {
  const sea = `${idPrefix}sea`
  const hatch = `${idPrefix}hatch`
  const parts: string[] = [`<rect width="${SWATCH_W}" height="${SWATCH_H}" fill="${PAPER}"/>`]
  const origin = { x: 0, y: 0 }
  const centre = { x: SWATCH_W / 2, y: SWATCH_H / 2 }
  // The sea, land with the sea round it and water with land round it are
  // boxed as a key's colours are.
  const water = symbol.kind === 'shape' && symbol.shape === 'water'
  const boxed =
    symbol.kind === 'sea' || water || (symbol.kind === 'shape' && symbol.shape === 'land')
  if (boxed && !water)
    parts.push(`<rect width="${SWATCH_W}" height="${SWATCH_H}" fill="url(#${sea})"/>`)
  if (symbol.kind === 'shape') {
    const points = SWATCH_POINTS[symbol.shape]
    if (symbol.shape === 'road') parts.push(roadCasing(pathFor('road', points, origin)))
    parts.push(
      ...shapeParts(symbol.shape, points, origin, {
        hatch,
        water: `${idPrefix}water`,
        shore: `${idPrefix}shore`
      })
    )
  } else if (symbol.kind === 'place') parts.push(placeRing(centre))
  else if (symbol.kind === 'stamp') parts.push(stamp(symbol.stamp, centre, 0.85))
  if (boxed)
    parts.push(
      `<rect x="0.5" y="0.5" width="${SWATCH_W - 1}" height="${SWATCH_H - 1}" fill="none" stroke="${INK}" stroke-width="1"/>`
    )
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SWATCH_W}" height="${SWATCH_H}" viewBox="0 0 ${SWATCH_W} ${SWATCH_H}">` +
    `<defs>${patterns(sea, hatch)}${water ? waterPattern(`${idPrefix}water`) : ''}</defs>` +
    parts.join('') +
    `</svg>`
  )
}

/** The longest side, in pixels, a PNG of the map is drawn at: print quality
 *  for a page, without a canvas the size of a wall. */
export const PNG_LONG_SIDE = 4800

/** How many PNG pixels to a map pixel: up to three, as long as the long side
 *  stays within `PNG_LONG_SIDE`. */
export function pngRatio(width: number, height: number): number {
  return Math.min(3, PNG_LONG_SIDE / Math.max(width, height, 1))
}

/**
 * The picture as PNG bytes, by drawing the SVG on a canvas. Browser-only (a
 * canvas and an image decoder), so it is kept apart from the pure writer.
 */
export async function mapPicturePng(picture: MapPicture): Promise<Uint8Array> {
  const ratio = pngRatio(picture.width, picture.height)
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture.svg)}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(picture.width * ratio)
  canvas.height = Math.round(picture.height * ratio)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The map could not be drawn as a picture.')
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The map could not be drawn as a picture.')
  return new Uint8Array(await blob.arrayBuffer())
}

/** The PNG's size in pixels, which the .docx needs to lay the picture out. */
export function pngSize(picture: MapPicture): { width: number; height: number } {
  const ratio = pngRatio(picture.width, picture.height)
  return { width: Math.round(picture.width * ratio), height: Math.round(picture.height * ratio) }
}
