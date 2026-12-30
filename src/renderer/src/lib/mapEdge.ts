import type { MapBounds, MapEdge, MapEdgeWay, MapShape } from '../../../shared/types'
import type { Point } from './worldMap'

/**
 * Outlines that run off the map, and land and water lying one on another.
 * Pure, like the rest of the map's maths.
 *
 * A coast with land beyond the edge of the map is drawn as the coast alone,
 * from edge to edge. The rest of the outline goes round the edge and is
 * worked out here, against the map's extent at the moment: land that ran off
 * the map still does once the map has grown.
 */

/** How near the map's edge, in screen pixels, a point counts as on it. The
 *  desk beyond the map counts too, so there is no edge to hit exactly. */
export const EDGE_SNAP = 12

/** How far past the map's edge an outline is drawn, in map pixels: enough
 *  that its line and its hachures along the edge are cut off with it. */
export const BEYOND = 40

type Shape = Pick<MapShape, 'points' | 'edge'>

const right = (b: MapBounds): number => b.x + b.width
const bottom = (b: MapBounds): number => b.y + b.height
/** Less than a map pixel apart. The map's extent can end on half a pixel (a
 *  stamp's edge), and points are stored whole. */
const at = (v: number, side: number): boolean => Math.abs(v - side) < 1
const same = (a: Point, b: Point): boolean => at(a.x, b.x) && at(a.y, b.y)

/** Whether a point is on the map's edge. */
export const onEdge = (b: MapBounds, p: Point): boolean =>
  at(p.x, b.x) || at(p.x, right(b)) || at(p.y, b.y) || at(p.y, bottom(b))

/** The point, put on the edge of the map when it is near it on screen. */
export function snapToEdge(b: MapBounds, p: Point, zoom: number): Point {
  const near = (v: number, side: number): boolean => Math.abs(v - side) * zoom <= EDGE_SNAP
  return {
    x: near(p.x, b.x) ? b.x : near(p.x, right(b)) ? right(b) : p.x,
    y: near(p.y, b.y) ? b.y : near(p.y, bottom(b)) ? bottom(b) : p.y
  }
}

/** The nearest point on the map's edge. */
export function nearestOnEdge(b: MapBounds, p: Point): Point {
  const x = Math.min(right(b), Math.max(b.x, p.x))
  const y = Math.min(bottom(b), Math.max(b.y, p.y))
  const to = [
    { d: y - b.y, at: { x, y: b.y } },
    { d: right(b) - x, at: { x: right(b), y } },
    { d: bottom(b) - y, at: { x, y: bottom(b) } },
    { d: x - b.x, at: { x: b.x, y } }
  ]
  return to.reduce((a, c) => (c.d < a.d ? c : a)).at
}

/** A point on one extent's edge, taken straight out to another's. */
export function outTo(from: MapBounds, to: MapBounds, p: Point): Point {
  return {
    x: at(p.x, from.x) ? to.x : at(p.x, right(from)) ? right(to) : p.x,
    y: at(p.y, from.y) ? to.y : at(p.y, bottom(from)) ? bottom(to) : p.y
  }
}

const cornersOf = (b: MapBounds): Point[] => [
  { x: b.x, y: b.y },
  { x: right(b), y: b.y },
  { x: right(b), y: bottom(b) },
  { x: b.x, y: bottom(b) }
]

/** How far round the edge a point on it is, clockwise from the top left. */
function along(b: MapBounds, p: Point): number {
  if (p.y === b.y) return p.x - b.x
  if (p.x === right(b)) return b.width + (p.y - b.y)
  if (p.y === bottom(b)) return b.width + b.height + (right(b) - p.x)
  return 2 * b.width + b.height + (bottom(b) - p.y)
}

/** The corners passed going round the edge from one point on it to another. */
function cornersBetween(b: MapBounds, from: Point, to: Point, way: MapEdgeWay): Point[] {
  if (way === 'anticlockwise') return cornersBetween(b, to, from, 'clockwise').reverse()
  const whole = 2 * (b.width + b.height)
  const start = along(b, from)
  const ahead = (p: Point): number => (along(b, p) - start + whole) % whole
  const span = ahead(to)
  return cornersOf(b)
    .filter((c) => ahead(c) > 0 && ahead(c) < span)
    .sort((a, c) => ahead(a) - ahead(c))
}

/**
 * The points the writer drew, as they stand on the map now: for a coast that
 * runs off it, carried on to the map's edge if the map has grown since. An
 * end left short of the edge (its last point taken out) goes to the nearest.
 */
export function coastOf(shape: Shape, b: MapBounds): Point[] {
  const { points, edge } = shape
  if (!edge) return points
  if (edge.way === 'all') return cornersOf(b)
  const reach = (p: Point): Point => {
    const out = outTo(edge, b, p)
    return onEdge(b, out) ? out : nearestOnEdge(b, p)
  }
  const first = reach(points[0])
  const last = reach(points[points.length - 1])
  return [
    ...(same(first, points[0]) ? [] : [first]),
    ...points,
    ...(same(last, points[points.length - 1]) ? [] : [last])
  ]
}

/**
 * The whole outline, round the map's edge where the shape runs off it, and
 * drawn `beyond` map pixels past the edge there. A shape that stays on the
 * map is its own points.
 */
export function outlineOf(shape: Shape, b: MapBounds, beyond = 0): Point[] {
  const { edge } = shape
  if (!edge) return shape.points
  const box = {
    x: b.x - beyond,
    y: b.y - beyond,
    width: b.width + 2 * beyond,
    height: b.height + 2 * beyond
  }
  if (edge.way === 'all') return cornersOf(box)
  const coast = coastOf(shape, b)
  const from = outTo(b, box, coast[coast.length - 1])
  const to = outTo(b, box, coast[0])
  const round = cornersBetween(box, from, to, edge.way)
  return beyond > 0 ? [...coast, from, ...round, to] : [...coast, ...round]
}

/** The points with one moved; an end of a coast slides along the map's edge. */
export function moveCoastPoint(points: Point[], index: number, p: Point, b: MapBounds): Point[] {
  const last = points.length - 1
  const end = index === 0 || index === last
  const to = end ? nearestOnEdge(b, p) : p
  // Its two ends never meet: there would be no telling one side from the other.
  if (end && same(to, points[index === 0 ? last : 0])) return points
  return points.map((q, i) => (i === index ? { x: Math.round(to.x), y: Math.round(to.y) } : q))
}

/** Whether a point is inside an outline. */
export function inside(outline: Point[], p: Point): boolean {
  let within = false
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i]
    const b = outline[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      within = !within
  }
  return within
}

function areaOf(outline: Point[]): number {
  let sum = 0
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]
    sum += a.x * b.y - b.x * a.y
  })
  return Math.abs(sum) / 2
}

/** Which way round the edge takes in the side of a coast a point is on. */
export function wayTo(coast: Point[], b: MapBounds, p: Point): MapEdgeWay {
  const outline = outlineOf({ points: coast, edge: { ...b, way: 'clockwise' } }, b, BEYOND)
  return inside(outline, p) ? 'clockwise' : 'anticlockwise'
}

/** Which way round takes in the smaller side: shown until the writer points. */
export function smallerWay(coast: Point[], b: MapBounds): MapEdgeWay {
  const area = areaOf(outlineOf({ points: coast, edge: { ...b, way: 'clockwise' } }, b))
  return area * 2 <= b.width * b.height ? 'clockwise' : 'anticlockwise'
}

export const otherWay = (way: MapEdgeWay): MapEdgeWay =>
  way === 'clockwise' ? 'anticlockwise' : way === 'anticlockwise' ? 'clockwise' : way

/**
 * A finished loop with one stretch along the map's edge, as a coast: turned
 * to start where it comes back onto the map and end where it leaves. Null
 * when no two points next to each other are both on the edge.
 */
export function coastFromLoop(points: Point[], b: MapBounds): Point[] | null {
  const n = points.length
  for (let i = 0; i < n; i++)
    if (onEdge(b, points[i]) && onEdge(b, points[(i + 1) % n]))
      return [...points.slice(i + 1), ...points.slice(0, i + 1)]
  return null
}

/* ---------- land and water, one on another ---------- */

/** Whether two lines cross, not merely touch. */
function cross(a: Point, b: Point, c: Point, d: Point): boolean {
  const turn = (p: Point, q: Point, r: Point): number =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x))
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0
}

interface Ground {
  shape: MapShape
  /** As far as the map goes, and past its edge: something lying along the
   *  edge of a shape that runs off the map is inside it, not across it. */
  outline: Point[]
  wide: Point[]
  box: { x0: number; y0: number; x1: number; y1: number }
}

function crosses(a: Point[], b: Point[]): boolean {
  return a.some((p, i) =>
    b.some((q, j) => cross(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length]))
  )
}

const apart = (a: Ground, b: Ground): boolean =>
  a.box.x1 < b.box.x0 || b.box.x1 < a.box.x0 || a.box.y1 < b.box.y0 || b.box.y1 < a.box.y0

/** Whether `outer` wholly contains `inner`. */
const contains = (outer: Ground, inner: Ground): boolean =>
  !apart(outer, inner) &&
  inner.outline.every((p) => inside(outer.wide, p)) &&
  !crosses(outer.wide, inner.outline)

const overlaps = (a: Ground, b: Ground): boolean =>
  !apart(a, b) &&
  (inside(a.wide, b.outline[0]) || inside(b.wide, a.outline[0]) || crosses(a.outline, b.outline))

export interface GroundShape {
  shape: MapShape
  /**
   * For water lying partly off the land under it, that land: the water is
   * drawn only where it is, so a bay opens onto the sea with no line across
   * its mouth. Absent for a lake (all of it on land) and for land.
   */
  within?: MapShape[]
}

/**
 * Land and water in the order they are drawn, bottom to top: as they were
 * made, each over what was there — except that a shape made round others
 * goes under them, or drawing a continent round a lake would bury it.
 */
export function groundOf(shapes: MapShape[], b: MapBounds): GroundShape[] {
  const order: Ground[] = []
  const made = shapes
    .filter((s) => s.kind === 'land' || s.kind === 'water')
    .sort((a, c) => (a.created < c.created ? -1 : a.created > c.created ? 1 : 0))
  for (const shape of made) {
    const outline = outlineOf(shape, b)
    const xs = outline.map((p) => p.x)
    const ys = outline.map((p) => p.y)
    const ground: Ground = {
      shape,
      outline,
      wide: outlineOf(shape, b, BEYOND),
      box: {
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys)
      }
    }
    const under = order.findIndex((g) => contains(ground, g))
    order.splice(under < 0 ? order.length : under, 0, ground)
  }
  return order.map((g, i) => {
    if (g.shape.kind === 'land') return { shape: g.shape }
    const land = order.slice(0, i).filter((l) => l.shape.kind === 'land' && overlaps(l, g))
    return land.length === 0 || land.some((l) => contains(l, g))
      ? { shape: g.shape }
      : { shape: g.shape, within: land.map((l) => l.shape) }
  })
}

/** The edge a shape is drawn against, as it is stored. */
export const edgeAt = (b: MapBounds, way: MapEdgeWay): MapEdge => ({
  x: b.x,
  y: b.y,
  width: b.width,
  height: b.height,
  way
})
