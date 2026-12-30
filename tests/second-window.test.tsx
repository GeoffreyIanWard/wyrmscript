// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { DEFAULT_APPEARANCE, DEFAULT_STATS } from '../src/shared/types'
import type { DocFile, Entity } from '../src/shared/types'
import { api } from '../src/renderer/src/lib/api'
import { markdownToDoc } from '../src/renderer/src/lib/markdown'
import { useWyrm, __disposeAll } from '../src/renderer/src/store'
import type { CompanionView } from '../src/renderer/src/store'

/**
 * The second window (F-54): the board, the map and the rest on another
 * monitor, beside the page.
 *
 * An iframe stands in for it. That is a real second `document` with its own
 * classes, which is what everything drawn there has to cope with: a listener
 * put on the wrong document, or an `instanceof` against the wrong window's
 * class, fails here as it does in the app.
 */

let frame: HTMLIFrameElement | null = null
const there = (): Document => frame!.contentDocument!

function standInWindow(): void {
  vi.spyOn(window, 'focus').mockImplementation(() => {})
  vi.spyOn(window, 'open').mockImplementation(() => {
    frame = document.createElement('iframe')
    document.body.append(frame)
    const win = frame.contentWindow!
    const mine = frame
    win.focus = vi.fn()
    win.close = () => mine.remove()
    const proto = (win as unknown as { Element: typeof Element }).Element.prototype
    proto.scrollIntoView = () => {}
    return win
  })
}

let seeded: { docs: DocFile[]; entities: Entity[] } | null = null

async function openApp(): Promise<string> {
  vi.spyOn(api, 'getStatsSettings').mockResolvedValue(DEFAULT_STATS)
  vi.spyOn(api, 'getAppearance').mockResolvedValue(DEFAULT_APPEARANCE)
  vi.spyOn(api, 'getDailyStats').mockResolvedValue([])
  const path = (await api.getLastProjectPath())!
  seeded ??= structuredClone({
    docs: await api.readAllDocs(path),
    entities: await api.listEntities(path)
  })
  for (const d of structuredClone(seeded.docs)) {
    delete d.meta.boardX
    delete d.meta.boardY
    await api.writeDoc(path, { ...d, meta: { ...d.meta, tags: ['scene'] } })
  }
  for (const e of structuredClone(seeded.entities))
    await api.writeEntity(path, { ...e, onBoard: e.type === 'character' ? true : undefined })
  const { default: App } = await import('../src/renderer/src/App')
  await act(async () => {
    render(<App />)
  })
  await act(async () => {
    await useWyrm.getState().openRecentProject(path)
  })
  return path
}

async function openSecond(view?: CompanionView): Promise<void> {
  await act(async () => useWyrm.getState().openCompanion(view))
  if ((view ?? 'corkboard') === 'corkboard')
    await waitFor(() => expect(there().querySelector('.scene-card')).toBeTruthy())
}

const cardThere = (id: string): HTMLElement => there().querySelector(`[data-card="${id}"]`)!
const mainKind = (): string => useWyrm.getState().mainView.kind

beforeEach(() => {
  vi.restoreAllMocks()
  standInWindow()
})

afterEach(async () => {
  await act(async () => useWyrm.getState().closeCompanion())
  cleanup()
  frame?.remove()
  frame = null
  useWyrm.setState({
    project: null,
    booted: false,
    parked: {},
    openPaths: [],
    editor: null,
    companion: null,
    syncConflicts: null,
    addCardFor: null,
    mainView: { kind: 'doc' },
    viewHistory: []
  })
  __disposeAll()
})

describe('writing in one window with the board in the other', () => {
  it('shows the board there and leaves the page here', async () => {
    await openApp()
    await openSecond('corkboard')
    expect(document.querySelector('.corkboard')).toBeNull()
    expect(document.querySelector('.page')).toBeTruthy()
    expect(mainKind()).toBe('doc')
  })

  it('opens a scene clicked there on the page here, and the board stays', async () => {
    await openApp()
    await openSecond('corkboard')
    const other = useWyrm.getState().activeId
    const card = [...there().querySelectorAll<HTMLElement>('.kind-scene')].find(
      (c) => c.dataset.card !== other
    )!
    await act(async () => fireEvent.click(card.querySelector('.scene-card-face')!))
    await waitFor(() => expect(useWyrm.getState().activeId).toBe(card.dataset.card))
    expect(mainKind()).toBe('doc')
    expect(there().querySelector('.corkboard')).toBeTruthy()
    // Nothing for Esc to go back to: the board is still up over there.
    expect(useWyrm.getState().viewHistory).toEqual([])
    expect(window.focus).toHaveBeenCalled()
  })

  it("shows a character's notes there, without taking the page away", async () => {
    await openApp()
    await openSecond('corkboard')
    const face = there().querySelector<HTMLElement>('.kind-character .scene-card-face')!
    await act(async () => fireEvent.click(face))
    expect(there().querySelector('.entity-panel')).toBeTruthy()
    expect(document.querySelector('.entity-panel')).toBeNull()
    expect(mainKind()).toBe('doc')
    await act(async () => fireEvent.keyDown(face, { key: 'Escape' }))
    expect(there().querySelector('.entity-panel')).toBeNull()
  })

  it('drags a card there, tracked on that window', async () => {
    const path = await openApp()
    await openSecond('corkboard')
    const id = useWyrm.getState().activeId!
    const card = cardThere(id)
    const x = parseFloat(card.style.left)
    const y = parseFloat(card.style.top)
    await act(async () => {
      fireEvent.pointerDown(card, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    })
    await act(async () => {
      fireEvent.pointerMove(there(), { pointerId: 1, clientX: 80, clientY: 60 })
      fireEvent.pointerUp(there(), { pointerId: 1, clientX: 80, clientY: 60 })
    })
    await waitFor(async () => {
      const { meta } = await api.readDoc(path, id)
      expect([meta.boardX, meta.boardY]).toEqual([x + 70, y + 50])
    })
  })

  it('keeps up with what is changed on the page', async () => {
    await openApp()
    await openSecond('corkboard')
    const id = useWyrm.getState().activeId!
    await act(async () => useWyrm.getState().finishRename(id, 'A Better Name'))
    await waitFor(() => expect(cardThere(id).textContent).toContain('A Better Name'))
    await act(async () => useWyrm.getState().updateDocMeta({ tags: [] }))
    await waitFor(() => expect(cardThere(id)).toBeNull())
  })

  it('shows the last words of a scene after another is opened', async () => {
    await openApp()
    await openSecond('corkboard')
    const id = useWyrm.getState().activeId!
    const other = (await api.readAllDocs(useWyrm.getState().project!.path)).find(
      (d) => d.meta.id !== id
    )!.meta.id
    await act(async () => {
      useWyrm.getState().editor!.commands.setContent(markdownToDoc('Written beside the board.'))
      await useWyrm.getState().selectDoc(other)
    })
    await waitFor(() => expect(cardThere(id).textContent).toContain('Written beside the board.'))
  })
})

describe('the board and the map are each in one window', () => {
  it('moves over when it was up here, and comes forward when asked for again', async () => {
    await openApp()
    await act(async () => useWyrm.getState().showCorkboard())
    await openSecond()
    expect(useWyrm.getState().companion).toBe('corkboard')
    expect(mainKind()).toBe('doc')
    await act(async () => useWyrm.getState().toggleCorkboard())
    expect(mainKind()).toBe('doc')
    expect(frame!.contentWindow!.focus).toHaveBeenCalled()
  })

  it('never comes up here by going back', async () => {
    await openApp()
    await act(async () => {
      useWyrm.getState().showMap()
      useWyrm.getState().showStats()
    })
    await openSecond('map')
    await act(async () => void useWyrm.getState().goBack())
    expect(mainKind()).toBe('doc')
    expect(document.querySelector('.world-map')).toBeNull()
  })

  it('opens Add Card there, and it ends when that board does', async () => {
    await openApp()
    await openSecond('corkboard')
    await act(async () => useWyrm.getState().openAddCard())
    expect(there().querySelector('.dialog-overlay')).toBeTruthy()
    expect(document.querySelector('.dialog-overlay')).toBeNull()
    await act(async () => useWyrm.getState().openCompanion('map'))
    expect(useWyrm.getState().addCardFor).toBeNull()
  })
})

it('opens and closes on its key, but not on AltGr', async () => {
  await openApp()
  const key = { key: '2', code: 'Digit2', ctrlKey: true, altKey: true }
  await act(async () => fireEvent.keyDown(window, { ...key, modifierAltGraph: true }))
  expect(useWyrm.getState().companion).toBeNull()
  await act(async () => fireEvent.keyDown(window, key))
  // On what it showed last.
  expect(useWyrm.getState().companion).not.toBeNull()
  await act(async () => fireEvent.keyDown(there().body, key))
  expect(useWyrm.getState().companion).toBeNull()
})

describe('the other views', () => {
  it.each(['map', 'characters', 'timeline', 'plot-graph', 'plotlines'] as const)(
    'shows %s, and Esc does not close it',
    async (view) => {
      await openApp()
      await openSecond(view)
      const shown = there().querySelector('.companion-view .dialog, .world-map')
      expect(shown).toBeTruthy()
      await act(async () => fireEvent.keyDown(there().body, { key: 'Escape' }))
      expect(there().querySelector('.companion-view .dialog, .world-map')).toBeTruthy()
    }
  )
})

describe('closing it', () => {
  it('saves what was half-done there', async () => {
    const path = await openApp()
    await openSecond('corkboard')
    const id = useWyrm.getState().activeId!
    await act(async () =>
      fireEvent.click(cardThere(id).querySelector('[data-help="card-corner"], .card-corner')!)
    )
    const field = there().querySelector<HTMLTextAreaElement>('.dialog textarea')!
    await act(async () => fireEvent.change(field, { target: { value: 'She finds the key.' } }))
    // The writer presses the window's own close button.
    await act(async () => {
      frame!.contentWindow!.dispatchEvent(new Event('beforeunload'))
    })
    expect(useWyrm.getState().companion).toBeNull()
    await waitFor(async () =>
      expect(JSON.stringify((await api.readDoc(path, id)).meta)).toContain('She finds the key.')
    )
  })

  it('waits, covered, while changes from two computers are combined', async () => {
    await openApp()
    await openSecond('corkboard')
    await act(async () => useWyrm.setState({ syncConflicts: [], conflictHeads: null }))
    expect(there().querySelector('.window-body')!.hasAttribute('inert')).toBe(true)
    expect(there().querySelector('.corkboard')).toBeTruthy()
  })
})

/**
 * Both windows write the same files at once now, which nothing did while the
 * board and the page took turns. Each write is of the whole file, so one
 * built on what was there before the other landed takes the other's away.
 */
describe('two writes to one file', () => {
  /** Holds the next write to disk until it is let go. */
  function holdNext(what: 'writeDoc' | 'writeEntity'): () => void {
    const real = api[what].bind(api) as (path: string, record: never) => Promise<void>
    let release = (): void => {}
    const gate = new Promise<void>((done) => (release = done))
    let held = false
    vi.spyOn(api, what).mockImplementation(async (path, record) => {
      if (!held) {
        held = true
        await gate
      }
      return real(path, record as never)
    })
    return release
  }

  it('keeps the words when a card is dropped while they are being saved', async () => {
    const path = await openApp()
    const id = useWyrm.getState().activeId!
    const release = holdNext('writeDoc')
    await act(async () => {
      useWyrm.getState().editor!.commands.setContent(markdownToDoc('New words.'))
      useWyrm.setState({ saveState: 'dirty' })
      const save = useWyrm.getState().flushSave()
      const move = useWyrm.getState().setCardPosition(id, 300, 200)
      await new Promise((done) => setTimeout(done, 5))
      release()
      await Promise.all([save, move])
    })
    const doc = await api.readDoc(path, id)
    expect(doc.body.trim()).toBe('New words.')
    expect(doc.meta.boardX).toBe(300)
    expect(useWyrm.getState().activeDoc!.meta.boardX).toBe(300)
    expect(useWyrm.getState().activeDoc!.body.trim()).toBe('New words.')
  })

  it('keeps the place when words are saved while a card is being dropped', async () => {
    const path = await openApp()
    const id = useWyrm.getState().activeId!
    const release = holdNext('writeDoc')
    await act(async () => {
      const move = useWyrm.getState().setCardPosition(id, 300, 200)
      await new Promise((done) => setTimeout(done, 5))
      useWyrm.getState().editor!.commands.setContent(markdownToDoc('New words.'))
      useWyrm.setState({ saveState: 'dirty' })
      const save = useWyrm.getState().flushSave()
      await new Promise((done) => setTimeout(done, 5))
      release()
      await Promise.all([save, move])
    })
    const doc = await api.readDoc(path, id)
    expect(doc.body.trim()).toBe('New words.')
    expect(doc.meta.boardX).toBe(300)
  })

  it('still counts what was typed during a save as unsaved', async () => {
    await openApp()
    const release = holdNext('writeDoc')
    await act(async () => {
      useWyrm.setState({ saveState: 'dirty' })
      const save = useWyrm.getState().flushSave()
      await new Promise((done) => setTimeout(done, 5))
      useWyrm.getState().editorChanged()
      release()
      await save
    })
    expect(useWyrm.getState().saveState).toBe('dirty')
  })

  it("keeps a character's new notes when their card is dropped meanwhile", async () => {
    const path = await openApp()
    const who = useWyrm.getState().entities.find((e) => e.type === 'character')!
    const release = holdNext('writeEntity')
    await act(async () => {
      const save = useWyrm.getState().saveEntity({ ...who, body: 'Left-handed.' })
      const move = useWyrm.getState().setEntityPosition(who.id, 40, 50)
      await new Promise((done) => setTimeout(done, 5))
      release()
      await Promise.all([save, move])
    })
    const after = (await api.listEntities(path)).find((e) => e.id === who.id)!
    expect(after.body.trim()).toBe('Left-handed.')
    expect(after.boardX).toBe(40)
  })
})

describe('anything drawn in either window asks for its own', () => {
  const read = (file: string): string =>
    readFileSync(join('src/renderer/src', file), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')

  it.each([
    'components/Corkboard.tsx',
    'components/BoardStickers.tsx',
    'components/CardBack.tsx',
    'components/AddCardDialog.tsx',
    'components/WorldMap.tsx',
    'components/MapTabs.tsx',
    'components/StampPalette.tsx',
    'components/MapExportPanel.tsx',
    'components/MapPrintPanel.tsx',
    'components/MapScalePanel.tsx',
    'components/CharacterGraphDialog.tsx',
    'components/TimelineDialog.tsx',
    'components/TimelineLineView.tsx',
    'components/PlotGraphDialog.tsx',
    'components/PlotlinesDialog.tsx',
    'components/HelpLayer.tsx',
    'lib/useFocusTrap.ts',
    'lib/usePanelDismiss.ts'
  ])('%s', (file) => {
    const source = read(file)
    if (/\bdocument\s*\.\w|[^.\w]document\?\./.test(source))
      expect(source).toContain('const document = useOwnDocument()')
    if (/\bwindow\.\w/.test(source)) expect(source).toContain('const window = useOwnWindow()')
    // Each window has its own classes: an element of the other is not one.
    expect(source).not.toMatch(/instanceof (Node|Element|HTML\w+|SVG\w+)/)
    expect(source).not.toMatch(/(?<!\.)\bnew ResizeObserver|(?<!\.)\brequestAnimationFrame\(/)
  })
})
