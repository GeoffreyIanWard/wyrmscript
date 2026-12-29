import { afterEach, describe, expect, it, vi } from 'vitest'
import { promises as fsp } from 'node:fs'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import git from 'isomorphic-git'
import {
  arriveNamed,
  enclosingProject,
  folderNameFor,
  freeProjectPath,
  projectWithRemote,
  sameRemote
} from '../src/main/wyrm/projectPlace'
import { cloneProject } from '../src/main/wyrm/clone'
import { backupProject, restoreBackup } from '../src/main/wyrm/backup'
import { setRemoteUrl, syncProject, type SyncTransport } from '../src/main/wyrm/sync'
import { commitAll } from '../src/main/wyrm/git'
import { createProject, openProject as readProject } from '../src/main/wyrm/project'
import type { ProjectData } from '../src/shared/types'

/**
 * I-24: a new project's folder is named for the novel, and the writer is
 * asked only which folder it goes in. A project brought down from GitHub or
 * restored from a backup is named for the title inside it, which is known
 * only once it has arrived — so it arrives under a working name and is
 * renamed. Run against real repositories, as the clone and restore are.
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

const entries = async (dir: string): Promise<string[]> => (await fsp.readdir(dir)).sort()

describe('a project folder’s name', () => {
  it('is the novel’s title, as written', () => {
    expect(folderNameFor('The Wyrm of Winter')).toBe('The Wyrm of Winter')
    expect(folderNameFor('  Café   au   lait ')).toBe('Café au lait')
  })

  it('replaces what no disk accepts in a name, and what Windows refuses at its end', () => {
    expect(folderNameFor('Book 1: The Wyrm / Part "II"?')).toBe('Book 1- The Wyrm - Part -II--')
    expect(folderNameFor('Tabs\tand\nlines')).toBe('Tabs and lines')
    expect(folderNameFor('Ends with dots...')).toBe('Ends with dots')
    expect(folderNameFor('a\\b*c<d>e|f')).toBe('a-b-c-d-e-f')
  })

  it('sets apart a name Windows keeps for itself, and is never empty', () => {
    expect(folderNameFor('Con')).toBe('Con novel')
    expect(folderNameFor('lpt1')).toBe('lpt1 novel')
    expect(folderNameFor('Console')).toBe('Console')
    expect(folderNameFor('')).toBe('Untitled Novel')
    expect(folderNameFor('   ')).toBe('Untitled Novel')
    expect(folderNameFor('///')).toBe('Untitled Novel')
    expect(folderNameFor('...')).toBe('Untitled Novel')
  })

  it('is cut to a hundred characters', () => {
    expect(folderNameFor('x'.repeat(300))).toHaveLength(100)
    // The cut can land just after a dot, which Windows refuses at the end.
    expect(folderNameFor(`${'x'.repeat(99)}. And more`)).toBe('x'.repeat(99))
  })

  it('fits a disk that counts bytes, without splitting a character (I-25)', () => {
    // Three bytes a character: a hundred of them are too long for the 255
    // bytes a Mac or Linux disk allows, once ".wyrm" is added.
    const japanese = folderNameFor('冬'.repeat(90))
    expect(Buffer.byteLength(`${japanese} 999.wyrm`)).toBeLessThanOrEqual(255)
    expect(japanese).toMatch(/^冬{60,}$/)
    expect(folderNameFor('🐉'.repeat(90))).toMatch(/^(🐉){50}$/u)
  })

  it('never starts with a dot, which would hide the folder (I-25)', () => {
    expect(folderNameFor('...And Then There Were None')).toBe('And Then There Were None')
    expect(folderNameFor('. . .hidden')).toBe('hidden')
  })
})

describe('a free place for it', () => {
  it('is the name itself, or the first numbered one nothing is using', async () => {
    const dir = await tmp('wyrm-place-')
    expect(await freeProjectPath(dir, 'Winter')).toBe(join(dir, 'Winter.wyrm'))
    await fsp.mkdir(join(dir, 'Winter.wyrm'))
    expect(await freeProjectPath(dir, 'Winter')).toBe(join(dir, 'Winter 2.wyrm'))
    // A file by that name is in the way too, not only a folder.
    await fsp.writeFile(join(dir, 'Winter 2.wyrm'), '')
    expect(await freeProjectPath(dir, 'Winter')).toBe(join(dir, 'Winter 3.wyrm'))
  })
})

describe('a folder that is another project’s (I-25)', () => {
  it('is found from the project’s own folder and from anywhere inside it', async () => {
    const dir = await tmp('wyrm-inside-')
    const winter = join(dir, 'Winter.wyrm')
    await createProject(winter, 'Winter')
    expect(await enclosingProject(winter)).toBe(winter)
    expect(await enclosingProject(join(winter, 'documents'))).toBe(winter)
    expect(await enclosingProject(dir)).toBeNull()
  })

  it('is not mistaken for another tool’s folder with a project.json in it', async () => {
    const dir = await tmp('wyrm-inside-')
    await fsp.writeFile(join(dir, 'project.json'), '{"name":"some-website"}')
    expect(await enclosingProject(dir)).toBeNull()
    // A project whose file cannot be read is still a project.
    const broken = join(dir, 'Broken.wyrm')
    await fsp.mkdir(broken)
    await fsp.writeFile(join(broken, 'project.json'), '{')
    expect(await enclosingProject(broken)).toBe(broken)
  })
})

/** A stand-in for a clone or a restore: a project, under whatever title. */
const makes =
  (title: string) =>
  async (working: string): Promise<ProjectData> =>
    (await createProject(working, title)).data

describe('a project that arrives', () => {
  it('is named for the novel inside it, in the folder chosen, with nothing left behind', async () => {
    const dir = await tmp('wyrm-arrive-')
    const { path, data } = await arriveNamed(dir, makes('The Wyrm of Winter'))
    expect(path).toBe(join(dir, 'The Wyrm of Winter.wyrm'))
    expect(data.title).toBe('The Wyrm of Winter')
    expect((await readProject(path)).data.title).toBe('The Wyrm of Winter')
    expect(await entries(dir)).toEqual(['The Wyrm of Winter.wyrm'])
  })

  it('sits beside a copy already there, rather than in it', async () => {
    const dir = await tmp('wyrm-arrive-')
    await arriveNamed(dir, makes('Winter'))
    const second = await arriveNamed(dir, makes('Winter'))
    expect(second.path).toBe(join(dir, 'Winter 2.wyrm'))
    expect(await entries(dir)).toEqual(['Winter 2.wyrm', 'Winter.wyrm'])
  })

  it('takes its working folder with it when it fails, however far it got', async () => {
    const dir = await tmp('wyrm-arrive-')
    await expect(
      arriveNamed(dir, async (working) => {
        await createProject(working, 'Half made')
        throw new Error('That GitHub copy does not contain a WyrmStar project.')
      })
    ).rejects.toThrow('does not contain a WyrmStar project')
    expect(await entries(dir)).toEqual([])
  })

  it('waits out a file held for a moment by a scanner, keeping what arrived (I-25)', async () => {
    const dir = await tmp('wyrm-arrive-')
    const held = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
    const rename = vi.spyOn(fsp, 'rename').mockRejectedValueOnce(held).mockRejectedValueOnce(held)
    try {
      const { path } = await arriveNamed(dir, makes('Winter'))
      expect(path).toBe(join(dir, 'Winter.wyrm'))
      expect(rename).toHaveBeenCalledTimes(3)
    } finally {
      rename.mockRestore()
    }
    expect(await entries(dir)).toEqual(['Winter.wyrm'])
  })

  it('gives a title no disk accepts a name it does', async () => {
    const dir = await tmp('wyrm-arrive-')
    const { path } = await arriveNamed(dir, makes('Act I: Winter'))
    expect(path).toBe(join(dir, 'Act I- Winter.wyrm'))
  })
})

/* ---------- for real: brought down from GitHub, restored from a backup ---------- */

async function copyObjects(fromGitDir: string, toGitDir: string): Promise<void> {
  await fsp.cp(join(fromGitDir, 'objects'), join(toGitDir, 'objects'), {
    recursive: true,
    force: false,
    errorOnExist: false
  })
}

function fakeTransport(remoteGitDir: string): SyncTransport {
  return {
    async fetchMainHead(dir: string): Promise<string | null> {
      const oid = await git
        .resolveRef({ fs, gitdir: remoteGitDir, ref: 'refs/heads/main' })
        .catch(() => null)
      if (oid) {
        await copyObjects(remoteGitDir, join(dir, '.git'))
        await git.writeRef({ fs, dir, ref: 'refs/remotes/origin/main', value: oid, force: true })
      }
      return oid
    },
    async push(dir: string, refs: string[]): Promise<void> {
      for (const ref of refs) {
        const local = await git.resolveRef({ fs, dir, ref })
        await copyObjects(join(dir, '.git'), remoteGitDir)
        await git.writeRef({ fs, gitdir: remoteGitDir, ref, value: local, force: true })
      }
    }
  }
}

describe('bringing a novel down, or restoring one', () => {
  it('names one from GitHub for its title, not for the space it was kept in', async () => {
    // On the first computer the folder was "draft-two", and the space on
    // GitHub "novel": neither is what the book is called.
    const a = join(await tmp('wyrm-gh-a-'), 'draft-two.wyrm')
    await createProject(a, 'The Wyrm of Winter')
    await commitAll(a, 'First draft')
    const remote = join(await tmp('wyrm-gh-remote-'), 'novel.git')
    await git.init({ fs, bare: true, gitdir: remote, defaultBranch: 'main' })
    const transport = fakeTransport(remote)
    expect((await syncProject(a, transport)).status).toBe('pushed')

    const dir = await tmp('wyrm-gh-b-')
    const url = 'https://github.com/demo/novel.git'
    const { path } = await arriveNamed(dir, (working) => cloneProject(working, url, transport))
    expect(path).toBe(join(dir, 'The Wyrm of Winter.wyrm'))
    expect(await entries(dir)).toEqual(['The Wyrm of Winter.wyrm'])
    // Still a working repository after the move, linked to where it came from.
    expect(await projectWithRemote(url, [path])).toBe(path)
    expect((await git.log({ fs, dir: path, ref: 'main' })).length).toBeGreaterThan(0)

    // A space with no project in it leaves nothing behind.
    const empty = join(await tmp('wyrm-gh-empty-'), 'empty.git')
    await git.init({ fs, bare: true, gitdir: empty, defaultBranch: 'main' })
    await expect(
      arriveNamed(dir, (working) => cloneProject(working, url, fakeTransport(empty)))
    ).rejects.toThrow()
    expect(await entries(dir)).toEqual(['The Wyrm of Winter.wyrm'])
  })

  it('names a restored copy for the novel, beside the original as "2"', async () => {
    const root = await tmp('wyrm-bk-')
    const original = join(root, 'The Wyrm of Winter.wyrm')
    await createProject(original, 'The Wyrm of Winter')
    await commitAll(original, 'First draft')
    const backup = join(await tmp('wyrm-bk-dst-'), 'card.git')
    await backupProject(original, backup)

    const { path, data } = await arriveNamed(root, (working) => restoreBackup(backup, working))
    expect(data.title).toBe('The Wyrm of Winter')
    expect(path).toBe(join(root, 'The Wyrm of Winter 2.wyrm'))
    expect((await readProject(path)).data.title).toBe('The Wyrm of Winter')
  })
})

describe('a space already on this computer', () => {
  it('is the same address, whatever form it is written in', () => {
    const a = 'https://github.com/Demo/Winter.git'
    expect(sameRemote(a, 'https://github.com/demo/winter')).toBe(true)
    expect(sameRemote(a, 'https://x-access-token:abc@github.com/demo/winter.git/')).toBe(true)
    expect(sameRemote(a, 'github.com/demo/winter')).toBe(true)
    expect(sameRemote(a, 'https://github.com/demo/winter-two.git')).toBe(false)
    expect(sameRemote(a, 'https://github.com/other/winter.git')).toBe(false)
    expect(sameRemote('', '')).toBe(false)
  })

  it('is found among the projects here by their remote, passing over any that have gone', async () => {
    const root = await tmp('wyrm-remote-')
    const one = join(root, 'One.wyrm')
    const two = join(root, 'Two.wyrm')
    await createProject(one, 'One')
    await createProject(two, 'Two')
    await setRemoteUrl(one, 'https://github.com/demo/one.git')
    await setRemoteUrl(two, 'https://github.com/demo/two.git')
    const gone = join(root, 'Gone.wyrm')
    expect(await projectWithRemote('https://github.com/demo/two', [gone, root, one, two])).toBe(two)
    expect(await projectWithRemote('https://github.com/demo/three', [one, two])).toBeNull()
  })
})
