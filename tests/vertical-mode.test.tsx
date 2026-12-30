// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api } from '../src/renderer/src/lib/api'
import { __disposeAll, useWyrm } from '../src/renderer/src/store'
import { carriageMarks, isVerticalModeKey, menuPlace } from '../src/renderer/src/lib/verticalMode'
import { DEFAULT_APPEARANCE } from '../src/shared/types'
import App from '../src/renderer/src/App'

/** F-55: the tall-screen layout. */

async function openApp(verticalMode: boolean): Promise<string> {
  await api.setAppearance({ ...DEFAULT_APPEARANCE, verticalMode })
  await act(async () => {
    render(<App />)
  })
  await waitFor(() => expect(useWyrm.getState().editor).toBeTruthy())
  return useWyrm.getState().project!.path
}

const root = (): HTMLElement => document.querySelector<HTMLElement>('.screen')!
const key = (init: KeyboardEventInit): KeyboardEvent => new KeyboardEvent('keydown', init)

beforeEach(() => {
  vi.restoreAllMocks()
})

afterEach(async () => {
  cleanup()
  await api.setAppearance(DEFAULT_APPEARANCE)
  useWyrm.setState({
    project: null,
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

describe('switching', () => {
  it('is off until asked for, and is remembered', async () => {
    await openApp(false)
    expect(root().className).not.toContain('vertical')
    expect(document.querySelector('.deck-keys')).toBeNull()

    await act(async () => {
      fireEvent.keyDown(window, { key: '√', code: 'KeyV', altKey: true, metaKey: true })
    })

    expect(root().className).toContain('vertical')
    expect((await api.getAppearance()).verticalMode).toBe(true)
  })

  it('keeps the same editor, so the text, the caret and undo all survive', async () => {
    await openApp(false)
    const before = useWyrm.getState().editor
    await act(async () => useWyrm.getState().setAppearance({ verticalMode: true }))
    expect(useWyrm.getState().editor).toBe(before)

    await act(async () => {
      fireEvent.click(screen.getByRole('switch', { name: 'Vertical Mode' }))
    })
    expect(root().className).not.toContain('vertical')
    expect(useWyrm.getState().editor).toBe(before)
    expect(before!.isDestroyed).toBe(false)
  })

  it('takes Ctrl+Alt+V off the Mac, but never AltGr', () => {
    expect(isVerticalModeKey(key({ code: 'KeyV', ctrlKey: true, altKey: true }))).toBe(true)
    expect(
      isVerticalModeKey(key({ code: 'KeyV', ctrlKey: true, altKey: true, modifierAltGraph: true }))
    ).toBe(false)
    // Paste is not a layout.
    expect(isVerticalModeKey(key({ code: 'KeyV', metaKey: true }))).toBe(false)
  })
})

describe('the deck', () => {
  it('has one title bar, and still has the binder, the status bar and the menus', async () => {
    await openApp(true)
    expect(document.querySelectorAll('.mac-window .title-bar')).toHaveLength(1)
    expect(document.querySelector('.window-panes > .title-bar')).toBeTruthy()
    expect(screen.getByRole('tree')).toBeTruthy()
    expect(document.querySelector('.status-bar')).toBeTruthy()
    expect(screen.getByRole('menubar')).toBeTruthy()
  })

  it('changes the view from the keys, and back, with the lit key saying which', async () => {
    await openApp(true)
    const press = (name: string): Promise<void> =>
      act(async () => void fireEvent.click(screen.getByRole('button', { name })))
    expect(document.querySelector('.carriage')).toBeTruthy()

    await press('Corkboard')
    expect(useWyrm.getState().mainView.kind).toBe('corkboard')
    expect(screen.getByRole('button', { name: 'Corkboard' }).getAttribute('aria-pressed')).toBe(
      'true'
    )
    // Nothing to type on, so nothing for these to act on, and no carriage.
    expect((screen.getByRole('button', { name: 'Bold' }) as HTMLButtonElement).disabled).toBe(true)
    expect(document.querySelector('.carriage')).toBeNull()
    // A lit key is where you are: pressing it goes nowhere.
    await press('Corkboard')
    expect(useWyrm.getState().mainView.kind).toBe('corkboard')

    await press('Manuscript')
    expect(useWyrm.getState().mainView.kind).toBe('doc')
  })

  it('goes with the binder and status bar in Focus Mode, leaving the paper and menus', async () => {
    await openApp(true)
    fireEvent.click(screen.getByRole('button', { name: 'Enter Focus Mode' }))
    expect(document.querySelector('.deck-keys')).toBeNull()
    expect(document.querySelector('.binder')).toBeNull()
    expect(document.querySelector('.carriage')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Exit Focus Mode' })).toBeTruthy()
  })
})

describe('other open novels', () => {
  it('are on the deck by name, never windows over the paper, and come forward', async () => {
    const first = await openApp(true)
    const { title } = useWyrm.getState().project!.data
    const { path: second } = await api.createProject('Second Novel')
    await act(async () => {
      await useWyrm.getState().openAdditionalProject(second)
    })
    expect(useWyrm.getState().project!.path).toBe(second)
    expect(document.querySelectorAll('.mac-window')).toHaveLength(1)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: `Restore ${title}` }))
    })
    await waitFor(() => expect(useWyrm.getState().project!.path).toBe(first))
    expect(screen.getByRole('button', { name: 'Restore Second Novel' })).toBeTruthy()
  })

  it('gives the ordinary desktop back while the only novel is minimised', async () => {
    const path = await openApp(true)
    await act(async () => useWyrm.getState().minimizeProject(path))
    expect(root().className).not.toContain('vertical')
    await act(async () => {
      fireEvent.click(document.querySelector('.desktop-icon')!)
    })
    await waitFor(() => expect(root().className).toContain('vertical'))
    expect(document.querySelector('.deck-keys')).toBeTruthy()
  })
})

describe('placing', () => {
  it('opens a right-click menu upwards in the lower half of the window', () => {
    expect(menuPlace({ x: 10, y: 100 }, 1000)).toEqual({ left: 10, top: 100 })
    // `top` said as auto: left unsaid, `.menu-drop`'s own top flattened it.
    expect(menuPlace({ x: 10, y: 900 }, 1000)).toEqual({ left: 10, top: 'auto', bottom: 100 })
  })

  it('marks every fifth column that fits on the line', () => {
    expect(carriageMarks(12)).toEqual([0, 5, 10])
    expect(carriageMarks(0)).toEqual([0])
  })
})
