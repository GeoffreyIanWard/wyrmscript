// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_APPEARANCE, DEFAULT_STATS } from '../src/shared/types'
import { api } from '../src/renderer/src/lib/api'
import { useWyrm, __disposeAll } from '../src/renderer/src/store'

/**
 * I-29: one window at a time. New Project… could be opened while the Save To
 * drawer was up, and was drawn beneath it. Every way in from outside a window
 * (the menus, the shortcuts) is off while one is up; the home screen is not
 * one, and a window that leads to the next still does.
 */

let demoPath: string | null = null

async function renderApp(withProject = true): Promise<void> {
  vi.spyOn(api, 'getStatsSettings').mockResolvedValue(DEFAULT_STATS)
  vi.spyOn(api, 'getAppearance').mockResolvedValue(DEFAULT_APPEARANCE)
  vi.spyOn(api, 'getDailyStats').mockResolvedValue([])
  vi.spyOn(api, 'getLastProjectPath').mockResolvedValue(null)
  const { default: App } = await import('../src/renderer/src/App')
  await act(async () => {
    render(<App />)
  })
  await waitFor(() => expect(useWyrm.getState().booted).toBe(true))
  if (!withProject) return
  await act(async () => {
    await useWyrm.getState().openRecentProject(demoPath!)
  })
}

const slot = (key: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-menu="${key}"] .menu-title`)!

const items = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('.menu-drop .menu-item')
]
const item = (label: string): HTMLButtonElement =>
  items().find((i) => i.querySelector('span')!.textContent === label)!

async function openMenu(key: string): Promise<void> {
  await act(async () => {
    fireEvent.mouseDown(slot(key))
  })
}

async function choose(key: string, label: string): Promise<void> {
  await openMenu(key)
  await act(async () => {
    fireEvent.mouseDown(item(label))
  })
}

/** The windows up, by title; the home screen is not one. */
const windows = (): (string | null)[] =>
  [...document.querySelectorAll('.dialog-overlay:not(.home-screen)')].map(
    (o) => o.querySelector('.title')?.textContent ?? o.className
  )

beforeEach(async () => {
  vi.restoreAllMocks()
  demoPath ??= await api.getLastProjectPath()
})

afterEach(() => {
  cleanup()
  useWyrm.setState({
    project: null,
    booted: false,
    parked: {},
    openPaths: [],
    windowGeometry: {},
    editor: null
  })
  __disposeAll()
})

describe('the menus while a window is up', () => {
  it('greys out New Project… under the Save To drawer, and brings it back after', async () => {
    await renderApp()
    await choose('file', 'Save To…')
    await waitFor(() => expect(windows()).toHaveLength(1))
    const drawer = windows()

    await openMenu('file')
    expect(item('New Project…').disabled).toBe(true)
    await act(async () => {
      fireEvent.mouseDown(item('New Project…'))
    })
    expect(windows()).toEqual(drawer)
    // What opens nothing is left alone.
    expect(item('New Document').disabled).toBe(false)
    expect(item('Quit').disabled).toBe(false)
    await openMenu('file')

    await act(async () => {
      fireEvent.mouseDown(document.querySelector('.dialog-overlay')!)
    })
    await waitFor(() => expect(windows()).toEqual([]))
    await choose('file', 'New Project…')
    expect(windows()).toHaveLength(1)
  })

  it('greys out every item that opens a window', async () => {
    await renderApp()
    await choose('wyrm', 'Preferences…')
    await waitFor(() => expect(windows()).toHaveLength(1))

    // These end in "…" but open a page or make an entry, not a window.
    const pages = [
      'Writing Stats…',
      'Browse by Tag…',
      'New Glossary Entry…',
      'New Character…',
      'New World Entry…'
    ]
    const live: string[] = []
    for (const key of ['wyrm', 'file', 'edit', 'view', 'corkboard', 'project']) {
      await openMenu(key)
      for (const i of items()) {
        const label = i.querySelector('span')!.textContent!
        if (/…$|^History$|^Sync Now$/.test(label) && !i.disabled) live.push(label)
      }
      await openMenu(key)
    }
    expect(live.sort()).toEqual(pages.sort())
  })

  it('walks past the greyed items from the keyboard', async () => {
    await renderApp()
    await choose('wyrm', 'Preferences…')
    await waitFor(() => expect(windows()).toHaveLength(1))
    // The bar was last drawn with nothing up, so this must ask again.
    await act(async () => {
      fireEvent.keyDown(slot('wyrm'), { key: 'ArrowDown' })
    })
    expect(document.querySelector('.menu-item.active')?.textContent).toBe('Guided Help')
  })

  it('leaves them live on the home screen, until a window is up over it', async () => {
    await renderApp(false)
    await waitFor(() => expect(document.querySelector('.home-screen')).toBeTruthy())
    await choose('file', 'New Project…')
    await waitFor(() => expect(windows()).toHaveLength(1))
    await openMenu('wyrm')
    expect(item('Preferences…').disabled).toBe(true)
  })
})

describe('the shortcuts while a window is up', () => {
  it('open nothing more', async () => {
    await renderApp()
    const openProject = vi.spyOn(api, 'openProject')
    const print = vi.spyOn(useWyrm.getState(), 'printManuscript')
    await choose('wyrm', 'About WyrmStar…')
    expect(windows()).toEqual(['About WyrmStar'])

    for (const key of [
      { key: 's' },
      { key: 'y' },
      { key: 'o' },
      { key: 'O', shiftKey: true },
      { key: 'E', shiftKey: true },
      { key: 'F', shiftKey: true },
      { key: 'p' },
      { key: 'k' },
      { key: '/' },
      { key: ',' },
      { key: '~', altKey: true, code: 'KeyN' }
    ]) {
      await act(async () => {
        const went = fireEvent.keyDown(window, { metaKey: true, ...key })
        // Still ours: the browser must not answer with its own Save or Print.
        expect(went, key.key).toBe(false)
      })
      expect(windows(), key.key).toEqual(['About WyrmStar'])
    }
    expect(openProject).not.toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
  })

  it('open one window when two are asked for while the page is saving', async () => {
    await renderApp()
    const { flushSave } = useWyrm.getState()
    let saved = (): void => {}
    useWyrm.setState({ flushSave: () => new Promise<void>((done) => (saved = done)) })
    await act(async () => {
      fireEvent.keyDown(window, { key: 's', metaKey: true })
    })
    await act(async () => {
      fireEvent.keyDown(window, { key: ',', metaKey: true })
    })
    await waitFor(() => expect(windows()).toHaveLength(1))
    const first = windows()
    await act(async () => saved())
    useWyrm.setState({ flushSave })
    expect(windows()).toEqual(first)
  })
})

describe('a window that leads to another', () => {
  it('still does: the palette opens Compile', async () => {
    await renderApp()
    await act(async () => {
      fireEvent.keyDown(window, { key: 'k', metaKey: true })
    })
    const input = document.querySelector<HTMLInputElement>('.dialog-overlay input')!
    fireEvent.change(input, { target: { value: 'Compile Manuscript' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    await waitFor(() => expect(windows()).toEqual(['Compile Manuscript']))
  })
})

describe('the print failure', () => {
  it('is the last window drawn, since it can arrive with one already up', () => {
    const app = readFileSync(join('src/renderer/src/App.tsx'), 'utf8')
    const last = app.lastIndexOf('{printError !== null && (')
    expect(last).toBeGreaterThan(app.lastIndexOf('{versionDialog !== null && ('))
    expect(last).toBeGreaterThan(app.lastIndexOf('{saveTo != null && ('))
  })
})
