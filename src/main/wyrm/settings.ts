import { promises as fsp } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

import type {
  AppearanceSettings,
  PrintSettings,
  RecentProject,
  StatsSettings
} from '../../shared/types'
import {
  DEFAULT_APPEARANCE,
  DEFAULT_PRINT,
  DEFAULT_STATS,
  SAVE_EVERY_CHOICES
} from '../../shared/types'
import { randomUUID } from 'node:crypto'
import { guessRemovable } from '../../shared/removable'
import type {
  BackupSettings,
  BackupTarget,
  SaveSettingsPatch,
  WindowGeometry
} from '../../shared/types'

/** F-24: how many recently-opened projects the home screen offers. */
const RECENT_PROJECTS_LIMIT = 8

/** Per-project sync bookkeeping. The remote URL itself lives in .git/config. */
export interface SyncProjectSettings {
  mode: 'unset' | 'local-only' | 'github'
  lastSyncAt: number | null
  pendingSync: boolean
}

interface AppSettings {
  lastProjectPath?: string
  /** Backup configuration per project path — different novels, different drives. */
  backups?: Record<string, BackupSettings>
  /** F-41: where each project's window was last left, by project path. */
  windows?: Record<string, WindowGeometry>
  /** F-54: where the second window was last left, on whichever monitor. */
  companionBounds?: WindowGeometry
  /** GitHub OAuth app client id — public identifier, one-time app setup. */
  syncClientId?: string
  /** OAuth token, safeStorage-encrypted when the OS keychain is available. */
  githubToken?: string
  githubLogin?: string
  syncProjects?: Record<string, SyncProjectSettings>
  /** Palette, accents and page geometry — app-level, follows the writer. */
  appearance?: Partial<AppearanceSettings>
  /** Daily goal and counting mode. App-level like appearance: a writing habit
   *  belongs to the writer, not to one manuscript. The counts themselves are
   *  not stored here — they are derived from each project's git history. */
  stats?: Partial<StatsSettings>
  /** F-38: auto-print and the chosen printer — app-level, like appearance. */
  print?: Partial<PrintSettings>
  /** F-24: most-recent first, capped at RECENT_PROJECTS_LIMIT. Outlives
   *  `lastProjectPath` being cleared on close — closing a project removes it
   *  from auto-reopen, not from the list a writer picks it back up from. */
  recentProjects?: RecentProject[]
}

const NO_BACKUP: BackupSettings = { targets: [], auto: false }
const NO_SYNC: SyncProjectSettings = { mode: 'unset', lastSyncAt: null, pendingSync: false }

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export async function readSettings(): Promise<AppSettings> {
  try {
    return JSON.parse(await fsp.readFile(settingsFile(), 'utf8')) as AppSettings
  } catch {
    return {}
  }
}

/** Windows refuses a rename over a file something has open for a moment (a
 *  virus scanner, a backup), so it is tried again before it is a failure. */
async function replace(from: string, to: string): Promise<void> {
  for (const wait of [20, 80, 250]) {
    try {
      return await fsp.rename(from, to)
    } catch {
      await new Promise((done) => setTimeout(done, wait))
    }
  }
  await fsp.rename(from, to)
}

let writing: Promise<unknown> = Promise.resolve()

/**
 * One write at a time, each into a file beside it and then renamed over it.
 * The second window (F-54) writes where it has been put whenever it stops
 * moving, which can be as anything else is writing here, or as the app quits:
 * written in place, the file was left empty, and with it went the recent
 * projects, the backups and the GitHub sign-in.
 */
export function writeSettings(patch: Partial<AppSettings>): Promise<void> {
  const next = writing
    .catch(() => undefined)
    .then(async () => {
      const current = await readSettings()
      const staging = `${settingsFile()}.new`
      await fsp.writeFile(staging, JSON.stringify({ ...current, ...patch }, null, 2), 'utf8')
      await replace(staging, settingsFile())
    })
  writing = next
  return next
}

export async function readAppearance(): Promise<AppearanceSettings> {
  const settings = await readSettings()
  // Merged over the defaults rather than replacing them, so a settings file
  // written by an older build keeps working when new fields appear.
  const appearance = { ...DEFAULT_APPEARANCE, ...settings.appearance }
  // I-09: 'nes' briefly meant the red-on-near-black CRT palette, now called
  // Virtual Wyrm — the genuine NES palette added afterward is 'famicom'
  // instead, precisely so this value stays retired and safe to remap.
  if ((settings.appearance?.palette as string | undefined) === 'nes') {
    appearance.palette = 'virtualwyrm'
  }
  return appearance
}

export async function writeAppearance(
  patch: Partial<AppearanceSettings>
): Promise<AppearanceSettings> {
  const next = { ...(await readAppearance()), ...patch }
  await writeSettings({ appearance: next })
  return next
}

export async function readStatsSettings(): Promise<StatsSettings> {
  const settings = await readSettings()
  return { ...DEFAULT_STATS, ...settings.stats }
}

export async function writeStatsSettings(patch: Partial<StatsSettings>): Promise<StatsSettings> {
  const next = { ...(await readStatsSettings()), ...patch }
  await writeSettings({ stats: next })
  return next
}

export async function readPrintSettings(): Promise<PrintSettings> {
  const settings = await readSettings()
  return { ...DEFAULT_PRINT, ...settings.print }
}

export async function writePrintSettings(patch: Partial<PrintSettings>): Promise<PrintSettings> {
  const next = { ...(await readPrintSettings()), ...patch }
  await writeSettings({ print: next })
  return next
}

export async function readSyncProject(projectPath: string): Promise<SyncProjectSettings> {
  const settings = await readSettings()
  return settings.syncProjects?.[projectPath] ?? NO_SYNC
}

export async function writeSyncProject(
  projectPath: string,
  patch: Partial<SyncProjectSettings>
): Promise<SyncProjectSettings> {
  const settings = await readSettings()
  const next: SyncProjectSettings = {
    ...NO_SYNC,
    ...settings.syncProjects?.[projectPath],
    ...patch
  }
  await writeSettings({ syncProjects: { ...settings.syncProjects, [projectPath]: next } })
  return next
}

/**
 * The single-target shape this setting had before F-40. Read, never written.
 */
interface LegacyBackupSettings {
  path?: string | null
  auto?: boolean
  lastBackupAt?: number | null
}

/**
 * Upgrades a pre-F-40 backup setting in place. Migration happens on read
 * rather than in a one-shot pass because there is no moment we control when
 * every project's settings are loaded — a writer may open a project that has
 * not been touched since before the upgrade, months from now.
 *
 * Losing a configured backup location here would quietly leave a project with
 * no second copy while the app still claimed one existed, so the legacy path
 * is carried over with its last-backup time intact rather than being reset.
 */
function migrate(stored: (BackupSettings & LegacyBackupSettings) | undefined): BackupSettings {
  if (stored == null) return NO_BACKUP
  if (Array.isArray(stored.targets)) {
    // Each optional field carried through or this read would drop it, and the
    // next write of anything (a backup's time) would lose the writer's choice.
    const order = Array.isArray(stored.order) ? { order: stored.order } : {}
    const every =
      typeof stored.everyMinutes === 'number' ? { everyMinutes: stored.everyMinutes } : {}
    const send =
      typeof stored.sendToGithub === 'boolean' ? { sendToGithub: stored.sendToGithub } : {}
    return { targets: stored.targets, auto: stored.auto ?? false, ...order, ...every, ...send }
  }
  const targets: BackupTarget[] =
    typeof stored.path === 'string' && stored.path.length > 0
      ? [{ id: randomUUID(), path: stored.path, lastBackupAt: stored.lastBackupAt ?? null }]
      : []
  return { targets, auto: stored.auto ?? false }
}

export async function readBackupSettings(projectPath: string): Promise<BackupSettings> {
  const settings = await readSettings()
  return migrate(settings.backups?.[projectPath])
}

export async function writeBackupSettings(
  projectPath: string,
  patch: Partial<BackupSettings>
): Promise<BackupSettings> {
  const settings = await readSettings()
  // Migrate before patching, so a patch landing on a legacy record does not
  // drop the target it already had.
  const next: BackupSettings = { ...migrate(settings.backups?.[projectPath]), ...patch }
  await writeSettings({ backups: { ...settings.backups, [projectPath]: next } })
  return next
}

/** Replaces one target's fields, leaving every other target untouched. */
export async function updateBackupTarget(
  projectPath: string,
  targetId: string,
  patch: Partial<Omit<BackupTarget, 'id'>>
): Promise<BackupSettings> {
  const current = await readBackupSettings(projectPath)
  return writeBackupSettings(projectPath, {
    targets: current.targets.map((t) => (t.id === targetId ? { ...t, ...patch } : t))
  })
}

export async function addBackupTarget(projectPath: string, path: string): Promise<BackupSettings> {
  const current = await readBackupSettings(projectPath)
  // Adding a location twice would mirror to it twice per checkpoint and show
  // it twice in the panel; treat a repeat add as a no-op.
  if (current.targets.some((t) => t.path === path)) return current
  return writeBackupSettings(projectPath, {
    targets: [
      ...current.targets,
      {
        id: randomUUID(),
        path,
        lastBackupAt: null,
        // The first guess (F-50 step 4); the writer can change it on the card.
        removable: guessRemovable(path, process.env.SystemDrive)
      }
    ]
  })
}

export async function removeBackupTarget(
  projectPath: string,
  targetId: string
): Promise<BackupSettings> {
  const current = await readBackupSettings(projectPath)
  return writeBackupSettings(projectPath, {
    targets: current.targets.filter((t) => t.id !== targetId)
  })
}

/**
 * F-50 step 3: the Settings tab's choices, checked here because they arrive
 * over IPC: an interval that is not one of the choices is refused rather than
 * stored, since a zero or a fraction would make the autosave timer spin.
 */
export async function writeSaveSettings(
  projectPath: string,
  patch: SaveSettingsPatch
): Promise<BackupSettings> {
  const clean: SaveSettingsPatch = {}
  if (typeof patch.auto === 'boolean') clean.auto = patch.auto
  if (typeof patch.sendToGithub === 'boolean') clean.sendToGithub = patch.sendToGithub
  if (patch.everyMinutes !== undefined) {
    if (!(SAVE_EVERY_CHOICES as readonly number[]).includes(patch.everyMinutes as number)) {
      throw new Error(`A save point every ${String(patch.everyMinutes)} minutes is not a choice.`)
    }
    clean.everyMinutes = patch.everyMinutes
  }
  return writeBackupSettings(projectPath, clean)
}

export async function readWindowGeometry(projectPath: string): Promise<WindowGeometry | null> {
  const settings = await readSettings()
  return settings.windows?.[projectPath] ?? null
}

export async function writeWindowGeometry(
  projectPath: string,
  geometry: WindowGeometry
): Promise<void> {
  const settings = await readSettings()
  await writeSettings({ windows: { ...settings.windows, [projectPath]: geometry } })
}

export async function clearWindowGeometry(projectPath: string): Promise<void> {
  const settings = await readSettings()
  const windows = { ...settings.windows }
  delete windows[projectPath]
  await writeSettings({ windows })
}

export async function readRecentProjects(): Promise<RecentProject[]> {
  const settings = await readSettings()
  return settings.recentProjects ?? []
}

/** F-24: called on every successful open/create — moves `path` to the front,
 *  refreshing its title in case the project was renamed since. */
export async function touchRecentProject(path: string, title: string): Promise<void> {
  const settings = await readSettings()
  const rest = (settings.recentProjects ?? []).filter((p) => p.path !== path)
  const next: RecentProject[] = [
    { path, title, openedAt: new Date().toISOString() },
    ...rest
  ].slice(0, RECENT_PROJECTS_LIMIT)
  await writeSettings({ recentProjects: next })
}

/** F-24: a project deleted or moved from disk drops off the list the next
 *  time it fails to open, rather than sitting there as a dead row forever. */
export async function removeRecentProject(path: string): Promise<void> {
  const settings = await readSettings()
  await writeSettings({
    recentProjects: (settings.recentProjects ?? []).filter((p) => p.path !== path)
  })
}
