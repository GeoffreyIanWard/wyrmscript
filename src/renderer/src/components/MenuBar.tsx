import { useEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { EntityType } from '../../../shared/types'
import { useWyrm } from '../store'
import { isConnected } from '../lib/syncState'
import { dialogUp } from '../lib/dialogUp'
import { selectionOnScreen } from '../lib/scratchPad'
import { WyrmIcon } from './icons'

type MenuItem =
  | { kind: 'sep' }
  | {
      kind: 'item'
      label: string
      shortcut?: string
      disabled?: boolean
      /** It brings up a window, so it is off while one is already up (I-29). */
      opensWindow?: boolean
      action?: () => void
    }

/** Asked afresh each time — as the menu is drawn, walked and chosen from —
 *  since the bar is not rendered again when a window comes up. The bar sits
 *  above every window, so without this a second could open over, or under,
 *  the first. */
const isOff = (item: Extract<MenuItem, { kind: 'item' }>): boolean =>
  Boolean(item.disabled) || (Boolean(item.opensWindow) && dialogUp())

type Menu = { title: string | JSX.Element; key: string; items: MenuItem[] }

type MenuBarProps = {
  onAbout: () => void
  onShortcuts: () => void
  onPreferences: () => void
  onVersionDialog: (dialog: 'commit' | 'history' | 'variants') => void
  onCompile: () => void
  /** F-38: send the manuscript to the OS print dialog. */
  onPrint: () => void
  /** F-50: the Save To drawer. */
  onSaveTo: () => void
  /** F-50 step 3: the drawer's Restore from tab. */
  onRestoreFrom: () => void
  /** I-24: the New Project window — blank, from GitHub or from a backup. */
  onNewProject: () => void
  onStats: () => void
  /** F-34: the browse-by-tag page. */
  onBrowseTags: () => void
  onTimeline: () => void
  onPlotGraph: () => void
  onPlotlines: () => void
  onCharacterGraph: () => void
  onWorldMap: () => void
  onSearch: () => void
  onPalette: () => void
  focusMode: boolean
  onFocusMode: () => void
  /** F-39: real OS fullscreen, distinct from Focus Mode's in-window declutter. */
  onFullScreen: () => void
  /** Whether the window is full screen now, so the way back can be offered. */
  fullScreen?: boolean
  /** Set by App to a function that moves keyboard focus into the menu bar (F-07). */
  registerFocusMenus?: (focus: () => void) => void
}

export function MenuBar({
  onAbout,
  onShortcuts,
  onPreferences,
  onVersionDialog,
  onCompile,
  onPrint,
  onSaveTo,
  onNewProject,
  onStats,
  onBrowseTags,
  onTimeline,
  onPlotGraph,
  onPlotlines,
  onCharacterGraph,
  onWorldMap,
  onRestoreFrom,
  onSearch,
  onPalette,
  focusMode,
  onFocusMode,
  onFullScreen,
  fullScreen = false,
  registerFocusMenus
}: MenuBarProps): JSX.Element {
  const [open, setOpen] = useState<string | null>(null)
  /** Index of the highlighted item in the open menu; -1 when none. */
  const [activeItem, setActiveItem] = useState(-1)
  /** Which title holds the bar's single tab stop (roving tabindex). */
  const [focusedMenu, setFocusedMenu] = useState('wyrm')
  const barRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    registerFocusMenus?.(() => {
      const first = barRef.current?.querySelector<HTMLElement>('.menu-title')
      first?.focus()
    })
  }, [registerFocusMenus])
  const project = useWyrm((s) => s.project)
  const typewriterMode = useWyrm((s) => s.typewriterMode)
  // A boolean, not the view object: the label flips between the two places a
  // writer works, so the menu has to re-render when the board opens or closes.
  const onBoard = useWyrm((s) => s.mainView.kind === 'corkboard')
  const mainViewKind = useWyrm((s) => s.mainView.kind)
  const padEditor = useWyrm((s) => s.padEditor)
  const helpMode = useWyrm((s) => s.helpMode)
  const editor = useWyrm((s) => s.editor)
  const hasProject = Boolean(project)
  const hasDoc = Boolean(useWyrm((s) => s.activeDoc))
  /** The editor Edit's Undo and formatting act on: the page's on the page,
   *  the pad's sheet on the scratch pad, none anywhere else. */
  const writingIn = mainViewKind === 'doc' ? editor : mainViewKind === 'scratch' ? padEditor : null
  // Gated on an actual reachable remote, not on the stored intent: a project
  // whose remote vanished from .git/config still has mode 'github', and Sync
  // Now used to stay live and throw (F-01).
  const syncStatus = useWyrm((s) => s.syncStatus)
  const canSync = isConnected(syncStatus)
  const createEntry = (type: EntityType): void => {
    const state = useWyrm.getState()
    void state.createEntity(type, 'Untitled').then((created) => {
      if (created) state.showEntity(created.id)
    })
  }

  const menus: Menu[] = [
    {
      key: 'wyrm',
      title: <WyrmIcon />,
      items: [
        { kind: 'item', label: 'About WyrmStar…', opensWindow: true, action: onAbout },
        { kind: 'sep' },
        {
          // Not gated on a project: the keys are the same either way, and the
          // Welcome screen is where someone is most likely to ask.
          kind: 'item',
          label: 'Keyboard Shortcuts…',
          opensWindow: true,
          shortcut: '⌘/',
          action: onShortcuts
        },
        {
          kind: 'item',
          label: helpMode ? 'Stop Guided Help' : 'Guided Help',
          action: () => useWyrm.getState().setHelpMode(!helpMode)
        },
        {
          kind: 'item',
          label: 'Preferences…',
          opensWindow: true,
          shortcut: '⌘,',
          action: onPreferences
        }
      ]
    },
    {
      key: 'file',
      title: 'File',
      items: [
        {
          kind: 'item',
          label: 'New Document',
          shortcut: '⌘N',
          disabled: !hasProject,
          action: () => void useWyrm.getState().addDoc(null)
        },
        {
          kind: 'item',
          label: 'New Folder',
          shortcut: '⇧⌘N',
          disabled: !hasProject,
          action: () => void useWyrm.getState().addFolder(null)
        },
        { kind: 'sep' },
        {
          kind: 'item',
          label: 'Create Save Point…',
          opensWindow: true,
          shortcut: '⌘S',
          disabled: !hasProject,
          action: () => onVersionDialog('commit')
        },
        {
          // F-50: where the work is kept — this folder, drives and cards, GitHub.
          kind: 'item',
          label: 'Save To…',
          opensWindow: true,
          disabled: !hasProject,
          action: onSaveTo
        },
        {
          // F-50 step 3: a backup or a project on GitHub, opened beside this
          // one. With nothing open, the home screen offers the same two.
          kind: 'item',
          label: 'Restore From…',
          opensWindow: true,
          disabled: !hasProject,
          action: onRestoreFrom
        },
        {
          kind: 'item',
          label: 'History',
          opensWindow: true,
          shortcut: '⌘Y',
          disabled: !hasDoc,
          action: () => onVersionDialog('history')
        },
        {
          kind: 'item',
          label: 'Variants…',
          opensWindow: true,
          disabled: !hasDoc,
          action: () => onVersionDialog('variants')
        },
        { kind: 'sep' },
        // I-24: a choice first — blank, from GitHub or from a backup.
        { kind: 'item', label: 'New Project…', opensWindow: true, action: onNewProject },
        {
          kind: 'item',
          label: 'Open Project…',
          opensWindow: true,
          shortcut: '⌘O',
          action: () => void useWyrm.getState().openProject()
        },
        { kind: 'sep' },
        {
          kind: 'item',
          label: 'Compile Manuscript…',
          opensWindow: true,
          shortcut: '⇧⌘E',
          disabled: !hasProject,
          action: onCompile
        },
        {
          kind: 'item',
          label: 'Print Manuscript…',
          opensWindow: true,
          // ⌘P prints what is in front (F-52): the map while it is up.
          shortcut: mainViewKind === 'map' ? undefined : '⌘P',
          disabled: !hasProject,
          action: onPrint
        },
        {
          kind: 'item',
          label: 'Print Map…',
          opensWindow: true,
          shortcut: mainViewKind === 'map' ? '⌘P' : undefined,
          disabled: !hasProject,
          action: () => useWyrm.getState().openMapPrint()
        },
        { kind: 'sep' },
        {
          // In File, where the early Mac kept it. Not gated on a project:
          // the Welcome screen quits too.
          kind: 'item',
          label: 'Quit',
          shortcut: '⌘Q',
          action: () => void useWyrm.getState().quit()
        }
      ]
    },
    {
      key: 'edit',
      title: 'Edit',
      items: [
        // On the page, the page; on the scratch pad, the sheet last written
        // in (F-51). Anywhere else there is nothing for them to act on, and
        // they say so by being off rather than doing nothing.
        {
          kind: 'item',
          label: 'Undo',
          shortcut: '⌘Z',
          disabled: !writingIn,
          action: () => writingIn?.chain().focus().undo().run()
        },
        {
          kind: 'item',
          label: 'Redo',
          shortcut: '⇧⌘Z',
          disabled: !writingIn,
          action: () => writingIn?.chain().focus().redo().run()
        },
        { kind: 'sep' },
        {
          kind: 'item',
          label: 'Bold',
          shortcut: '⌘B',
          disabled: !writingIn,
          action: () => writingIn?.chain().focus().toggleBold().run()
        },
        {
          kind: 'item',
          label: 'Italic',
          shortcut: '⌘I',
          disabled: !writingIn,
          action: () => writingIn?.chain().focus().toggleItalic().run()
        },
        {
          kind: 'item',
          label: 'Highlight',
          shortcut: '⇧⌘H',
          disabled: !writingIn,
          action: () => writingIn?.chain().focus().toggleHighlight().run()
        },
        { kind: 'sep' },
        {
          kind: 'item',
          label: 'Move to Scratch Pad',
          shortcut: '⇧⌘X',
          // Read as the menu opens, so it is live exactly when there is a
          // selection on the page to move, and it is the one on screen.
          disabled: !hasDoc || mainViewKind !== 'doc' || !editor || !selectionOnScreen(editor),
          action: () => void useWyrm.getState().moveToScratchPad()
        }
      ]
    },
    {
      key: 'view',
      title: 'View',
      items: [
        {
          kind: 'item',
          label: typewriterMode ? 'Exit Typewriter Scrolling' : 'Typewriter Scrolling',
          shortcut: '⌥⌘T',
          disabled: !hasProject,
          action: () => useWyrm.getState().setTypewriterMode(!typewriterMode)
        },
        {
          kind: 'item',
          label: focusMode ? 'Exit Focus Mode' : 'Focus Mode',
          shortcut: '⌥⌘F',
          disabled: !hasProject,
          action: onFocusMode
        },
        {
          // F-39. Not gated on `hasProject`, unlike everything above it: this
          // is a property of the window, not of the manuscript, and the
          // Welcome screen is exactly where someone might want it too.
          kind: 'item',
          label: fullScreen ? 'Exit Full Screen' : 'Full Screen',
          shortcut: 'F11',
          action: onFullScreen
        },
        { kind: 'sep' },
        {
          // F-41: the way back from a window that has ended up somewhere
          // unreachable. Clamping is meant to prevent that, but the failure
          // mode is a novel you can see and cannot click, so there has to be a
          // recovery that needs no diagnosis.
          kind: 'item',
          label: 'Clean Up Windows',
          disabled: !hasProject,
          action: () => void useWyrm.getState().cleanUpWindows()
        },
        {
          kind: 'item',
          label: 'Command Palette…',
          opensWindow: true,
          shortcut: '⌘K',
          disabled: !hasProject,
          action: onPalette
        }
      ]
    },
    {
      // The outlining toolset, in one place. These were scattered across
      // View (the board) and Project (five dialogs that sat beside Backup and
      // Sync Settings as though they were housekeeping), which left no way to
      // tell that they are all the same scenes seen differently — as cards,
      // as a line, as a curve, as a cast, as a map. The board is the surface
      // they belong to, so it names the menu and comes first in it.
      key: 'corkboard',
      title: 'Corkboard',
      items: [
        {
          kind: 'item',
          label: onBoard ? 'Manuscript' : 'Corkboard',
          shortcut: '⌥⌘B',
          disabled: !hasProject,
          action: () => useWyrm.getState().toggleCorkboard()
        },
        {
          kind: 'item',
          label: 'Add Card…',
          opensWindow: true,
          shortcut: '⌥⌘N',
          disabled: !hasProject,
          action: () => useWyrm.getState().openAddCard()
        },
        { kind: 'sep' },
        {
          kind: 'item',
          label: 'Timeline…',
          opensWindow: true,
          disabled: !hasProject,
          action: onTimeline
        },
        {
          kind: 'item',
          label: 'Plot Graph…',
          opensWindow: true,
          disabled: !hasProject,
          action: onPlotGraph
        },
        {
          kind: 'item',
          label: 'Plotlines…',
          opensWindow: true,
          disabled: !hasProject,
          action: onPlotlines
        },
        {
          kind: 'item',
          label: 'Character Graph…',
          opensWindow: true,
          disabled: !hasProject,
          action: onCharacterGraph
        },
        { kind: 'item', label: 'World Map', disabled: !hasProject, action: onWorldMap }
      ]
    },
    {
      key: 'project',
      title: 'Project',
      items: [
        {
          kind: 'item',
          label: 'New Glossary Entry…',
          disabled: !hasProject,
          action: () => createEntry('glossary')
        },
        {
          kind: 'item',
          label: 'New Character…',
          disabled: !hasProject,
          action: () => createEntry('character')
        },
        {
          kind: 'item',
          label: 'New World Entry…',
          disabled: !hasProject,
          action: () => createEntry('world')
        },
        { kind: 'sep' },
        {
          kind: 'item',
          label: 'Writing Stats…',
          shortcut: '⇧⌘S',
          disabled: !hasProject,
          action: onStats
        },
        {
          kind: 'item',
          label: 'Browse by Tag…',
          disabled: !hasProject,
          action: onBrowseTags
        },
        {
          kind: 'item',
          label: 'Scratch Pad',
          disabled: !hasProject,
          action: () => useWyrm.getState().showScratchPad()
        },
        { kind: 'sep' },
        {
          kind: 'item',
          label: 'Sync Now',
          opensWindow: true,
          disabled: !canSync,
          // Only to stop an unhandled rejection: `syncNow` raises the quiet
          // needs-attention flag itself before rethrowing, so a failure still
          // reaches the writer through the status bar rather than vanishing.
          action: () => {
            void useWyrm
              .getState()
              .syncNow(true)
              .catch(() => {})
          }
        },
        {
          kind: 'item',
          label: 'Project Search…',
          opensWindow: true,
          shortcut: '⇧⌘F',
          disabled: !hasProject,
          action: onSearch
        }
      ]
    }
  ]

  const runItem = (item: MenuItem): void => {
    if (item.kind !== 'item' || isOff(item)) return
    setOpen(null)
    setActiveItem(-1)
    barRef.current?.querySelector<HTMLElement>('.menu-title')?.blur()
    item.action?.()
  }

  /** Enabled items only — arrow keys must skip what cannot be chosen. */
  const enabledIndexes = (key: string): number[] => {
    const menu = menus.find((m) => m.key === key)
    if (!menu) return []
    return menu.items.flatMap((item, i) => (item.kind === 'item' && !isOff(item) ? [i] : []))
  }

  const openMenu = (key: string, land: 'first' | 'last' | 'none' = 'none'): void => {
    setOpen(key)
    const enabled = enabledIndexes(key)
    setActiveItem(
      land === 'first'
        ? (enabled[0] ?? -1)
        : land === 'last'
          ? (enabled[enabled.length - 1] ?? -1)
          : -1
    )
  }

  const step = (delta: number): void => {
    if (open === null) return
    const enabled = enabledIndexes(open)
    if (enabled.length === 0) return
    const at = enabled.indexOf(activeItem)
    // Wraps at both ends: a menu is a ring, not a list with dead stops.
    const next =
      at === -1
        ? delta > 0
          ? 0
          : enabled.length - 1
        : (at + delta + enabled.length) % enabled.length
    setActiveItem(enabled[next])
  }

  const siblingMenu = (delta: number): void => {
    const at = menus.findIndex((m) => m.key === open)
    if (at === -1) return
    const next = menus[(at + delta + menus.length) % menus.length]
    openMenu(next.key, 'none')
  }

  /** The WAI-ARIA menubar keys, implemented on the bar rather than invented. */
  const onBarKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (open === null) {
      const key = (e.target as HTMLElement).closest('.menu-slot')?.getAttribute('data-menu')
      if (!key) return
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        openMenu(key, 'first')
        return
      }
      // Walking the bar without opening anything is half the ARIA menubar
      // pattern; without it, F10 then → does nothing at all.
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        const at = menus.findIndex((m) => m.key === key)
        const delta = e.key === 'ArrowRight' ? 1 : -1
        const next = menus[(at + delta + menus.length) % menus.length]
        setFocusedMenu(next.key)
        barRef.current?.querySelector<HTMLElement>(`[data-menu="${next.key}"] .menu-title`)?.focus()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        step(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        step(-1)
        break
      case 'ArrowRight':
        e.preventDefault()
        siblingMenu(1)
        break
      case 'ArrowLeft':
        e.preventDefault()
        siblingMenu(-1)
        break
      case 'Home':
        e.preventDefault()
        setActiveItem(enabledIndexes(open)[0] ?? -1)
        break
      case 'End': {
        e.preventDefault()
        const enabled = enabledIndexes(open)
        setActiveItem(enabled[enabled.length - 1] ?? -1)
        break
      }
      case 'Enter':
      case ' ': {
        e.preventDefault()
        const menu = menus.find((m) => m.key === open)
        if (menu && activeItem >= 0) runItem(menu.items[activeItem])
        break
      }
      case 'Escape':
        e.preventDefault()
        // Closing a menu is all this Esc is for; it must not also reach
        // App's Esc-as-back and take the writer off their page.
        e.stopPropagation()
        setOpen(null)
        setActiveItem(-1)
        break
      default: {
        // Type-ahead: jump to the next enabled item starting with that letter,
        // wrapping past the current one so repeats cycle synonyms.
        if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return
        const menu = menus.find((m) => m.key === open)
        if (!menu) return
        const letter = e.key.toLowerCase()
        const enabled = enabledIndexes(open)
        const from = enabled.indexOf(activeItem)
        const ordered = [...enabled.slice(from + 1), ...enabled.slice(0, from + 1)]
        const hit = ordered.find((i) => {
          const item = menu.items[i]
          return item.kind === 'item' && item.label.toLowerCase().startsWith(letter)
        })
        if (hit !== undefined) {
          e.preventDefault()
          setActiveItem(hit)
        }
      }
    }
  }

  return (
    <>
      <div className="menu-bar" role="menubar" ref={barRef} onKeyDown={onBarKeyDown}>
        {menus.map((menu) => (
          <div
            key={menu.key}
            className="menu-slot"
            data-menu={menu.key}
            onMouseEnter={() => open !== null && openMenu(menu.key, 'none')}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={open === menu.key}
              aria-label={menu.key === 'wyrm' ? 'WyrmStar menu' : undefined}
              // Roving tabindex: the bar is one tab stop, arrows move within.
              tabIndex={menu.key === focusedMenu ? 0 : -1}
              onFocus={() => setFocusedMenu(menu.key)}
              className={`menu-title${menu.key === 'wyrm' ? ' wyrm-mark' : ''}${open === menu.key ? ' open' : ''}`}
              onMouseDown={() => (open === menu.key ? setOpen(null) : openMenu(menu.key, 'none'))}
            >
              {menu.title}
            </button>
            {open === menu.key && (
              <div className="menu-drop" role="menu">
                {menu.items.map((item, i) =>
                  item.kind === 'sep' ? (
                    <div key={i} className="menu-sep" />
                  ) : (
                    <button
                      key={i}
                      type="button"
                      role="menuitem"
                      disabled={isOff(item)}
                      data-active={i === activeItem ? 'true' : undefined}
                      className={`menu-item${isOff(item) ? ' disabled' : ''}${i === activeItem ? ' active' : ''}`}
                      onMouseEnter={() => !isOff(item) && setActiveItem(i)}
                      onMouseDown={(e) => {
                        e.stopPropagation()
                        runItem(item)
                      }}
                    >
                      <span>{item.label}</span>
                      {item.shortcut && <span className="shortcut">{item.shortcut}</span>}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        ))}
        {fullScreen && (
          // On Windows, full screen takes away the window's own minimise,
          // restore and close buttons, and maximise now lands there (I-22).
          // This is the way back, where those buttons were.
          <button
            type="button"
            className="menu-exit-full-screen"
            data-help="exit-full-screen"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onFullScreen}
          >
            Exit Full Screen
          </button>
        )}
      </div>
      {open !== null && <div className="menu-overlay" onMouseDown={() => setOpen(null)} />}
    </>
  )
}
