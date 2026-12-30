/**
 * F-53: a new novel kept on GitHub from the moment it is made.
 */

/** "My First Novel" → "my-first-novel": lowercase, dashed, never empty. */
export function spaceNameFor(title: string): string {
  const slug = title
    // "Été" is "ete", not "t": the letter is kept and only its accent goes.
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'project'
}

const KEY = 'wyrmstar.newProjectOnGithub'

/**
 * Whether the last new project was to be kept on GitHub. Off until the
 * writer has once chosen it: a novel leaves this computer only when asked.
 */
export function lastGithubChoice(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'yes'
  } catch {
    return false
  }
}

export function rememberGithubChoice(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? 'yes' : 'no')
  } catch {
    // Only a convenience: the box is there to tick next time.
  }
}
