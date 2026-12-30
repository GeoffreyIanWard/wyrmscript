import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX, RefObject } from 'react'
import { useWyrm } from '../store'
import { useFocusTrap } from '../lib/useFocusTrap'
import { afterKeysUp } from '../lib/keys'
import { errorMessage } from '../lib/errors'
import { lastGithubChoice, rememberGithubChoice } from '../lib/githubCopy'
import { BringDownPanel } from './BringDownPanel'
import { GithubCopyChoice } from './GithubCopyChoice'

type Step = 'choose' | 'blank' | 'github'

/**
 * I-24: File → New Project… asks first what kind of new project — a blank
 * one, one brought down from GitHub, or one restored from a backup — as the
 * home screen does, rather than going straight to naming a blank novel.
 * Bringing one down from GitHub used to live only under Restore From…,
 * where nobody starting a project would look.
 *
 * Only a blank novel is named, here, by its title. A project from GitHub
 * or a backup already has its name; every way asks only which folder it
 * goes in, and every way opens it beside what is open.
 */
export function NewProjectDialog({
  onClose,
  startForGithub = false
}: {
  onClose: () => void
  /** Open at the title, for a novel to be kept on GitHub (from the home screen's list). */
  startForGithub?: boolean
}): JSX.Element {
  const trapRef = useFocusTrap<HTMLDivElement>(onClose)
  const newProject = useWyrm((s) => s.newProject)
  const restoreFromBackup = useWyrm((s) => s.restoreFromBackup)
  const [step, setStep] = useState<Step>(startForGithub ? 'blank' : 'choose')
  // Whether the blank one was started from GitHub's empty list.
  const [forGithub, setForGithub] = useState(startForGithub)
  // Kept on GitHub too (F-53)? Null until answered here, which then stands
  // for the answer given last time.
  const [onGithub, setOnGithub] = useState<boolean | null>(startForGithub ? true : null)
  const [signedIn, setSignedIn] = useState(false)
  const onAccount = useCallback((found: boolean) => setSignedIn(found), [])
  const [title, setTitle] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const first = useRef<HTMLButtonElement | null>(null)
  const back = useRef<HTMLButtonElement | null>(null)

  // Focus goes to the step's first control once the key that got here is
  // up: opened by Return on File → New Project…, or a choice made with
  // Return, a button focused at once would be handed that Return.
  useEffect(() => {
    if (step === 'choose') afterKeysUp(() => first.current?.focus())
    if (step === 'github') afterKeysUp(() => back.current?.focus())
  }, [step])

  const go = (next: Step, toKeepOnGithub = false): void => {
    setProblem(null)
    setForGithub(toKeepOnGithub)
    if (next === 'blank') setOnGithub(toKeepOnGithub ? true : null)
    setStep(next)
  }

  const create = async (): Promise<void> => {
    if (busy) return
    if (title.trim() === '') {
      setProblem('Give your novel a title first. Its folder is named for it.')
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      // Cancelling the folder picker leaves the dialog as it was.
      const keep = signedIn && (onGithub ?? lastGithubChoice())
      if (await newProject(title.trim(), keep)) {
        if (signedIn) rememberGithubChoice(keep)
        onClose()
      }
    } catch (err) {
      setProblem(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const restore = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      if (await restoreFromBackup()) onClose()
    } catch (err) {
      setProblem(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const choice = (
    label: string,
    hint: string,
    onClick: () => void,
    ref?: RefObject<HTMLButtonElement | null>
  ): JSX.Element => (
    <button
      type="button"
      className="version-row new-project-choice"
      ref={ref}
      disabled={busy}
      onClick={onClick}
    >
      <span className="row-title">{label}</span>
      <span className="new-project-hint">{hint}</span>
    </button>
  )

  return (
    <div className="dialog-overlay" onMouseDown={busy ? undefined : onClose}>
      <div
        className="dialog wide"
        role="dialog"
        aria-label="New project"
        ref={trapRef}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="title-bar">
          <button type="button" aria-label="Close" className="close-box" onClick={onClose} />
          <span className="title">
            {step === 'choose'
              ? 'New Project'
              : step === 'blank'
                ? 'New Blank Project'
                : 'New Project from GitHub'}
          </span>
        </div>
        <div className="dialog-body">
          {step === 'choose' && (
            <fieldset>
              <legend>What kind of project?</legend>
              <div className="version-list new-project-choices">
                {choice(
                  'A Blank Project',
                  'A new novel, started on this computer.',
                  () => go('blank'),
                  first
                )}
                {choice(
                  'From GitHub',
                  'A novel kept on GitHub, brought down here and already connected.',
                  () => go('github')
                )}
                {choice(
                  'From a Backup',
                  'A copy of a novel saved to a drive or card, opened as a project of its own.',
                  () => void restore()
                )}
              </div>
            </fieldset>
          )}
          {step === 'blank' && (
            <fieldset>
              <legend>Title</legend>
              <div className="field-row">
                <input
                  className="text-field"
                  placeholder="Title of your novel"
                  aria-label="Title of your novel"
                  aria-invalid={problem != null}
                  aria-describedby={problem != null ? 'new-project-problem' : undefined}
                  autoFocus
                  value={title}
                  disabled={busy}
                  onChange={(e) => {
                    setTitle(e.target.value)
                    setProblem(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void create()
                  }}
                />
                <button type="button" className="btn" disabled={busy} onClick={() => void create()}>
                  {busy ? 'Creating…' : 'Create…'}
                </button>
              </div>
              <div className="dialog-hint">
                You will be asked which folder to keep it in. Its own folder is made there, named
                for the novel.
              </div>
              <GithubCopyChoice
                title={title}
                on={onGithub}
                disabled={busy}
                onAccount={onAccount}
                onToggle={setOnGithub}
              />
            </fieldset>
          )}
          {step === 'github' && (
            <BringDownPanel
              onBroughtDown={onClose}
              onBusy={setBusy}
              onStartNew={() => go('blank', true)}
            />
          )}
          {problem != null && (
            <div id="new-project-problem" className="error-text" role="alert">
              {problem}
            </div>
          )}
        </div>
        <div className="dialog-buttons">
          {step !== 'choose' && (
            <button
              type="button"
              className="btn"
              ref={back}
              disabled={busy}
              onClick={() => go(step === 'blank' && forGithub ? 'github' : 'choose')}
            >
              Back
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
