import { describe, expect, it } from 'vitest'
import type { BinderNode, ProjectData } from '../src/shared/types'
import { mergeBinders, type BinderTrees } from '../src/main/wyrm/mergeBinder'
import { mergeProjectFiles } from '../src/main/wyrm/mergeProject'

/** An outline as trees: `F(a b) c | t` is folder F holding a and b, then c,
 *  with t in the trash. A name is an item's id until it is `id:New name`. */
function trees(outline: string): BinderTrees {
  const tokens = outline.match(/[^\s()|]+|[()|]/g) ?? []
  let i = 0
  const read = (): BinderNode[] => {
    const nodes: BinderNode[] = []
    while (i < tokens.length && tokens[i] !== ')' && tokens[i] !== '|') {
      const [id, title = id] = tokens[i++].split(':')
      if (tokens[i] === '(') {
        i++
        const children = read()
        i++
        nodes.push({ id, type: 'folder', title, children })
      } else nodes.push({ id, type: 'doc', title })
    }
    return nodes
  }
  const binder = read()
  i++
  return { binder, trash: read() }
}
const show = ({ binder, trash }: BinderTrees): string => {
  const each = (nodes: BinderNode[]): string =>
    nodes
      .map(
        (n) =>
          (n.title === n.id ? n.id : `${n.id}:${n.title}`) +
          (n.children ? `(${each(n.children)})` : '')
      )
      .join(' ')
  return each(binder) + (trash.length > 0 ? ` | ${each(trash)}` : '')
}
const merge = (base: string, ours: string, theirs: string): string =>
  show(mergeBinders(trees(base), trees(ours), trees(theirs)))

describe('merging the binder item by item', () => {
  it('keeps what each added, this computer’s first where they meet', () => {
    expect(merge('F(x) y', 'F(x a) y', 'F(x b c) y')).toBe('F(x a b c) y')
    expect(merge('x y', 'a x y', 'b x y')).toBe('a b x y')
    expect(merge('F()', 'F(a)', 'F(b)')).toBe('F(a b)')
    expect(merge('x', 'x G(a)', 'x H(b)')).toBe('x G(a) H(b)')
  })

  it('takes a move and a rename of the same item from different computers', () => {
    expect(merge('F(x) G()', 'F() G(x)', 'F(x:New) G()')).toBe('F() G(x:New)')
  })

  it('keeps this computer’s name and folder when both changed them differently', () => {
    expect(merge('F:Old(x)', 'F:Mine(x)', 'F:Theirs(x)')).toBe('F:Mine(x)')
    expect(merge('F(x) G() H()', 'F() G(x) H()', 'F() G() H(x)')).toBe('F() G(x) H()')
  })

  it('keeps both computers’ reordering, one moved scene at a time', () => {
    // Ours took 1 to the end; theirs brought 5 to the front.
    expect(merge('1 2 3 4 5', '2 3 4 5 1', '5 1 2 3 4')).toBe('5 2 3 4 1')
    // The same scene moved on both: ours.
    expect(merge('1 2 3 4', '2 3 4 1', '2 1 3 4')).toBe('2 3 4 1')
  })

  it('deletes what one deleted, with a rename made meanwhile', () => {
    expect(merge('x y', 'y | x', 'x:New y')).toBe('y | x:New')
    expect(merge('x y z', 'z | x', 'z | y')).toBe('z | x y')
  })

  it('keeps in the binder what one deleted and the other moved, whichever is which', () => {
    expect(merge('F(x) G()', 'F() G() | x', 'F() G(x)')).toBe('F() G(x)')
    expect(merge('F(x) G()', 'F() G(x)', 'F() G() | x')).toBe('F() G(x)')
    // Deleted with its folder, having been moved into it.
    expect(merge('x F() G()', 'G() | F(x)', 'F() G(x)')).toBe('G(x) | F()')
  })

  it('brings new work out of a folder the other computer deleted, to where the folder was', () => {
    expect(merge('w F(x) y', 'w y | F(x)', 'w F(x a b) y')).toBe('w a b y | F(x)')
    expect(merge('w F(x) y', 'w F(x a) y', 'w y | F(x)')).toBe('w a y | F(x)')
    // To the nearest folder still in the binder, bringing its own contents.
    expect(merge('P(F(x))', 'P() | F(x)', 'P(F(x N(a)))')).toBe('P(N(a)) | F(x)')
    // Moved in from elsewhere, not only new.
    expect(merge('F() y z', 'y z | F()', 'F(y) z')).toBe('y z | F()')
  })

  it('takes a scene moved out of a folder the other computer deleted', () => {
    expect(merge('F(x y) G()', 'G() | F(x y)', 'F(y) G(x)')).toBe('G(x) | F(y)')
  })

  it('keeps two folders each put inside the other', () => {
    expect(merge('F(x) G(y)', 'G(y F(x))', 'F(x G(y))')).toBe('G(y F(x))')
  })

  it('restores from the trash beside a change made meanwhile', () => {
    expect(merge('x | t', 'x t', 'x a | t')).toBe('x t a')
  })

  it('lists once an item an earlier merge listed twice', () => {
    expect(merge('F(x) G(x)', 'F(x) G(x) a', 'F(x) G(x) b')).toBe('F(x) G() a b')
  })
})

/* ---------- the promises, over random edits ---------- */

/** A small seeded generator, so a failure names the seed that made it. */
function random(seed: number): (n: number) => number {
  let s = seed + 1
  return (n) => {
    s = (Math.imul(s, 48271) >>> 0) % 2147483647
    return s % n
  }
}

function flat(t: BinderTrees): { all: string[]; live: Set<string> } {
  const ids = (nodes: BinderNode[]): string[] =>
    nodes.flatMap((n) => [n.id, ...ids(n.children ?? [])])
  const live = ids(t.binder)
  return { all: [...live, ...ids(t.trash)], live: new Set(live) }
}

/** The folders an item is in, outermost first; none if it is not there. */
function above(nodes: BinderNode[], id: string): string[] {
  for (const n of nodes) {
    const inside = n.children ?? []
    if (inside.some((c) => c.id === id)) return [n.id]
    const deeper = above(inside, id)
    if (deeper.length > 0) return [n.id, ...deeper]
  }
  return []
}

/** What a writer does to a binder: add, rename, move, delete, restore. */
function edit(from: BinderTrees, rand: (n: number) => number, who: string): BinderTrees {
  const t = structuredClone(from)
  const lists = (): BinderNode[][] => {
    const under = (nodes: BinderNode[]): BinderNode[][] => [
      nodes,
      ...nodes.flatMap((n) => (n.children ? under(n.children) : []))
    ]
    return under(t.binder)
  }
  const put = (node: BinderNode): void => {
    const all = lists()
    const list = all[rand(all.length)]
    list.splice(rand(list.length + 1), 0, node)
  }
  const take = (): BinderNode | null => {
    const full = lists().filter((l) => l.length > 0)
    if (full.length === 0) return null
    const list = full[rand(full.length)]
    return list.splice(rand(list.length), 1)[0]
  }
  const steps = rand(6)
  for (let i = 0; i < steps; i++) {
    const what = rand(8)
    const id = `${who}${i}`
    if (what < 2)
      put(
        what === 0
          ? { id, type: 'doc', title: id }
          : { id, type: 'folder', title: id, children: [] }
      )
    else if (what === 2) {
      const node = take()
      if (node) put({ ...node, title: `${node.title}-${who}` })
    } else if (what < 6) {
      const node = take()
      if (node) put(node)
    } else if (what === 6) {
      const node = take()
      if (node) t.trash.push(node)
    } else if (t.trash.length > 0) {
      t.binder.push(t.trash.splice(rand(t.trash.length), 1)[0])
    }
  }
  return t
}

describe('what the binder merge promises, whatever was changed', () => {
  it('holds over 2000 random pairs of edits', () => {
    for (let seed = 0; seed < 2000; seed++) {
      const rand = random(seed)
      const base = edit(edit(trees('A(1 2 B(3 4)) C(5) 6 | 7'), rand, 'p'), rand, 'q')
      const ours = edit(base, rand, 'a')
      const theirs = edit(base, rand, 'b')
      const why = `seed ${seed}: ${show(base)} // ${show(ours)} // ${show(theirs)}`

      const merged = mergeBinders(base, ours, theirs)
      const [m, o, t] = [flat(merged), flat(ours), flat(theirs)]
      // Everything either has, exactly once.
      expect([...m.all].sort(), why).toEqual([...new Set([...o.all, ...t.all])].sort())
      for (const id of m.all) {
        const inBinder = [o, t].filter((s) => s.all.includes(id)).map((s) => s.live.has(id))
        // In the binder everywhere stays in it. In the trash everywhere stays
        // there, unless the folder it is in was kept, which keeps what is in it.
        if (inBinder.every(Boolean)) expect(m.live.has(id), `${id} in ${why}`).toBe(true)
        const kept = above(merged.binder, id).some((f) => o.live.has(f) || t.live.has(f))
        if (!inBinder.some(Boolean)) expect(m.live.has(id), `${id} in ${why}`).toBe(kept)
      }
      // One side's changes alone are that side, exactly.
      expect(mergeBinders(base, ours, base), why).toEqual(ours)
      expect(mergeBinders(base, base, theirs), why).toEqual(theirs)
      expect(mergeBinders(base, ours, ours), why).toEqual(ours)
    }
  })
})

describe('merging the rest of project.json', () => {
  const file = (change: Partial<ProjectData>): string =>
    JSON.stringify({ version: 1, title: 'T', binder: [], trash: [], ...change }, null, 2) + '\n'
  const bounds = { x: 0, y: 0, width: 1200, height: 800 }

  it('takes each setting changed on one computer, asking about none', () => {
    const merged = mergeProjectFiles(
      file({ mapBounds: bounds }),
      file({ title: 'New', mapBounds: bounds }),
      file({ entitySort: { character: 'pin' } })
    )!
    expect(merged.disputed).toEqual([])
    expect(merged.mine).toBe(merged.theirs)
    // The map size was cleared on the other computer: gone, not undefined.
    expect(JSON.parse(merged.mine)).toEqual({
      version: 1,
      title: 'New',
      binder: [],
      trash: [],
      entitySort: { character: 'pin' }
    })
    expect(merged.mine).toBe(JSON.stringify(JSON.parse(merged.mine), null, 2) + '\n')
  })

  it('says what is in question in words', () => {
    const scale = (distance: number): ProjectData['mapScale'] => ({
      pixels: 100,
      distance,
      unit: 'miles',
      perDay: { foot: 20, horse: 40, ship: 100 }
    })
    const merged = mergeProjectFiles(
      file({}),
      file({ mapScale: scale(10), mapBounds: bounds }),
      file({ mapScale: scale(12), mapBounds: bounds })
    )!
    expect(merged.disputed).toEqual(['mapScale'])
    expect(merged.said.base).toBe('World map scale: not set')
    expect(merged.said.theirs).toContain('one square is 12 miles')
    expect(JSON.parse(merged.mine).mapScale.distance).toBe(10)
    expect(JSON.parse(merged.theirs).mapScale.distance).toBe(12)
  })

  it('leaves a version it cannot read to the text merge', () => {
    expect(mergeProjectFiles(null, file({}), file({}))).toBeNull()
    expect(mergeProjectFiles(file({}), '{ not json', file({}))).toBeNull()
    expect(mergeProjectFiles(file({}), '{"title":"no binder"}', file({}))).toBeNull()
  })
})
