import type { MapScale, ProjectData } from '../../shared/types'
import { mergeBinders } from './mergeBinder'
import { mergeMapLists } from './mergeMaps'

/**
 * Sync: project.json changed on both computers, merged by what is in it and
 * never as text. The binder and trash merge by item (`mergeBinder.ts`), the
 * maps by map (`mergeMaps.ts`), and every other setting on its own: changed
 * on one computer it takes that change, and only a setting changed
 * differently on both is the writer's to decide.
 */
export interface MergedProject {
  /** The settings both computers changed, each in its own way. Empty when
   *  there is nothing to ask. */
  disputed: string[]
  /** The whole file with this computer's side of the disputed settings, and
   *  with the other's. The same text when nothing is disputed. */
  mine: string
  theirs: string
  /** The disputed settings in words, for the merge screen. */
  said: { base: string; mine: string; theirs: string }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

function parse(raw: string | null): ProjectData | null {
  if (raw == null) return null
  try {
    const data = JSON.parse(raw) as ProjectData | null
    return data && Array.isArray(data.binder) && Array.isArray(data.trash) ? data : null
  } catch {
    return null
  }
}

/** A setting as the writer would know it. */
function say(key: string, value: unknown): string {
  if (key === 'title') return `Title: ${String(value)}`
  if (key === 'entitySort') {
    const names: Record<string, string> = {
      character: 'characters',
      world: 'world',
      glossary: 'glossary'
    }
    const by: Record<string, string> = {
      alphabetical: 'A to Z',
      tag: 'by tag',
      pin: 'by pin'
    }
    const sorts = Object.entries((value ?? {}) as Record<string, string>).map(
      ([type, mode]) => `${names[type] ?? type} ${by[mode] ?? mode}`
    )
    return `Story bible order: ${sorts.join(', ') || 'as it comes'}`
  }
  if (key === 'mapBounds') {
    const b = value as ProjectData['mapBounds']
    // A grid square is 100 map pixels, as on the map's own scale panel.
    const squares = (n: number): string => String(Math.round(n / 10) / 10)
    return b
      ? `World map size: ${squares(b.width)} by ${squares(b.height)} squares, ` +
          `from ${squares(b.x)}, ${squares(b.y)}`
      : 'World map size: as it started'
  }
  if (key === 'mapScale') {
    const s = value as MapScale | undefined
    if (!s) return 'World map scale: not set'
    const square = Math.round((s.distance / s.pixels) * 10000) / 100
    return (
      `World map scale: one square is ${square} ${s.unit}; a day’s travel is ` +
      `${s.perDay?.foot} on foot, ${s.perDay?.horse} on horseback, ${s.perDay?.ship} by ship`
    )
  }
  return `${key}: ${JSON.stringify(value) ?? 'not set'}`
}

/** Null when a version is missing or will not read as a project: the text
 *  merge then stands, and a conflict in it goes to the writer whole. */
export function mergeProjectFiles(
  baseRaw: string | null,
  oursRaw: string | null,
  theirsRaw: string | null
): MergedProject | null {
  const base = parse(baseRaw)
  const ours = parse(oursRaw)
  const theirs = parse(theirsRaw)
  if (!base || !ours || !theirs) return null

  const mine: Record<string, unknown> = {
    ...ours,
    ...mergeBinders(base, ours, theirs)
  }
  const maps = mergeMapLists(base.maps, ours.maps, theirs.maps)
  if (maps.length > 0) mine.maps = maps
  else delete mine.maps

  const b = base as unknown as Record<string, unknown>
  const o = ours as unknown as Record<string, unknown>
  const t = theirs as unknown as Record<string, unknown>
  const disputed: string[] = []
  for (const key of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    if (key === 'binder' || key === 'trash' || key === 'maps') continue
    if (same(o[key], t[key]) || same(t[key], b[key])) continue
    if (!same(o[key], b[key])) disputed.push(key)
    else if (t[key] === undefined) delete mine[key]
    else mine[key] = t[key]
  }
  const other = { ...mine }
  for (const key of disputed) {
    if (t[key] === undefined) delete other[key]
    else other[key] = t[key]
  }

  // Written as `saveProject` writes it.
  const write = (data: Record<string, unknown>): string => JSON.stringify(data, null, 2) + '\n'
  const words = (data: Record<string, unknown>): string =>
    disputed.map((key) => say(key, data[key])).join('\n')
  return {
    disputed,
    mine: write(mine),
    theirs: write(other),
    said: { base: words(b), mine: words(o), theirs: words(t) }
  }
}
