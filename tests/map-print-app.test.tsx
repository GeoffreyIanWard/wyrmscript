// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_APPEARANCE, DEFAULT_STATS } from '../src/shared/types'
import { api } from '../src/renderer/src/lib/api'
import { useWyrm, __disposeAll } from '../src/renderer/src/store'

/**
 * F-52 in the app: ⌘P prints what is in front — the map, with its Print
 * panel, while the map is up, and the manuscript otherwise — and File →
 * Print Map… brings up the map with Print open from anywhere. The menu
 * shows ⌘P beside whichever of the two it does.
 */

async function renderApp(): Promise<void> {
  vi.spyOn(api, 'getStatsSettings').mockResolvedValue(DEFAULT_STATS)
  vi.spyOn(api, 'getAppearance').mockResolvedValue(DEFAULT_APPEARANCE)
  vi.spyOn(api, 'getDailyStats').mockResolvedValue([])
  const { default: App } = await import('../src/renderer/src/App')
  await act(async () => {
    render(<App />)
  })
}

async function openProject(): Promise<string> {
  const path = (await api.getLastProjectPath())!
  const info = (await api.openProjectPath(path))!
  useWyrm.setState({ project: info, booted: true, saveState: 'saved', renamingId: null })
  return path
}

const menuTitle = (name: string): HTMLElement =>
  [...document.querySelectorAll('.menu-title')].find((t) => t.textContent === name) as HTMLElement

async function openMenu(name: string): Promise<void> {
  const overlay = document.querySelector('.menu-overlay')
  if (overlay) {
    await act(async () => {
      fireEvent.mouseDown(overlay)
    })
  }
  await act(async () => {
    fireEvent.mouseDown(menuTitle(name))
  })
}

const item = (label: string): HTMLElement =>
  [...document.querySelectorAll('.menu-drop .menu-item')].find((i) =>
    i.textContent?.startsWith(label)
  ) as HTMLElement
const shortcutOf = (label: string): string | null =>
  item(label).querySelector('.shortcut')?.textContent ?? null

const REAL_PRINT = useWyrm.getState().printManuscript

beforeEach(() => {
  vi.restoreAllMocks()
  window.dispatchEvent(new Event('blur'))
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
    viewHistory: [],
    mapPrintFor: null,
    printManuscript: REAL_PRINT
  })
  __disposeAll()
})

describe('printing the map from the app', () => {
  it('⌘P prints the manuscript from the page, and opens Print on the map', async () => {
    const path = await openProject()
    const printManuscript = vi.fn(async () => true)
    useWyrm.setState({ printManuscript })
    await renderApp()

    await act(async () => {
      fireEvent.keyDown(window, { key: 'p', metaKey: true })
    })
    expect(printManuscript).toHaveBeenCalledTimes(1)
    expect(useWyrm.getState().mapPrintFor).toBeNull()

    await act(async () => {
      useWyrm.getState().showMap()
    })
    await act(async () => {
      fireEvent.keyDown(window, { key: 'p', metaKey: true })
    })
    expect(printManuscript).toHaveBeenCalledTimes(1)
    expect(useWyrm.getState().mapPrintFor).toBe(path)
    expect(await screen.findByRole('dialog', { name: 'Print map' })).toBeTruthy()
  })

  it('File → Print Map… brings up the map with Print open, from the page', async () => {
    await openProject()
    await renderApp()
    await openMenu('File')
    // From the page, ⌘P is the manuscript's.
    expect(shortcutOf('Print Manuscript…')).toBe('⌘P')
    expect(shortcutOf('Print Map…')).toBeNull()
    await act(async () => {
      fireEvent.mouseDown(item('Print Map…'))
    })
    await waitFor(() => expect(useWyrm.getState().mainView.kind).toBe('map'))
    expect(await screen.findByRole('dialog', { name: 'Print map' })).toBeTruthy()
    // On the map, it is the map's.
    await openMenu('File')
    expect(shortcutOf('Print Map…')).toBe('⌘P')
    expect(shortcutOf('Print Manuscript…')).toBeNull()
  })

  it('closes Print when another novel comes forward, or another is opened', async () => {
    const a = await openProject()
    await act(() => useWyrm.getState().openAnotherProject())
    const b = useWyrm.getState().project!.path
    // Both on their maps: switching never leaves a map, so only the focus
    // change itself can close it.
    act(() => useWyrm.getState().showMap())
    await act(() => useWyrm.getState().focusProject(a))
    act(() => useWyrm.getState().openMapPrint())
    expect(useWyrm.getState().mapPrintFor).toBe(a)
    await act(() => useWyrm.getState().focusProject(b))
    expect(useWyrm.getState().mapPrintFor).toBeNull()
    await act(() => useWyrm.getState().focusProject(a))
    expect(useWyrm.getState().mapPrintFor).toBeNull()
    act(() => useWyrm.getState().openMapPrint())
    await act(() => useWyrm.getState().openAnotherProject())
    expect(useWyrm.getState().mapPrintFor).toBeNull()
  })

  it('closes Print when the writer leaves the map, rather than opening it again later', async () => {
    await openProject()
    await renderApp()
    await act(async () => {
      useWyrm.getState().openMapPrint()
    })
    expect(await screen.findByRole('dialog', { name: 'Print map' })).toBeTruthy()
    await act(async () => {
      useWyrm.getState().goBack()
    })
    expect(useWyrm.getState().mapPrintFor).toBeNull()
    await act(async () => {
      useWyrm.getState().showMap()
    })
    expect(screen.queryByRole('dialog', { name: 'Print map' })).toBeNull()
  })
})
