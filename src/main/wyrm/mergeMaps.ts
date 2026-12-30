import type { MapSheet } from '../../shared/types'

/**
 * Sync: the project's list of maps (`ProjectData.maps`), merged by map rather
 * than by line.
 *
 * Two devices each adding a map both append to one list, which as text is the
 * same lines changed two ways: a conflict, resolved by keeping one side and
 * losing the other's new map (its name and its card on the board; its drawing
 * survives, shown on World). So the list is merged by map id:
 *
 * - a map added on either side is kept;
 * - a map deleted on one side is gone — unless the other side changed it in
 *   the meantime, in which case it is kept, since nothing is ever lost;
 * - a field changed on one side only takes that side's value; a field
 *   changed differently on both keeps this device's, as an entry's does, and
 *   a card's place moves as one x/y pair;
 * - the order is this device's, then the other's new maps after it.
 *
 * `mergeProject.ts` puts it together with the rest of project.json.
 */

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Fields that are one value in two keys, merged as a pair. */
const PAIRS: (keyof MapSheet)[][] = [['boardX', 'boardY']]

function mergeSheet(base: MapSheet | undefined, ours: MapSheet, theirs: MapSheet): MapSheet {
  const out: Record<string, unknown> = {}
  const keys = new Set([...Object.keys(ours), ...Object.keys(theirs)])
  const pick = (b: unknown, o: unknown, t: unknown): unknown =>
    same(o, t) ? o : same(o, b) ? t : o
  for (const pair of PAIRS) {
    const value = pick(
      pair.map((k) => base?.[k]),
      pair.map((k) => ours[k]),
      pair.map((k) => theirs[k])
    ) as unknown[]
    pair.forEach((k, i) => {
      out[k] = value[i]
      keys.delete(k)
    })
  }
  for (const key of keys) {
    const k = key as keyof MapSheet
    out[k] = pick(base?.[k], ours[k], theirs[k])
  }
  // A cleared field is an absent key, never an undefined one.
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key]
  return out as unknown as MapSheet
}

/** The three versions' maps lists merged into one, by id. */
export function mergeMapLists(
  base: MapSheet[] | undefined,
  ours: MapSheet[] | undefined,
  theirs: MapSheet[] | undefined
): MapSheet[] {
  const b = new Map((base ?? []).map((m) => [m.id, m]))
  const o = new Map((ours ?? []).map((m) => [m.id, m]))
  const t = new Map((theirs ?? []).map((m) => [m.id, m]))
  const order = [...o.keys(), ...[...t.keys()].filter((id) => !o.has(id))]
  const out: MapSheet[] = []
  for (const id of order) {
    const was = b.get(id)
    const mine = o.get(id)
    const other = t.get(id)
    if (mine && other) out.push(mergeSheet(was, mine, other))
    // Gone on the other side: gone, unless this side changed it since.
    else if (mine) {
      if (!was || !same(mine, was)) out.push(mine)
    } else if (other) {
      if (!was || !same(other, was)) out.push(other)
    }
  }
  return out
}
