import { afterEach, describe, expect, it } from 'vitest'
import { promises as fsp } from 'node:fs'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import git from 'isomorphic-git'
import type { BinderNode, ConflictChoice, ProjectData, SyncOutcome } from '../src/shared/types'
import { resolveSyncConflicts, syncProject, type SyncTransport } from '../src/main/wyrm/sync'
import { restoreBackup } from '../src/main/wyrm/backup'
import { commitAll } from '../src/main/wyrm/git'
import { createProject, readDoc, saveProject, writeDoc } from '../src/main/wyrm/project'

/**
 * Two computers that both changed the binder, through the real sync engine.
 * The rules themselves are tested on their own in `merge-binder.test.ts`.
 */

const tmpDirs: string[] = []
async function tmp(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(join(os.tmpdir(), prefix))
  tmpDirs.push(dir)
  return dir
}
afterEach(async () => {
  await Promise.all(tmpDirs.splice(0).map((d) => fsp.rm(d, { recursive: true, force: true })))
})

/** A "GitHub" that is a bare repository on disk. */
function bareRemote(remoteGitDir: string): SyncTransport {
  return {
    async fetchMainHead(dir: string): Promise<string | null> {
      const oid = await git
        .resolveRef({ fs, gitdir: remoteGitDir, ref: 'refs/heads/main' })
        .catch(() => null)
      if (oid) {
        await fsp.cp(join(remoteGitDir, 'objects'), join(dir, '.git', 'objects'), {
          recursive: true,
          force: false,
          errorOnExist: false
        })
        await git.writeRef({ fs, dir, ref: 'refs/remotes/origin/main', value: oid, force: true })
      }
      return oid
    },
    async push(dir: string, refs: string[]): Promise<void> {
      await fsp.cp(join(dir, '.git', 'objects'), join(remoteGitDir, 'objects'), {
        recursive: true,
        force: false,
        errorOnExist: false
      })
      for (const ref of refs) {
        const local = await git.resolveRef({ fs, dir, ref })
        await git.writeRef({
          fs,
          gitdir: remoteGitDir,
          ref: 'refs/heads/main',
          value: local,
          force: true
        })
      }
    }
  } as SyncTransport
}

async function twoDevices(): Promise<{ a: string; b: string; transport: SyncTransport }> {
  const a = join(await tmp('wyrm-binder-a-'), 'Novel.wyrm')
  await fsp.mkdir(a, { recursive: true })
  await createProject(a, 'Binder Novel')
  await commitAll(a, 'First draft')
  const remoteGitDir = join(await tmp('wyrm-binder-remote-'), 'novel.git')
  await git.init({ fs, bare: true, gitdir: remoteGitDir, defaultBranch: 'main' })
  const transport = bareRemote(remoteGitDir)
  expect((await syncProject(a, transport)).status).toBe('pushed')
  const b = join(await tmp('wyrm-binder-b-'), 'Novel B.wyrm')
  await restoreBackup(remoteGitDir, b)
  return { a, b, transport }
}

const doc = (id: string): BinderNode => ({ id, type: 'doc', title: id })
const folder = (id: string, children: BinderNode[] = []): BinderNode => ({
  id,
  type: 'folder',
  title: id,
  children
})

const dataAt = async (dir: string): Promise<ProjectData> =>
  JSON.parse(await fsp.readFile(join(dir, 'project.json'), 'utf8')) as ProjectData

/** Save a binder (and anything else in project.json), with a file for every document in it. */
async function setProject(dir: string, change: Partial<ProjectData>): Promise<void> {
  const data = { ...(await dataAt(dir)), ...change }
  const each = async (nodes: BinderNode[]): Promise<void> => {
    for (const n of nodes) {
      if (n.type === 'doc' && !fs.existsSync(join(dir, 'documents', `${n.id}.md`))) {
        const now = new Date().toISOString()
        await writeDoc(dir, {
          meta: { id: n.id, title: n.title, status: 'draft', created: now, modified: now },
          body: `The words of ${n.id}.\n`
        })
      }
      await each(n.children ?? [])
    }
  }
  await each([...data.binder, ...data.trash])
  await saveProject(dir, data)
  await commitAll(dir, 'Change the binder')
}

/** The binder as an outline: `folder(child child)`. */
const outline = (nodes: BinderNode[]): string =>
  nodes.map((n) => n.title + (n.children ? `(${outline(n.children)})` : '')).join(' ')

/** Both computers starting level from one binder. */
async function level(
  binder: BinderNode[]
): Promise<{ a: string; b: string; transport: SyncTransport }> {
  const w = await twoDevices()
  // The first scene createProject made stays, out of the way at the end.
  const first = (await dataAt(w.a)).binder[0].children![0]
  await setProject(w.a, { binder: [...binder, { ...first, title: 'first' }] })
  expect((await syncProject(w.a, w.transport)).status).toBe('pushed')
  expect((await syncProject(w.b, w.transport)).status).toBe('pulled')
  return w
}
const FIRST = async (dir: string): Promise<BinderNode> => (await dataAt(dir)).binder.at(-1)!

/** B changes and syncs, A changes and syncs, then B again: what A was told. */
async function both(
  w: { a: string; b: string; transport: SyncTransport },
  a: Partial<ProjectData>,
  b: Partial<ProjectData>
): Promise<SyncOutcome> {
  await setProject(w.b, b)
  expect((await syncProject(w.b, w.transport)).status).toBe('pushed')
  await setProject(w.a, a)
  return syncProject(w.a, w.transport)
}

describe('two computers that both changed the binder', () => {
  it('keeps a scene each computer added at the same place, without asking', async () => {
    const w = await level([folder('F', [doc('x')])])
    const first = await FIRST(w.a)
    const outcome = await both(
      w,
      { binder: [folder('F', [doc('x'), doc('a')]), first] },
      { binder: [folder('F', [doc('x'), doc('b')]), first] }
    )
    expect(outcome.status).toBe('merged')
    expect(outline((await dataAt(w.a)).binder)).toBe('F(x a b) first')
    expect((await readDoc(w.a, 'b')).body).toContain('The words of b')
    // And the other computer ends up with the same binder.
    expect((await syncProject(w.b, w.transport)).status).toBe('pulled')
    expect(await dataAt(w.b)).toEqual(await dataAt(w.a))
  })

  it('never lists a scene twice when each computer moved it to a different folder', async () => {
    // As lines of text these two moves do not touch, so the text merge took
    // both: the scene was in the binder twice, and nobody was told.
    const w = await level([
      folder('F', [doc('p'), doc('k'), doc('q')]),
      folder('G', [doc('g1'), doc('g2')]),
      folder('H', [doc('h1'), doc('h2')])
    ])
    const first = await FIRST(w.a)
    const f = folder('F', [doc('p'), doc('q')])
    const outcome = await both(
      w,
      {
        binder: [
          f,
          folder('G', [doc('g1'), doc('k'), doc('g2')]),
          folder('H', [doc('h1'), doc('h2')]),
          first
        ]
      },
      {
        binder: [
          f,
          folder('G', [doc('g1'), doc('g2')]),
          folder('H', [doc('h1'), doc('k'), doc('h2')]),
          first
        ]
      }
    )
    expect(outcome.status).toBe('merged')
    expect(outline((await dataAt(w.a)).binder)).toBe('F(p q) G(g1 k g2) H(h1 h2) first')
  })

  it('brings a scene added there out of a folder deleted here', async () => {
    const w = await level([folder('F', [doc('x')]), doc('y')])
    const first = await FIRST(w.a)
    const outcome = await both(
      w,
      { binder: [doc('y'), first], trash: [folder('F', [doc('x')])] },
      { binder: [folder('F', [doc('x'), doc('b')]), doc('y'), first] }
    )
    expect(outcome.status).toBe('merged')
    const data = await dataAt(w.a)
    expect(outline(data.binder)).toBe('b y first')
    expect(outline(data.trash)).toBe('F(x)')
  })

  it('asks only about a setting both changed, and either answer keeps both binders', async () => {
    for (const resolution of ['mine', 'theirs'] as const) {
      const w = await level([folder('F', [doc('x')])])
      const first = await FIRST(w.a)
      const outcome = await both(
        w,
        { title: 'Called A', binder: [folder('F', [doc('x'), doc('a')]), first] },
        {
          title: 'Called B',
          entitySort: { character: 'tag' },
          binder: [folder('F', [doc('x'), doc('b')]), first]
        }
      )
      if (outcome.status !== 'conflicts') throw new Error(outcome.status)
      expect(outcome.conflicts).toHaveLength(1)
      expect(outcome.conflicts[0]).toMatchObject({
        path: 'project.json',
        title: 'Project settings',
        localBody: 'Title: Called A',
        remoteBody: 'Title: Called B'
      })
      const choices: ConflictChoice[] = [{ path: 'project.json', resolution }]
      const done = await resolveSyncConflicts(w.a, { choices, pinned: outcome.heads }, w.transport)
      expect(done.status).toBe('merged')
      const data = await dataAt(w.a)
      expect(data.title).toBe(resolution === 'mine' ? 'Called A' : 'Called B')
      expect(outline(data.binder)).toBe('F(x a b) first')
      // Changed on one computer only, so never part of the question.
      expect(data.entitySort).toEqual({ character: 'tag' })
    }
  })

  it('merges the binder beside a chapter both computers rewrote', async () => {
    const w = await level([folder('F', [doc('x')])])
    const first = await FIRST(w.a)
    const rewrite = async (dir: string, body: string): Promise<void> =>
      writeDoc(dir, { ...(await readDoc(dir, 'x')), body })
    await rewrite(w.a, 'A wrote this.\n')
    await rewrite(w.b, 'B wrote this.\n')
    const outcome = await both(
      w,
      { binder: [folder('F', [doc('x'), doc('a')]), first] },
      { binder: [folder('F', [doc('x'), doc('b')]), first] }
    )
    if (outcome.status !== 'conflicts') throw new Error(outcome.status)
    expect(outcome.conflicts.map((c) => c.path)).toEqual(['documents/x.md'])
    await resolveSyncConflicts(
      w.a,
      { choices: [{ path: 'documents/x.md', resolution: 'mine' }], pinned: outcome.heads },
      w.transport
    )
    expect(outline((await dataAt(w.a)).binder)).toBe('F(x a b) first')
  })

  it('keeps a binder change saved while the sync was still fetching', async () => {
    const w = await level([folder('F', [doc('x')])])
    const first = await FIRST(w.a)
    await setProject(w.b, { binder: [folder('F', [doc('x'), doc('b')]), first] })
    await syncProject(w.b, w.transport)
    await setProject(w.a, { binder: [folder('F', [doc('x'), doc('a')]), first] })
    const slow: SyncTransport = {
      ...w.transport,
      async fetchMainHead(dir) {
        const head = await w.transport.fetchMainHead(dir)
        await saveProject(dir, {
          ...(await dataAt(dir)),
          binder: [folder('F', [doc('x'), doc('a')]), folder('Late'), first]
        })
        return head
      }
    }
    expect((await syncProject(w.a, slow)).status).toBe('merged')
    expect(outline((await dataAt(w.a)).binder)).toBe('F(x a b) Late() first')
  })
})
