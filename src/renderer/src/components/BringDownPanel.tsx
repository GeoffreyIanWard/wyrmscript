import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { GithubAccount, GithubRepo } from '../../../shared/types'
import { api } from '../lib/api'
import { useWyrm } from '../store'
import { errorMessage } from '../lib/errors'
import { afterKeysUp } from '../lib/keys'
import { GitHubSignIn } from './GitHubSignIn'

/**
 * Bring a project down from GitHub (F-43): the account's novels as a list
 * (only the spaces that hold one, I-26), and a field for an address. Shared by the welcome screen's dialog (a new
 * computer has no project open, so no Save To drawer) and the drawer's
 * Restore from tab (F-50 step 3).
 *
 * **A list and a field**, with the list first. The list is friendlier and
 * needs no new permission — `createPrivateRepo` already used this endpoint —
 * but it can only ever show the signed-in account's own repositories, so the
 * field is what covers a novel shared by a collaborator, or an account the
 * writer is not signed into here. Neither alone is enough.
 *
 * **Signing in happens here.** This is the panel of a new computer, with no
 * project open, and signing in used to live only in Sync, which needs one:
 * the list said "Sign in with GitHub first" with nowhere to do it, and the
 * address field could not reach a private novel either, because cloning
 * goes through the same account (and every space this app makes is private).
 *
 * The folder is chosen *after* this, by the native picker in the main
 * process, because that is the only picker that can offer the real
 * filesystem — the same split restore uses. Only the folder: the project is
 * named for the novel inside it (I-24).
 *
 * **A space already on this computer** is said so before anything is
 * fetched, with the copy that is here to open — a second copy is still one
 * press away, but never made by mistake.
 *
 * **Every answer has a next step** (I-28). A writer who had just signed in
 * was told there were no novels and left with Back and Cancel. An empty list
 * says how a novel comes to be in it, looks again when asked, and goes on to
 * starting one where the host can (`onStartNew`).
 */
export function BringDownPanel({
  onBroughtDown,
  onBusy,
  onStartNew
}: {
  /** A project arrived (the writer did not cancel the folder picker). */
  onBroughtDown: () => void
  /** Told while a project is being brought down, so the host can hold its own buttons. */
  onBusy?: (busy: boolean) => void
  /** Goes on to a new novel to keep on GitHub, where there is none to bring down. */
  onStartNew?: () => void
}): JSX.Element {
  const cloneFromGithub = useWyrm((s) => s.cloneFromGithub)
  const openAdditionalProject = useWyrm((s) => s.openAdditionalProject)
  // The project here already linked to the space asked for, and its address.
  const [here, setHere] = useState<{ path: string; title: string; address: string } | null>(null)
  const openHere = useRef<HTMLButtonElement | null>(null)
  const [account, setAccount] = useState<GithubAccount | null>(null)
  const [justSignedIn, setJustSignedIn] = useState(false)
  const [repos, setRepos] = useState<GithubRepo[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [url, setUrl] = useState('')
  const [busy, setBusyState] = useState(false)
  const setBusy = (value: boolean): void => {
    setBusyState(value)
    onBusy?.(value)
  }
  const [error, setError] = useState<string | null>(null)

  // The account first; the list only once there is one to list.
  // Set on every mount, not just at creation: StrictMode mounts, cleans up
  // and mounts again, and a flag only ever cleared left the dialog showing
  // "Looking…" for good.
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  // The control the writer pressed (Sign in, Look Again) goes as the list
  // comes, so the keyboard is given what replaces it — unless the writer has
  // put it somewhere else meanwhile.
  const next = useRef<HTMLButtonElement | null>(null)
  const giveNext = useRef(false)
  useEffect(() => {
    if (!giveNext.current || (repos == null && listError == null)) return
    giveNext.current = false
    afterKeysUp(() => {
      const at = document.activeElement
      if (at == null || at === document.body) next.current?.focus()
    })
  }, [repos, listError])
  const loadRepos = (): void => {
    setRepos(null)
    setListError(null)
    void api
      .listGithubRepos()
      .then((list) => live.current && setRepos(list))
      // A failed list is reported, not fatal: the field below still works.
      .catch((err) => live.current && setListError(errorMessage(err)))
  }
  useEffect(() => {
    void api
      .getGithubAccount()
      .then((a) => {
        if (!live.current) return
        setAccount(a)
        if (a.login) loadRepos()
      })
      .catch((err) => live.current && setListError(errorMessage(err)))
  }, [])

  const bringDown = async (address: string, secondCopy = false): Promise<void> => {
    if (!address.trim() || busy) return
    setBusy(true)
    setError(null)
    setHere(null)
    try {
      if (!secondCopy) {
        const found = await api.projectWithRemote(address.trim(), useWyrm.getState().openPaths)
        if (found) {
          if (!live.current) return
          setHere({ ...found, address: address.trim() })
          afterKeysUp(() => openHere.current?.focus())
          return
        }
      }
      const opened = await cloneFromGithub(address.trim())
      // Cancelling the folder picker is not a failure — it leaves the dialog
      // exactly as it was, ready for another go.
      if (opened) onBroughtDown()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const openCopyHere = async (path: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (await openAdditionalProject(path)) onBroughtDown()
      else setError('That copy could not be opened. Its folder may have been moved or deleted.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const lookAgain = (isNext: boolean): JSX.Element => (
    <button
      type="button"
      className="btn"
      ref={isNext ? next : undefined}
      disabled={busy}
      onClick={() => {
        giveNext.current = true
        loadRepos()
      }}
    >
      Look Again
    </button>
  )

  return (
    <>
      <fieldset>
        <legend>Your novels on GitHub</legend>
        {account == null && listError == null && <div className="dialog-hint">Looking…</div>}
        {account != null && account.login == null && (
          <>
            <div className="dialog-hint" style={{ marginTop: 0 }}>
              Sign in to see your novels here. It is also how this computer reaches a private one —
              and every space WyrmStar makes is private.
            </div>
            <GitHubSignIn
              clientIdSet={account.clientIdSet}
              onSaveClientId={async (clientId) => {
                const next = await api.setGithubClientId(clientId)
                if (live.current) setAccount(next)
              }}
              onSignedIn={(login) => {
                setAccount({ clientIdSet: true, login })
                setJustSignedIn(true)
                giveNext.current = true
                loadRepos()
              }}
            />
          </>
        )}
        {account?.login != null && (
          <div className="dialog-hint" style={{ marginTop: 0 }}>
            Signed in to GitHub as <strong>{account.login}</strong>
            {justSignedIn ? ' — this computer will remember it.' : '.'}
          </div>
        )}
        {account?.login != null && repos == null && listError == null && (
          <div className="dialog-hint">Looking for your novels…</div>
        )}
        {listError != null && (
          <>
            <div className="dialog-hint">{listError} You can still paste an address below.</div>
            {account?.login != null && (
              <div className="dialog-buttons" style={{ marginTop: 12 }}>
                {lookAgain(true)}
              </div>
            )}
          </>
        )}
        {repos != null && repos.length === 0 && (
          <>
            <div className="dialog-hint">
              None of your spaces on GitHub has a WyrmStar novel in it yet. To see one here, open it
              on the computer it is on and save it to GitHub: File → Save To…, then the GitHub tab.
            </div>
            <div className="dialog-buttons" style={{ marginTop: 12 }}>
              {lookAgain(onStartNew == null)}
              {onStartNew != null && (
                <button
                  type="button"
                  className="btn default"
                  ref={next}
                  disabled={busy}
                  onClick={onStartNew}
                >
                  Start a New Novel…
                </button>
              )}
            </div>
          </>
        )}
        {repos != null && repos.length > 0 && (
          <div className="dialog-hint">Choose one to bring it down to this computer.</div>
        )}
        {repos != null && repos.length > 0 && (
          <div className="version-list">
            {repos.map((repo, i) => (
              <button
                key={repo.cloneUrl}
                type="button"
                className="version-row"
                ref={i === 0 ? next : undefined}
                disabled={busy}
                onClick={() => void bringDown(repo.cloneUrl)}
              >
                <span className="row-title">{repo.fullName}</span>
                <span className="version-when">{repo.private ? 'PRIVATE' : 'PUBLIC'}</span>
              </button>
            ))}
          </div>
        )}
      </fieldset>
      <fieldset>
        <legend>Or an address</legend>
        <div className="field-row">
          <input
            className="text-field"
            placeholder="https://github.com/someone/their-novel.git"
            value={url}
            disabled={busy}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void bringDown(url)
            }}
          />
          <button
            type="button"
            className="btn"
            disabled={busy || url.trim() === ''}
            onClick={() => void bringDown(url)}
          >
            {busy ? 'Bringing…' : 'Bring It Down…'}
          </button>
        </div>
        <div className="dialog-hint">
          It is named for the novel inside, so you will only be asked which folder to keep it in. It
          arrives already connected, so it syncs from then on.
          {account != null &&
            account.login == null &&
            ' A private one needs you signed in above first.'}
        </div>
      </fieldset>
      {here != null && (
        <div className="error-text bring-down-here" role="alert">
          <div>
            “{here.title}” from this space is already on this computer, in {here.path}.
          </div>
          <div className="dialog-buttons" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void bringDown(here.address, true)}
            >
              Bring Down a Second Copy…
            </button>
            <button
              type="button"
              className="btn default"
              ref={openHere}
              disabled={busy}
              onClick={() => void openCopyHere(here.path)}
            >
              Open It
            </button>
          </div>
        </div>
      )}
      {error != null && (
        <div className="error-text" role="alert">
          {error}
        </div>
      )}
    </>
  )
}
