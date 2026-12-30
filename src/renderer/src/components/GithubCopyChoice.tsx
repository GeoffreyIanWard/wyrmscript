import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { api } from '../lib/api'
import { lastGithubChoice, spaceNameFor } from '../lib/githubCopy'

/**
 * F-53: offered wherever a blank novel is named, once this computer is
 * signed in to GitHub — a private space made for it, and the novel sent
 * there, as part of making it. With nobody signed in it draws nothing.
 *
 * `on` is null until the writer has answered, and then stands for the last
 * answer they gave; `onAccount` says whether there is an account to use.
 */
export function GithubCopyChoice({
  title,
  on,
  disabled = false,
  recheck,
  onAccount,
  onToggle
}: {
  title: string
  on: boolean | null
  disabled?: boolean
  /** Changes when the account may have: a sign-in window over this one closed. */
  recheck?: unknown
  onAccount: (signedIn: boolean) => void
  onToggle: (on: boolean) => void
}): JSX.Element | null {
  const [login, setLogin] = useState<string | null>(null)
  useEffect(() => {
    let gone = false
    void api
      .getGithubAccount()
      .then((account) => account.login)
      .catch(() => null)
      .then((found) => {
        if (gone) return
        setLogin(found)
        onAccount(found != null)
      })
    return () => {
      gone = true
    }
  }, [recheck, onAccount])

  if (login == null) return null
  const ticked = on ?? lastGithubChoice()
  return (
    <div className="github-copy-choice">
      <button
        type="button"
        role="checkbox"
        aria-checked={ticked}
        aria-describedby="github-copy-hint"
        disabled={disabled}
        className="control-row"
        onClick={() => onToggle(!ticked)}
      >
        <span className={`check${ticked ? ' on' : ''}`} />
        <span>Keep a private copy on GitHub</span>
      </button>
      <div id="github-copy-hint" className="dialog-hint">
        {ticked
          ? `A private space${title.trim() === '' ? '' : ` named “${spaceNameFor(title)}”`} is made for it in ${login}’s account. It is sent there at once, and again at every save point.`
          : `You are signed in as ${login}. You can also add GitHub later, under Save To….`}
      </div>
    </div>
  )
}
