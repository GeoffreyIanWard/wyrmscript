import type { BinderNode } from '../../shared/types'

/**
 * Sync: the binder and its trash, merged item by item rather than by line.
 *
 * project.json merged as text asked the writer to keep one whole binder when
 * two computers had each added a scene in the same folder. Worse, it could
 * go wrong and say nothing: a scene moved to a different folder on each
 * computer is two edits that do not touch, and "merged cleanly" into a
 * binder listing it twice; a scene added to a folder the other computer had
 * deleted went into the trash with it.
 *
 * So each item, known by its id, is merged on its own:
 *
 * - an item either computer has is kept, exactly once. The app never takes
 *   an item out of both the binder and the trash, so one missing from a side
 *   is one that side has not heard of, or a damaged file;
 * - a name or a folder changed on one computer takes that change; changed
 *   differently on both, it keeps this computer's, as a chapter's own
 *   details do (`mergeFields` in `sync.ts`, which has to agree: a document's
 *   title is in both places);
 * - **an item in the binder on every computer that has it is never left in
 *   the trash.** A scene added to, or moved into, a folder the other computer
 *   deleted comes out to the nearest folder still in the binder;
 * - deleted on one computer and moved on the other, it stays in the binder;
 *   deleted on one and only renamed or reordered on the other, it is deleted
 *   (the trash keeps it, under its new name);
 * - the order within a folder is this computer's, with what the other one
 *   moved or added put beside the neighbours it has there.
 *
 * When only one side changed anything, the result is exactly that side.
 */

export interface BinderTrees {
  binder: BinderNode[]
  trash: BinderNode[]
}

/** The two places that are not folders. Symbols, so no id can be one. */
const ROOT = Symbol('binder')
const TRASH = Symbol('trash')
type Place = string | typeof ROOT | typeof TRASH

/** One version's trees, by id. */
interface Side {
  nodes: Map<string, BinderNode>
  parent: Map<string, Place>
  /** What is in each place, in order. */
  within: Map<Place, string[]>
}

function readSide(trees: BinderTrees): Side {
  const side: Side = { nodes: new Map(), parent: new Map(), within: new Map() }
  const read = (nodes: BinderNode[], place: Place): void => {
    const ids = side.within.get(place) ?? []
    side.within.set(place, ids)
    for (const node of nodes) {
      // Listed twice (what the text merge used to do): the first one counts.
      if (!side.nodes.has(node.id)) {
        side.nodes.set(node.id, node)
        side.parent.set(node.id, place)
        ids.push(node.id)
      }
      if (node.children) read(node.children, node.id)
    }
  }
  read(trees.binder, ROOT)
  read(trees.trash, TRASH)
  return side
}

/** Whether an item is in the binder, rather than the trash (or in a loop). */
function isLive(parent: Map<string, Place>, id: string): boolean {
  const seen = new Set<string>()
  let at: Place | undefined = id
  while (typeof at === 'string') {
    if (seen.has(at)) return false
    seen.add(at)
    at = parent.get(at)
  }
  return at === ROOT
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Everything about an item but what is in it, field by field. */
function mergeItem(
  base: BinderNode | undefined,
  ours: BinderNode | undefined,
  theirs: BinderNode | undefined
): BinderNode {
  if (!ours || !theirs) return { ...(ours ?? theirs)! }
  const was = (base ?? {}) as Record<string, unknown>
  const other = theirs as unknown as Record<string, unknown>
  const out = { ...ours } as unknown as Record<string, unknown>
  for (const key of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    if (key === 'children') continue
    if (same(out[key], was[key])) out[key] = other[key]
    if (out[key] === undefined) delete out[key]
  }
  return out as unknown as BinderNode
}

/**
 * The items one side moved within a folder: those outside the longest run
 * that kept its order, so dragging one scene is one move, not a new order
 * for every scene it passed.
 */
function movedWithin(before: string[], after: string[]): Set<string> {
  const was = new Map(before.map((id, i) => [id, i]))
  const ids = after.filter((id) => was.has(id))
  const at = ids.map((id) => was.get(id)!)
  const length: number[] = []
  const previous: number[] = []
  let best = -1
  for (let i = 0; i < at.length; i++) {
    length[i] = 1
    previous[i] = -1
    for (let j = 0; j < i; j++) {
      if (at[j] < at[i] && length[j] + 1 > length[i]) {
        length[i] = length[j] + 1
        previous[i] = j
      }
    }
    if (best < 0 || length[i] > length[best]) best = i
  }
  const moved = new Set(ids)
  for (let i = best; i >= 0; i = previous[i]) moved.delete(ids[i])
  return moved
}

/**
 * Put an item into `list` where it belongs beside its neighbours on its own
 * side: after the nearest one before it, and after anything only the other
 * side has there (so this computer's additions come first), else before the
 * nearest one after it. A neighbour this computer moved (`strayed`) says
 * nothing about where the item was, so it is only gone by when there is no
 * other.
 */
function insertBeside(
  list: string[],
  id: string,
  siblings: string[],
  index: number,
  strayed: Set<string>
): void {
  const known = new Set(siblings)
  const settled = (s: string): boolean => !strayed.has(s)
  for (const counts of [settled, () => true]) {
    for (let i = index - 1; i >= 0; i--) {
      let at = counts(siblings[i]) ? list.indexOf(siblings[i]) : -1
      if (at < 0) continue
      at++
      while (at < list.length && !known.has(list[at])) at++
      list.splice(at, 0, id)
      return
    }
    for (let i = index + 1; i < siblings.length; i++) {
      const at = counts(siblings[i]) ? list.indexOf(siblings[i]) : -1
      if (at < 0) continue
      list.splice(at, 0, id)
      return
    }
  }
  list.push(id)
}

export function mergeBinders(
  baseTrees: BinderTrees,
  ourTrees: BinderTrees,
  theirTrees: BinderTrees
): BinderTrees {
  const base = readSide(baseTrees)
  const ours = readSide(ourTrees)
  const theirs = readSide(theirTrees)
  const ids = [...new Set([...ours.nodes.keys(), ...theirs.nodes.keys()])]
  const live = {
    ours: new Set(ids.filter((id) => isLive(ours.parent, id))),
    theirs: new Set(ids.filter((id) => isLive(theirs.parent, id)))
  }

  // Which folder each item is in.
  const parent = new Map<string, Place>()
  for (const id of ids) {
    const o = ours.parent.get(id)
    const t = theirs.parent.get(id)
    const b = base.parent.get(id)
    if (o === undefined || t === undefined) parent.set(id, (o ?? t)!)
    else if (o === t || t === b) parent.set(id, o)
    else if (o === b) parent.set(id, t)
    // Moved on both: the one that kept it in the binder, or this computer's.
    else parent.set(id, live.theirs.has(id) && !live.ours.has(id) ? t : o)
  }

  // Two folders each put inside the other, one on each computer, would hold
  // each other and hang from nothing. This computer's folder for them wins,
  // one item at a time; its own tree has no loops, so this always ends.
  for (const id of ids) {
    const seen = new Set<string>()
    let at: Place | undefined = id
    while (typeof at === 'string') {
      if (!seen.has(at)) {
        seen.add(at)
        at = parent.get(at)
        continue
      }
      let turn: string = at
      while (!ours.parent.has(turn) || parent.get(turn) === ours.parent.get(turn))
        turn = parent.get(turn) as string
      parent.set(turn, ours.parent.get(turn)!)
      seen.clear()
      at = id
    }
  }

  // Nothing that was in the binder everywhere is left in the trash.
  const stranded = (id: string): boolean =>
    (live.ours.has(id) || !ours.nodes.has(id)) &&
    (live.theirs.has(id) || !theirs.nodes.has(id)) &&
    !isLive(parent, id)
  /** Where a rescued item goes: beside the deleted folder it came out of. */
  const beside = new Map<string, { side: Side; folder: string }>()
  for (let again = true; again;) {
    again = false
    for (const id of ids) {
      if (!stranded(id)) continue
      const place = parent.get(id)!
      // Its folder is being rescued too, and brings it along.
      if (typeof place === 'string' && stranded(place)) continue
      const side = ours.parent.get(id) === place ? ours : theirs
      let folder = id
      let up = side.parent.get(id)!
      while (typeof up === 'string' && !isLive(parent, up)) {
        folder = up
        up = side.parent.get(up)!
      }
      parent.set(id, up)
      beside.set(id, { side, folder })
      again = true
    }
  }

  // What is in each folder, and in what order.
  const members = new Map<Place, string[]>()
  for (const id of ids) {
    const place = parent.get(id)!
    members.set(place, [...(members.get(place) ?? []), id])
  }
  const orderOf = (place: Place): string[] => {
    const here = members.get(place) ?? []
    const inHere = new Set(here)
    const was = base.within.get(place) ?? []
    const mine = ours.within.get(place) ?? []
    const other = theirs.within.get(place) ?? []
    const movedHere = movedWithin(was, mine)
    const movedThere = movedWithin(was, other)
    const list = mine.filter((id) => inHere.has(id) && (movedHere.has(id) || !movedThere.has(id)))
    const placed = new Set(list)
    other.forEach((id, i) => {
      if (!inHere.has(id) || placed.has(id)) return
      insertBeside(list, id, other, i, movedHere)
      placed.add(id)
    })
    for (const id of here) {
      if (placed.has(id)) continue
      const from = beside.get(id)
      const siblings = from?.side.within.get(place) ?? []
      const index = from ? siblings.indexOf(from.folder) : -1
      insertBeside(list, id, siblings, index < 0 ? siblings.length : index, movedHere)
      placed.add(id)
    }
    return list
  }
  const build = (place: Place): BinderNode[] =>
    orderOf(place).map((id) => {
      const o = ours.nodes.get(id)
      const t = theirs.nodes.get(id)
      const node = mergeItem(base.nodes.get(id), o, t)
      delete node.children
      const children = build(id)
      if (children.length > 0 || o?.children || t?.children) node.children = children
      return node
    })
  return { binder: build(ROOT), trash: build(TRASH) }
}
