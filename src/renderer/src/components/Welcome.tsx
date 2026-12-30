import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'
import { useWyrm } from '../store'
import { errorMessage } from '../lib/errors'
import { lastGithubChoice, rememberGithubChoice } from '../lib/githubCopy'
import { GithubCopyChoice } from './GithubCopyChoice'
import { WyrmIcon } from './icons'

function recentDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function Welcome({
  onCloneFromGithub,
  githubOpen = false
}: {
  onCloneFromGithub: () => void
  /** The From GitHub… window is up: the account may have changed once it closes. */
  githubOpen?: boolean
}): JSX.Element {
  const newProject = useWyrm((s) => s.newProject)
  const openProject = useWyrm((s) => s.openProject)
  const openRecentProject = useWyrm((s) => s.openRecentProject)
  const restoreFromBackup = useWyrm((s) => s.restoreFromBackup)
  const recentProjects = useWyrm((s) => s.recentProjects)
  const loadRecentProjects = useWyrm((s) => s.loadRecentProjects)
  const [title, setTitle] = useState('')
  // Kept on GitHub too (F-53)? As in `NewProjectDialog`.
  const [onGithub, setOnGithub] = useState<boolean | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const onAccount = useCallback((found: boolean) => setSignedIn(found), [])
  const [problem, setProblem] = useState<string | null>(null)
  // With no project open there is nowhere else to hear that one could not be
  // made, restored or opened (I-25).
  const [failure, setFailure] = useState<string | null>(null)
  const attempt = (work: () => Promise<unknown>): void => {
    setFailure(null)
    work().catch((err) => setFailure(errorMessage(err)))
  }
  // Named by its title, here; only the folder is asked for (I-24). A press
  // with no title says why rather than doing nothing.
  const create = (): void => {
    if (title.trim() === '') {
      setProblem('Give your novel a title first. Its folder is named for it.')
      return
    }
    const keep = signedIn && (onGithub ?? lastGithubChoice())
    attempt(async () => {
      if ((await newProject(title.trim(), keep)) && signedIn) rememberGithubChoice(keep)
    })
  }

  // F-24: Welcome only ever renders with no project open, which is exactly
  // when the recents list can have gone stale (closing a project, or a
  // recent one having been pruned for no longer existing on disk).
  useEffect(() => {
    void loadRecentProjects()
  }, [loadRecentProjects])

  return (
    <div className="dialog-overlay">
      <div className="dialog welcome">
        <div className="title-bar">
          <span className="title">Welcome to WyrmStar</span>
        </div>
        <div className="dialog-body">
          <div className="about-art">
            <WyrmIcon size={48} />
          </div>
          <div className="about-small" style={{ marginBottom: 16 }}>
            <div>WYRMSTAR</div>
            <div>Nothing is ever truly lost.</div>
          </div>
          {recentProjects.length > 0 && (
            <fieldset className="fieldset">
              <legend>RECENT</legend>
              {recentProjects.map((p) => (
                <div
                  key={p.path}
                  className="welcome-recent-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => void openRecentProject(p.path)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return
                    e.preventDefault()
                    void openRecentProject(p.path)
                  }}
                >
                  <span className="row-title">{p.title}</span>
                  <span className="welcome-recent-date">{recentDate(p.openedAt)}</span>
                </div>
              ))}
            </fieldset>
          )}
          <fieldset className="fieldset">
            <legend>NEW PROJECT</legend>
            <div className="control-row">
              <input
                className="text-field"
                placeholder="Title of your novel"
                aria-label="Title of your novel"
                aria-invalid={problem != null}
                aria-describedby={problem != null ? 'welcome-title-problem' : undefined}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  setProblem(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') create()
                }}
              />
              <button type="button" className="btn" onClick={create}>
                Create…
              </button>
            </div>
            {problem != null && (
              <div id="welcome-title-problem" className="error-text" role="alert">
                {problem}
              </div>
            )}
            <GithubCopyChoice
              title={title}
              on={onGithub}
              recheck={githubOpen}
              onAccount={onAccount}
              onToggle={setOnGithub}
            />
          </fieldset>
          {failure != null && (
            <div className="error-text" role="alert">
              {failure}
            </div>
          )}
        </div>
        <div className="dialog-buttons">
          {/* The moment a backup matters most is the moment there is no project
              to reach it through — so restore has to live out here too. */}
          {/* Same reasoning as restore: the moment you most need to bring a
              novel down from GitHub is when this machine has no project on it
              at all, so it has to be reachable from here. */}
          <button type="button" className="btn" onClick={onCloneFromGithub}>
            From GitHub…
          </button>
          <button type="button" className="btn" onClick={() => attempt(restoreFromBackup)}>
            Restore from Backup…
          </button>
          <button type="button" className="btn default" onClick={() => attempt(openProject)}>
            Open Project…
          </button>
        </div>
      </div>
    </div>
  )
}
