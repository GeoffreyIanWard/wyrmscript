// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_APPEARANCE, DEFAULT_STATS } from '../src/shared/types'
import { api } from '../src/renderer/src/lib/api'
import { errorMessage } from '../src/renderer/src/lib/errors'
import { useWyrm, __disposeAll } from '../src/renderer/src/store'
import { NewProjectDialog } from '../src/renderer/src/components/NewProjectDialog'
import { CloneDialog } from '../src/renderer/src/components/CloneDialog'
import { Welcome } from '../src/renderer/src/components/Welcome'

/**
 * I-24: starting a project while one is open. File → New Project… asks
 * first what kind — blank, from GitHub, from a backup — instead of going
 * straight to naming a blank novel; only a blank one is named, by its
 * title; a space already on this computer is offered to open rather than
 * brought down twice; and every new project opens beside what is open.
 */

async function openDemo(): Promise<string> {
  const path = (await api.getLastProjectPath())!
  await act(async () => {
    await useWyrm.getState().openRecentProject(path)
  })
  return path
}

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1))
  })
}

const onClose = vi.fn()
async function renderDialog(): Promise<void> {
  await act(async () => {
    render(<NewProjectDialog onClose={onClose} />)
  })
  await settle()
}
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name })

beforeEach(() => {
  vi.restoreAllMocks()
  onClose.mockClear()
  window.localStorage.clear()
  window.dispatchEvent(new Event('blur'))
  vi.spyOn(api, 'getGithubAccount').mockResolvedValue({ clientIdSet: true, login: 'demo' })
  vi.spyOn(api, 'listGithubRepos').mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  useWyrm.setState({
    project: null,
    githubProblem: null,
    booted: false,
    parked: {},
    openPaths: [],
    minimized: [],
    editor: null,
    mainView: { kind: 'doc' },
    viewHistory: []
  })
  __disposeAll()
})

describe('File → New Project…', () => {
  it('asks first what kind of project, with the keyboard on the first', async () => {
    await renderDialog()
    expect(screen.getByRole('dialog', { name: 'New project' })).toBeTruthy()
    expect(
      [...document.querySelectorAll('.new-project-choice .row-title')].map((e) => e.textContent)
    ).toEqual(['A Blank Project', 'From GitHub', 'From a Backup'])
    expect(document.activeElement).toBe(button(/^A Blank Project/))
  })

  it('waits for the key that opened it before giving a choice the keyboard', async () => {
    // Return on the menu item, still down as the dialog comes up, would
    // otherwise be handed to the first choice and choose it.
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' })
      render(<NewProjectDialog onClose={onClose} />)
    })
    await settle()
    expect(document.activeElement).not.toBe(button(/^A Blank Project/))
    await act(async () => {
      fireEvent.keyUp(window, { key: 'Enter', code: 'Enter' })
    })
    await settle()
    expect(document.activeElement).toBe(button(/^A Blank Project/))
  })

  it('names a blank one by its title, says why without one, and opens it beside the open one', async () => {
    const first = await openDemo()
    const create = vi.spyOn(api, 'createProject')
    await renderDialog()
    await act(async () => {
      fireEvent.click(button(/^A Blank Project/))
    })
    const field = screen.getByRole('textbox', { name: 'Title of your novel' })
    expect(document.activeElement).toBe(field)
    await act(async () => {
      fireEvent.click(button('Create…'))
    })
    expect(create).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Give your novel a title first')
    expect(field.getAttribute('aria-invalid')).toBe('true')

    fireEvent.change(field, { target: { value: '  The Long Isle  ' } })
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' })
    })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith('The Long Isle')
    const state = useWyrm.getState()
    expect(state.project?.data.title).toBe('The Long Isle')
    // Beside, not in place of: the novel that was open still is.
    expect(state.openPaths).toContain(first)
    expect(state.openPaths).toHaveLength(2)
  })

  it('stays as it was when the folder picker is cancelled', async () => {
    vi.spyOn(api, 'createProject').mockResolvedValue(null)
    await renderDialog()
    await act(async () => {
      fireEvent.click(button(/^A Blank Project/))
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Title of your novel' }), {
      target: { value: 'Winter' }
    })
    await act(async () => {
      fireEvent.click(button('Create…'))
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(button('Create…')).toBeTruthy()
  })

  it('brings one down from GitHub in the same window, and goes back to the choice', async () => {
    await renderDialog()
    await act(async () => {
      fireEvent.click(button(/^From GitHub/))
    })
    await settle()
    expect(screen.getByText('Your novels on GitHub')).toBeTruthy()
    expect(document.activeElement).toBe(button('Back'))
    await act(async () => {
      fireEvent.click(button('Back'))
    })
    await settle()
    expect(document.activeElement).toBe(button(/^A Blank Project/))
  })

  it('restores one from a backup, closing once it is open and staying on a cancel or a refusal', async () => {
    const restore = vi.spyOn(api, 'restoreFromBackup').mockResolvedValue(null)
    await renderDialog()
    await act(async () => {
      fireEvent.click(button(/^From a Backup/))
    })
    expect(restore).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()

    restore.mockRejectedValueOnce(new Error('That folder is not a backup repository.'))
    await act(async () => {
      fireEvent.click(button(/^From a Backup/))
    })
    expect(screen.getByRole('alert').textContent).toBe('That folder is not a backup repository.')

    const path = (await api.getLastProjectPath())!
    restore.mockResolvedValueOnce((await api.openProjectPath(path))!)
    await act(async () => {
      fireEvent.click(button(/^From a Backup/))
    })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })
})

const copyBox = (): HTMLElement =>
  screen.getByRole('checkbox', { name: 'Keep a private copy on GitHub' })
/** Types a title and presses Create…. */
async function name(title: string): Promise<void> {
  fireEvent.change(screen.getByRole('textbox', { name: 'Title of your novel' }), {
    target: { value: title }
  })
  await act(async () => {
    fireEvent.click(button('Create…'))
  })
}

describe('a new novel kept on GitHub from the start (F-53)', () => {
  async function toBlank(): Promise<void> {
    await renderDialog()
    await act(async () => {
      fireEvent.click(button(/^A Blank Project/))
    })
    await settle()
  }

  it('makes its private space and sends it, once ticked, and remembers the choice', async () => {
    const connect = vi.spyOn(api, 'connectSync')
    const send = vi.spyOn(api, 'syncNow')
    await toBlank()
    expect(copyBox().getAttribute('aria-checked')).toBe('false')
    fireEvent.click(copyBox())
    fireEvent.change(screen.getByRole('textbox', { name: 'Title of your novel' }), {
      target: { value: 'L’Été Long' }
    })
    expect(document.body.textContent).toContain(
      'named “l-ete-long” is made for it in demo’s account'
    )
    await name('L’Été Long')
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    const path = useWyrm.getState().project!.path
    expect(connect).toHaveBeenCalledWith(path, { create: true, name: 'l-ete-long' })
    expect(send).toHaveBeenCalledWith(path)
    await waitFor(() => expect(useWyrm.getState().syncStatus?.lastSyncAt).not.toBeNull())
    expect(useWyrm.getState().syncStatus?.mode).toBe('github')

    cleanup()
    await toBlank()
    expect(copyBox().getAttribute('aria-checked')).toBe('true')
  })

  it('sends nothing anywhere unless it is ticked', async () => {
    const connect = vi.spyOn(api, 'connectSync')
    await toBlank()
    await name('Winter')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    await settle()
    expect(connect).not.toHaveBeenCalled()
  })

  it('is not offered with nobody signed in, whatever was chosen before', async () => {
    window.localStorage.setItem('wyrmstar.newProjectOnGithub', 'yes')
    vi.spyOn(api, 'getGithubAccount').mockResolvedValue({ clientIdSet: true, login: null })
    const connect = vi.spyOn(api, 'connectSync')
    await toBlank()
    expect(screen.queryByRole('checkbox')).toBeNull()
    await name('Winter')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(connect).not.toHaveBeenCalled()
  })

  it('makes no space when the folder picker is cancelled', async () => {
    vi.spyOn(api, 'createProject').mockResolvedValue(null)
    const connect = vi.spyOn(api, 'connectSync')
    await toBlank()
    fireEvent.click(copyBox())
    await name('Winter')
    await settle()
    expect(connect).not.toHaveBeenCalled()
    expect(copyBox().getAttribute('aria-checked')).toBe('true')
  })

  it('keeps the novel and says why when the space cannot be made', async () => {
    vi.spyOn(api, 'connectSync').mockRejectedValue(new Error('A space named “winter” exists.'))
    const send = vi.spyOn(api, 'syncNow')
    await act(async () => {
      await useWyrm.getState().newProject('Winter', true)
    })
    await waitFor(() =>
      expect(useWyrm.getState().githubProblem).toBe('A space named “winter” exists.')
    )
    expect(useWyrm.getState().project?.data.title).toBe('Winter')
    expect(send).not.toHaveBeenCalled()
  })

  it('gives the reason alone, without the plumbing it arrived in', () => {
    const arrived = "Error invoking remote method 'sync:connect': Error: That name is taken."
    expect(errorMessage(new Error(arrived))).toBe('That name is taken.')
    expect(errorMessage(new Error('Error: kept as written'))).toBe('Error: kept as written')
  })

  it('links and sends the new novel, not one brought forward meanwhile', async () => {
    const first = await openDemo()
    const real = api.connectSync.bind(api)
    let answer = (): void => {}
    vi.spyOn(api, 'connectSync').mockImplementation(async (path, options) => {
      await new Promise<void>((resolve) => (answer = resolve))
      return real(path, options)
    })
    const send = vi.spyOn(api, 'syncNow')
    await act(async () => {
      await useWyrm.getState().newProject('Behind Another', true)
    })
    const made = useWyrm.getState().project!.path
    await act(async () => {
      await useWyrm.getState().focusProject(first)
    })
    const before = useWyrm.getState().syncStatus?.remoteUrl
    await act(async () => answer())
    await waitFor(() => expect(send).toHaveBeenCalledWith(made))
    expect(send).not.toHaveBeenCalledWith(first)
    expect(useWyrm.getState().syncStatus?.remoteUrl).toBe(before)
    expect(useWyrm.getState().parked[made].syncStatus?.mode).toBe('github')
  })

  it('is offered on the home screen too, as soon as somebody signs in', async () => {
    const account = vi
      .spyOn(api, 'getGithubAccount')
      .mockResolvedValue({ clientIdSet: true, login: null })
    const connect = vi.spyOn(api, 'connectSync')
    let view!: ReturnType<typeof render>
    await act(async () => {
      view = render(<Welcome onCloneFromGithub={() => {}} githubOpen />)
    })
    expect(screen.queryByRole('checkbox')).toBeNull()
    account.mockResolvedValue({ clientIdSet: true, login: 'demo' })
    await act(async () => {
      view.rerender(<Welcome onCloneFromGithub={() => {}} githubOpen={false} />)
    })
    fireEvent.click(copyBox())
    await name('Winter')
    await waitFor(() =>
      expect(connect).toHaveBeenCalledWith(expect.any(String), { create: true, name: 'winter' })
    )
  })
})

describe('an account with no novels on it yet (I-28)', () => {
  const novel = {
    name: 'winter',
    fullName: 'demo/winter',
    cloneUrl: 'https://github.com/demo/winter.git',
    private: true,
    updatedAt: new Date().toISOString()
  }
  async function toGithub(): Promise<void> {
    await act(async () => {
      fireEvent.click(button(/^From GitHub/))
    })
    await settle()
  }

  it('goes on to a new novel to be kept there, and back to the list', async () => {
    const connect = vi.spyOn(api, 'connectSync')
    await renderDialog()
    await toGithub()
    await act(async () => {
      fireEvent.click(button('Start a New Novel…'))
    })
    await settle()
    const field = screen.getByRole('textbox', { name: 'Title of your novel' })
    expect(document.activeElement).toBe(field)
    // Asked for from the GitHub list, so it is ticked already.
    expect(copyBox().getAttribute('aria-checked')).toBe('true')
    // Back is to where the writer came from.
    await act(async () => {
      fireEvent.click(button('Back'))
    })
    expect(screen.getByText('Your novels on GitHub')).toBeTruthy()
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Start a New Novel…' }))
    })
    await settle()
    await name('The Long Isle')
    await waitFor(() =>
      expect(connect).toHaveBeenCalledWith(expect.any(String), {
        create: true,
        name: 'the-long-isle'
      })
    )
    expect(onClose).toHaveBeenCalled()
  })

  it('looks again when asked, with the keyboard on what it finds', async () => {
    const list = vi.spyOn(api, 'listGithubRepos').mockResolvedValue([])
    await renderDialog()
    await toGithub()
    list.mockResolvedValue([novel])
    const again = button('Look Again')
    again.focus()
    await act(async () => {
      fireEvent.click(again)
    })
    await settle()
    expect(screen.getByText(/Choose one to bring it down/)).toBeTruthy()
    expect(document.activeElement).toBe(button(/demo\/winter/))
  })

  it('offers another try when GitHub could not be read', async () => {
    const list = vi.spyOn(api, 'listGithubRepos').mockRejectedValue(new Error('No connection.'))
    await renderDialog()
    await toGithub()
    expect(screen.getByText(/No connection\./)).toBeTruthy()
    list.mockResolvedValue([novel])
    await act(async () => {
      fireEvent.click(button('Look Again'))
    })
    expect(button(/demo\/winter/)).toBeTruthy()
  })

  it('gives the keyboard the next step once signed in', async () => {
    vi.spyOn(api, 'getGithubAccount').mockResolvedValue({ clientIdSet: true, login: null })
    vi.spyOn(api, 'signInStart').mockResolvedValue({
      userCode: 'WYRM-1234',
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900
    })
    vi.spyOn(api, 'signInPoll').mockResolvedValue({ state: 'ok', login: 'demo' })
    await act(async () => {
      render(<CloneDialog onClose={onClose} onStartNew={() => {}} />)
    })
    const signIn = button('Sign in with GitHub')
    signIn.focus()
    await act(async () => {
      fireEvent.click(signIn)
    })
    await waitFor(() => expect(document.activeElement).toBe(button('Start a New Novel…')))
  })
})

describe('bringing down a space this computer already has', () => {
  const repos = [
    {
      name: 'winter',
      fullName: 'demo/winter',
      cloneUrl: 'https://github.com/demo/winter.git',
      private: true,
      updatedAt: new Date().toISOString()
    }
  ]

  it('offers to open the copy that is here rather than bring it down again', async () => {
    const here = await openDemo()
    await act(async () => {
      await useWyrm.getState().openProject()
    })
    vi.spyOn(api, 'listGithubRepos').mockResolvedValue(repos)
    const withRemote = vi
      .spyOn(api, 'projectWithRemote')
      .mockResolvedValue({ path: here, title: 'The Wyrm of Winter' })
    const clone = vi.spyOn(api, 'cloneProject').mockResolvedValue(null)
    const close = vi.fn()
    await act(async () => {
      render(<CloneDialog onClose={close} />)
    })
    await waitFor(() => expect(document.querySelector('.version-row')).toBeTruthy())
    await act(async () => {
      fireEvent.click(document.querySelector('.version-row') as HTMLElement)
    })
    expect(withRemote).toHaveBeenCalledWith('https://github.com/demo/winter.git', [
      here,
      useWyrm.getState().project!.path
    ])
    expect(clone).not.toHaveBeenCalled()
    const notice = document.querySelector('.bring-down-here') as HTMLElement
    expect(notice.textContent).toContain('“The Wyrm of Winter” from this space is already on')
    expect(notice.textContent).toContain(here)
    await settle()
    expect(document.activeElement).toBe(button('Open It'))

    // A second copy is still there to be had, on purpose.
    await act(async () => {
      fireEvent.click(button('Bring Down a Second Copy…'))
    })
    expect(clone).toHaveBeenCalledWith('https://github.com/demo/winter.git')
    expect(withRemote).toHaveBeenCalledTimes(1)
  })

  it('opens the copy that is here, beside what is open, and closes', async () => {
    const here = await openDemo()
    await act(async () => {
      await useWyrm.getState().openProject()
    })
    const other = useWyrm.getState().project!.path
    expect(other).not.toBe(here)
    vi.spyOn(api, 'listGithubRepos').mockResolvedValue(repos)
    vi.spyOn(api, 'projectWithRemote').mockResolvedValue({
      path: here,
      title: 'The Wyrm of Winter'
    })
    const close = vi.fn()
    await act(async () => {
      render(<CloneDialog onClose={close} />)
    })
    await waitFor(() => expect(document.querySelector('.version-row')).toBeTruthy())
    await act(async () => {
      fireEvent.click(document.querySelector('.version-row') as HTMLElement)
    })
    await act(async () => {
      fireEvent.click(button('Open It'))
    })
    await waitFor(() => expect(close).toHaveBeenCalled())
    expect(useWyrm.getState().project?.path).toBe(here)
    expect(useWyrm.getState().openPaths).toEqual(expect.arrayContaining([here, other]))
  })
})

/** I-25: what a review of I-24 found once it was merged. */
describe('opening the copy that is here, when it goes wrong (I-25)', () => {
  const repo = {
    name: 'winter',
    fullName: 'demo/winter',
    cloneUrl: 'https://github.com/demo/winter.git',
    private: true,
    updatedAt: new Date().toISOString()
  }
  async function offered(path: string, close: () => void): Promise<void> {
    vi.spyOn(api, 'listGithubRepos').mockResolvedValue([repo])
    vi.spyOn(api, 'projectWithRemote').mockResolvedValue({ path, title: 'Winter' })
    await act(async () => {
      render(<CloneDialog onClose={close} />)
    })
    await waitFor(() => expect(document.querySelector('.version-row')).toBeTruthy())
    await act(async () => {
      fireEvent.click(document.querySelector('.version-row') as HTMLElement)
    })
    await settle()
  }

  it('says so when the copy is gone or cannot be read, and stays', async () => {
    const close = vi.fn()
    await offered('/gone/Winter.wyrm', close)
    const open = vi.spyOn(api, 'openProjectPath').mockResolvedValueOnce(null)
    await act(async () => {
      fireEvent.click(button('Open It'))
    })
    expect(screen.getByText(/could not be opened/)).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
    open.mockRejectedValueOnce(new Error('Its project.json is damaged.'))
    await act(async () => {
      fireEvent.click(button('Open It'))
    })
    expect(screen.getByText('Its project.json is damaged.')).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
    // The other way on is still offered.
    expect(button('Bring Down a Second Copy…')).toBeTruthy()
  })

  it('opens it once, however many times it is pressed', async () => {
    const path = (await api.getLastProjectPath())!
    const info = await api.openProjectPath(path)
    let arrive = (): void => {}
    const open = vi.spyOn(api, 'openProjectPath').mockImplementation(
      () =>
        new Promise((resolve) => {
          arrive = () => resolve(info)
        })
    )
    await offered(path, vi.fn())
    const press = button('Open It')
    await act(async () => {
      fireEvent.click(press)
    })
    await act(async () => {
      fireEvent.click(press)
    })
    await act(async () => arrive())
    await waitFor(() => expect(useWyrm.getState().project?.path).toBe(path))
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('one home for each project (I-25)', () => {
  it('holds when the same project is opened twice at once', async () => {
    const path = (await api.getLastProjectPath())!
    await act(async () => {
      const { openAdditionalProject } = useWyrm.getState()
      await Promise.all([openAdditionalProject(path), openAdditionalProject(path)])
    })
    const state = useWyrm.getState()
    expect(state.project?.path).toBe(path)
    expect(state.openPaths).toEqual([path])
    expect(Object.keys(state.parked)).toEqual([])
  })

  it('draws a minimised project again when it is opened or brought forward', async () => {
    const first = await openDemo()
    await act(async () => {
      await useWyrm.getState().openProject()
      await useWyrm.getState().minimizeProject(first)
    })
    expect(useWyrm.getState().minimized).toEqual([first])
    await act(async () => {
      await useWyrm.getState().openAdditionalProject(first)
    })
    expect(useWyrm.getState().project?.path).toBe(first)
    expect(useWyrm.getState().minimized).toEqual([])
  })

  it('draws a minimised project that closing another brings forward', async () => {
    const first = await openDemo()
    await act(async () => {
      await useWyrm.getState().openProject()
      await useWyrm.getState().minimizeProject(first)
      await useWyrm.getState().closeProject()
    })
    expect(useWyrm.getState().project?.path).toBe(first)
    expect(useWyrm.getState().minimized).toEqual([])
  })
})

describe('a page that cannot be saved (I-25)', () => {
  it('stops a new project before anything is made, not after', async () => {
    await openDemo()
    const make = [
      vi.spyOn(api, 'createProject'),
      vi.spyOn(api, 'restoreFromBackup'),
      vi.spyOn(api, 'cloneProject')
    ]
    const flushSave = useWyrm.getState().flushSave
    useWyrm.setState({ flushSave: () => Promise.reject(new Error('The drive is gone.')) })
    try {
      const { newProject, restoreFromBackup, cloneFromGithub } = useWyrm.getState()
      await expect(newProject('Winter')).rejects.toThrow('The drive is gone.')
      await expect(restoreFromBackup()).rejects.toThrow('The drive is gone.')
      await expect(cloneFromGithub('https://github.com/demo/winter')).rejects.toThrow()
    } finally {
      useWyrm.setState({ flushSave })
    }
    for (const spy of make) expect(spy).not.toHaveBeenCalled()
  })
})

describe('the home screen', () => {
  it('says why when a novel cannot be made or restored (I-25)', async () => {
    vi.spyOn(api, 'createProject').mockRejectedValue(new Error('That folder is read-only.'))
    vi.spyOn(api, 'restoreFromBackup').mockRejectedValue(new Error('That backup has no history.'))
    await act(async () => {
      render(<Welcome onCloneFromGithub={() => {}} />)
    })
    fireEvent.change(screen.getByRole('textbox', { name: 'Title of your novel' }), {
      target: { value: 'Winter' }
    })
    await act(async () => {
      fireEvent.click(button('Create…'))
    })
    expect(screen.getByRole('alert').textContent).toBe('That folder is read-only.')
    await act(async () => {
      fireEvent.click(button('Restore from Backup…'))
    })
    expect(screen.getByRole('alert').textContent).toBe('That backup has no history.')
  })

  it('names a new novel by its title, and says why without one', async () => {
    const create = vi.spyOn(api, 'createProject').mockResolvedValue(null)
    await act(async () => {
      render(<Welcome onCloneFromGithub={() => {}} />)
    })
    await act(async () => {
      fireEvent.click(button('Create…'))
    })
    expect(create).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('Give your novel a title first')
    fireEvent.change(screen.getByRole('textbox', { name: 'Title of your novel' }), {
      target: { value: ' Winter ' }
    })
    await act(async () => {
      fireEvent.click(button('Create…'))
    })
    expect(create).toHaveBeenCalledWith('Winter')
  })
})

describe('opening a project while one is open', () => {
  it('opens it beside, and brings forward one already open', async () => {
    const first = await openDemo()
    await act(async () => {
      await useWyrm.getState().openProject()
    })
    const second = useWyrm.getState().project!.path
    expect(useWyrm.getState().openPaths).toEqual([first, second])
    // Opening the first again brings it forward rather than a second copy:
    // one home for its state, never a stale one parked beside a live one.
    vi.spyOn(api, 'openProject').mockResolvedValue((await api.openProjectPath(first))!)
    await act(async () => {
      await useWyrm.getState().openProject()
    })
    expect(useWyrm.getState().project?.path).toBe(first)
    expect(useWyrm.getState().openPaths).toHaveLength(2)
    expect(Object.keys(useWyrm.getState().parked)).toEqual([second])
    // And opening the one in front again changes nothing about it.
    const before = useWyrm.getState().project
    useWyrm.setState({ mainView: { kind: 'corkboard' } })
    await act(async () => {
      await useWyrm.getState().openProject()
    })
    expect(useWyrm.getState().project).toBe(before)
    expect(useWyrm.getState().mainView.kind).toBe('corkboard')
  })
})

describe('the File menu', () => {
  async function renderApp(): Promise<void> {
    vi.spyOn(api, 'getStatsSettings').mockResolvedValue(DEFAULT_STATS)
    vi.spyOn(api, 'getAppearance').mockResolvedValue(DEFAULT_APPEARANCE)
    vi.spyOn(api, 'getDailyStats').mockResolvedValue([])
    const { default: App } = await import('../src/renderer/src/App')
    await act(async () => {
      render(<App />)
    })
  }
  const items = (): string[] =>
    [...document.querySelectorAll('.menu-drop .menu-item')].map((i) => i.textContent ?? '')

  it('opens the New Project window, and no longer needs Open in New Window…', async () => {
    const path = (await api.getLastProjectPath())!
    const info = (await api.openProjectPath(path))!
    useWyrm.setState({ project: info, booted: true, saveState: 'saved', renamingId: null })
    const create = vi.spyOn(api, 'createProject')
    await renderApp()
    const file = [...document.querySelectorAll('.menu-title')].find(
      (t) => t.textContent === 'File'
    ) as HTMLElement
    await act(async () => {
      fireEvent.mouseDown(file)
    })
    expect(items().some((i) => i.startsWith('Open in New Window'))).toBe(false)
    const item = [...document.querySelectorAll('.menu-drop .menu-item')].find((i) =>
      i.textContent?.startsWith('New Project…')
    ) as HTMLElement
    await act(async () => {
      fireEvent.mouseDown(item)
    })
    expect(await screen.findByRole('dialog', { name: 'New project' })).toBeTruthy()
    // Nothing made, nothing named, until the writer chooses.
    expect(create).not.toHaveBeenCalled()
  })
})
