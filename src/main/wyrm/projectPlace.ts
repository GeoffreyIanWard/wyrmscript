import { promises as fsp } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { ProjectData } from '../../shared/types'
import { getRemoteUrl } from './sync'

/**
 * Where a new project's folder goes, and what it is called (I-24). The
 * writer chooses only the folder it goes in; the project's own folder is
 * named for the novel — the title typed for a new one, or the title inside
 * one brought down from GitHub or restored from a backup. Asking for a name
 * a project already has only invites a wrong one.
 */

/** A project folder's extension. */
const WYRM = '.wyrm'

/** Windows' reserved device names, which no folder may take. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/**
 * A project's folder name from its title: what the writer called the novel,
 * with the characters no disk accepts in a name replaced, the trailing dots
 * and spaces Windows refuses taken off, and a name Windows keeps for itself
 * set apart. Never empty.
 */
export function folderNameFor(title: string): string {
  const cleaned = title
    // Tabs and line breaks are spaces; any other control character, and
    // what Windows or the Mac will not have in a name, a hyphen.
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 100)
    .trim()
  if (cleaned === '' || /^-+$/.test(cleaned)) return 'Untitled Novel'
  return RESERVED.test(cleaned) ? `${cleaned} novel` : cleaned
}

async function taken(path: string): Promise<boolean> {
  return fsp
    .lstat(path)
    .then(() => true)
    .catch(() => false)
}

/**
 * The first of `<name>.wyrm`, `<name> 2.wyrm`, `<name> 3.wyrm`… in `dir`
 * that nothing is using — a second copy sits beside the first, never in it.
 */
export async function freeProjectPath(dir: string, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const path = join(dir, `${n === 1 ? name : `${name} ${n}`}${WYRM}`)
    if (!(await taken(path))) return path
  }
}

/**
 * Make a project whose title is known only once it has arrived — brought
 * down from GitHub, or restored from a backup — under a hidden working name
 * in the chosen folder, then give it its own: the novel's title, or the
 * first free name like it. The working folder is on the same disk as the
 * final one, so the rename is a move of nothing.
 *
 * Anything that fails takes the working folder with it, `make`'s own
 * failures included: a half-made project is never left behind, hidden or
 * not.
 */
export async function arriveNamed(
  dir: string,
  make: (workingPath: string) => Promise<ProjectData>
): Promise<{ path: string; data: ProjectData }> {
  const working = join(dir, `.wyrmstar-arriving-${randomUUID()}`)
  try {
    const data = await make(working)
    const path = await freeProjectPath(dir, folderNameFor(data.title ?? ''))
    await fsp.rename(working, path)
    return { path, data }
  } catch (err) {
    await fsp.rm(working, { recursive: true, force: true }).catch(() => undefined)
    throw err
  }
}

/**
 * Two addresses of the same space on GitHub: the same host and path, case
 * aside, whether or not one carries a user, a token, `.git` or a trailing
 * slash.
 */
export function sameRemote(a: string, b: string): boolean {
  const key = (url: string): string =>
    url
      .trim()
      .replace(/^[a-z+]+:\/\//i, '')
      .replace(/^[^@/]*@/, '')
      .replace(/\/+$/, '')
      .replace(/\.git$/i, '')
      .toLowerCase()
  return key(a) !== '' && key(a) === key(b)
}

/**
 * The project on this computer linked to that space, if there is one: the
 * first of `paths` (the recent projects, which every open one is among)
 * whose remote is the same address. A path that has gone, or is not a
 * repository, is passed over.
 */
export async function projectWithRemote(url: string, paths: string[]): Promise<string | null> {
  for (const path of paths) {
    // No remote for a path that has gone: `getRemoteUrl` never throws.
    const remote = await getRemoteUrl(path)
    if (remote && sameRemote(remote, url)) return path
  }
  return null
}
