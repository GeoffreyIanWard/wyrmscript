// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_APPEARANCE, DEFAULT_STATS } from '../src/shared/types'
import { api } from '../src/renderer/src/lib/api'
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
  window.dispatchEvent(new Event('blur'))
  vi.spyOn(api, 'getGithubAccount').mockResolvedValue({ clientIdSet: true, login: 'demo' })
  vi.spyOn(api, 'listGithubRepos').mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  useWyrm.setState({
    project: null,
    booted: false,
    parked: {},
    openPaths: [],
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
    expect(screen.getByText('Your spaces on GitHub')).toBeTruthy()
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
    expect(withRemote).toHaveBeenCalledWith('https://github.com/demo/winter.git')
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

describe('the home screen', () => {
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
