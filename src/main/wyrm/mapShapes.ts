import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import matter from 'gray-matter'
import {
  isClosedShape,
  MAP_EDGE_WAYS,
  MAP_SHAPE_KINDS,
  minShapePoints,
  storedMapId
} from '../../shared/types'
import type { MapEdge, MapEdgeWay, MapShape, MapShapeKind } from '../../shared/types'
import { assertPlainId, isPlainId } from './plainId'

/** Their own folder, not `map/`: that is the pins', and a pin reader that
 *  met a shape there would make a pin of it. */
const MAP_DIR = 'map-shapes'

function mapDir(projectPath: string): string {
  return join(projectPath, MAP_DIR)
}

/** Refuses an id that is not plain (see `plainId.ts`), so neither a write
 *  nor a delete can reach outside the folder. */
function mapShapePath(projectPath: string, id: string): string {
  assertPlainId(id, 'shape')
  return join(mapDir(projectPath), `${id}.md`)
}

interface MapShapeFrontmatter {
  id: string
  kind: MapShapeKind
  points: { x: number; y: number }[]
  edge?: MapEdge
  name?: string
  map?: string
  created: string
  modified: string
}

function isKind(value: unknown): value is MapShapeKind {
  return typeof value === 'string' && (MAP_SHAPE_KINDS as readonly string[]).includes(value)
}

/** Keeps only entries with finite numeric x and y, rounded to whole pixels. */
function cleanPoints(value: unknown): { x: number; y: number }[] {
  if (!Array.isArray(value)) return []
  const out: { x: number; y: number }[] = []
  for (const p of value) {
    if (!p || typeof p !== 'object') continue
    const { x, y } = p as { x?: unknown; y?: unknown }
    if (typeof x !== 'number' || typeof y !== 'number') continue
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    out.push({ x: Math.round(x), y: Math.round(y) })
  }
  return out
}

/** Which way round the map's edge the outline goes, and the extent it was
 *  drawn against — whole, or not at all: half of one places nothing. */
function cleanEdge(value: unknown): MapEdge | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { x, y, width, height, way } = value as Record<string, unknown>
  const n = [x, y, width, height]
  if (!n.every((v): v is number => typeof v === 'number' && Number.isFinite(v))) return undefined
  if (n[2] <= 0 || n[3] <= 0) return undefined
  if (!(MAP_EDGE_WAYS as readonly unknown[]).includes(way)) return undefined
  const [rx, ry, rw, rh] = n.map(Math.round)
  return { x: rx, y: ry, width: rw, height: rh, way: way as MapEdgeWay }
}

/** Null for anything that isn't a usable shape (a stray pin file has no
 *  `kind`, for one, and an id that isn't plain could never be moved or
 *  deleted safely). */
function parseMapShapeFile(raw: string): MapShape | null {
  const data = matter(raw).data as Partial<Record<keyof MapShapeFrontmatter, unknown>>
  if (!isPlainId(data.id) || !isKind(data.kind)) return null
  const points = cleanPoints(data.points)
  const edge = isClosedShape(data.kind) ? cleanEdge(data.edge) : undefined
  if (points.length < minShapePoints(data.kind, edge)) return null
  const shape: MapShape = {
    id: data.id,
    kind: data.kind,
    points,
    created: typeof data.created === 'string' ? data.created : '',
    modified: typeof data.modified === 'string' ? data.modified : ''
  }
  if (edge) shape.edge = edge
  if (typeof data.name === 'string' && data.name !== '') shape.name = data.name
  const map = storedMapId(data.map)
  if (map) shape.map = map
  return shape
}

export async function writeMapShape(projectPath: string, shape: MapShape): Promise<void> {
  const path = mapShapePath(projectPath, shape.id)
  await fsp.mkdir(mapDir(projectPath), { recursive: true })
  const meta: MapShapeFrontmatter = {
    id: shape.id,
    kind: shape.kind,
    points: shape.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    created: shape.created,
    modified: new Date().toISOString()
  }
  // Written only when set: gray-matter throws on an undefined value.
  const edge = cleanEdge(shape.edge)
  if (edge) meta.edge = edge
  if (typeof shape.name === 'string' && shape.name !== '') meta.name = shape.name
  const map = storedMapId(shape.map)
  if (map) meta.map = map
  const file = matter.stringify('', meta)
  await fsp.writeFile(path, file, 'utf8')
}

/**
 * Every drawn shape in the project. A project with no map directory yet has
 * none — not an error, same rationale as `listMapPins`. Files that don't
 * parse as a shape (pins, bad kinds, too few points) are skipped.
 */
export async function listMapShapes(projectPath: string): Promise<MapShape[]> {
  const dir = mapDir(projectPath)
  let files: string[]
  try {
    files = await fsp.readdir(dir)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
  const shapes: MapShape[] = []
  for (const file of files) {
    if (!file.endsWith('.md')) continue
    try {
      const raw = await fsp.readFile(join(dir, file), 'utf8')
      const shape = parseMapShapeFile(raw)
      if (shape) shapes.push(shape)
    } catch {
      // Skip unparsable entries; see listEntities for the same rationale.
      continue
    }
  }
  return shapes
}

export async function deleteMapShape(projectPath: string, id: string): Promise<void> {
  // force: true means a missing file is not an error.
  await fsp.rm(mapShapePath(projectPath, id), { force: true })
}
