import { promises as fsp } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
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
 * How long a name may be. Bytes as well as characters: a Mac or Linux disk
 * allows a name 255 bytes, and a character can take up to four. The room
 * left over is for " 2" and ".wyrm".
 */
const MAX_CHARS = 100
const MAX_BYTES = 200

/** The start of `name` that fits, never ending in half a character. */
function cut(name: string): string {
  let kept = ''
  for (const char of name) {
    const next = kept + char
    if (next.length > MAX_CHARS || Buffer.byteLength(next) > MAX_BYTES) break
    kept = next
  }
  return kept
}

/**
 * A project's folder name from its title: what the writer called the novel,
 * with the characters no disk accepts in a name replaced, the leading dots
 * that would hide the folder and the trailing dots and spaces Windows
 * refuses taken off, and a name Windows keeps for itself set apart. Never
 * empty.
 */
export function folderNameFor(title: string): string {
  const spelled = title
    // Tabs and line breaks are spaces; any other control character, and
    // what Windows or the Mac will not have in a name, a hyphen.
    .replace(/\s+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/^[. ]+/, '')
  // The end is tidied after the cut, which can itself land after a dot.
  const cleaned = cut(spelled).replace(/[. ]+$/, '')
  if (cleaned === '' || /^-+$/.test(cleaned)) return 'Untitled Novel'
  return RESERVED.test(cleaned) ? `${cleaned} novel` : cleaned
}

async function taken(path: string): Promise<boolean> {
  return fsp
    .lstat(path)
    .then(() => true)
    .catch((err: NodeJS.ErrnoException) => {
      // Only "nothing there" is free. Anything else is a folder that cannot
      // be looked in, which is worth saying rather than writing into.
      if (err.code === 'ENOENT') return false
      throw err
    })
}

/**
 * The project `dir` belongs to: `dir` itself, or a folder above it, or null.
 * A project made inside another would be saved into the outer one's history
 * and sent to its drives and GitHub with it (I-25). Other tools keep a
 * `project.json` too, so the file has to be one of ours — or unreadable in a
 * folder named as ours are.
 */
export async function enclosingProject(dir: string): Promise<string | null> {
  for (let at = dir; ; at = dirname(at)) {
    const raw = await fsp.readFile(join(at, 'project.json'), 'utf8').catch(() => null)
    if (raw != null) {
      if (at.toLowerCase().endsWith(WYRM)) return at
      try {
        if (Array.isArray((JSON.parse(raw) as Partial<ProjectData> | null)?.binder)) return at
      } catch {
        // Not ours, as far as anyone can tell.
      }
    }
    if (dirname(at) === at) return null
  }
}

/** What Windows says of a file something else has open. */
const HELD = new Set(['EPERM', 'EACCES', 'EBUSY'])
/** The waits between tries at the rename: about three seconds in all. */
const HELD_WAITS = [50, 100, 200, 400, 800, 1500]

/**
 * Rename, waiting out a virus scanner or a syncing folder that has one of
 * the new files open for a moment: giving up at once would throw away a
 * whole novel that had already arrived (I-25).
 */
async function renameWhenFree(from: string, to: string): Promise<void> {
  for (const wait of HELD_WAITS) {
    try {
      return await fsp.rename(from, to)
    } catch (err) {
      if (!HELD.has((err as NodeJS.ErrnoException).code ?? '')) throw err
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  await fsp.rename(from, to)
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
    await renameWhenFree(working, path)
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
 * first of `paths` (the open projects, then the recent ones — a short list,
 * which an open one can have dropped off) whose remote is the same address. A path that has gone, or is not a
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
