import type { ProjectData } from '../../shared/types'

/**
 * Whether the text of a `project.json` is a WyrmStar project's. Other tools
 * keep a file by that name too, so it is judged by what is in it: every
 * project has a binder, and nothing else's file does.
 */
export function isProjectFile(raw: string): boolean {
  try {
    return Array.isArray((JSON.parse(raw) as Partial<ProjectData> | null)?.binder)
  } catch {
    return false
  }
}
