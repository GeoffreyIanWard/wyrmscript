import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX, PointerEvent as ReactPointerEvent } from 'react'
import { MenuBar } from './components/MenuBar'
import { Binder } from './components/Binder'
import { Editor } from './components/Editor'
import { EntityPanel } from './components/EntityPanel'
import { EntityEditor } from './components/EntityEditor'
import { FolderView } from './components/FolderView'
import { Welcome } from './components/Welcome'
import { AboutDialog, PrefsDialog, ShortcutsDialog } from './components/Dialogs'
import { HelpLayer } from './components/HelpLayer'
import { CloneDialog } from './components/CloneDialog'
import { NewProjectDialog } from './components/NewProjectDialog'
import { StatsPage } from './components/StatsPage'
import { TagBrowser } from './components/TagBrowser'
import { ScratchPad } from './components/ScratchPad'
import { TimelineDialog } from './components/TimelineDialog'
import { PlotGraphDialog } from './components/PlotGraphDialog'
import { PlotlinesDialog } from './components/PlotlinesDialog'
import { CharacterGraphDialog } from './components/CharacterGraphDialog'
import { WorldMap } from './components/WorldMap'
import { CommitDialog, HistoryDialog, VariantsDialog } from './components/VersionDialogs'
import { CompileDialog } from './components/CompileDialog'
import {
  MIN_WIDTH,
  cascadeFor,
  clampToDesktop,
  fullBleed,
  moveBy,
  resizeBy,
  sameGeometry
} from './lib/windowGeometry'
import type { Size } from './lib/windowGeometry'
import { isVerticalModeKey } from './lib/verticalMode'
import { useWindowDrag } from './lib/useWindowDrag'
import type { WindowGeometry } from '../../shared/types'
import { SaveDrawer, type SaveDrawerTab } from './components/SaveDrawer'
import { SaveLine } from './components/SaveLine'
import { Carriage, DeckKeys } from './components/TypewriterDeck'
import { MergeScreen } from './components/MergeScreen'
import { CommandPalette } from './components/CommandPalette'
import { SearchDialog } from './components/SearchDialog'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Corkboard } from './components/Corkboard'
import { WyrmIcon } from './components/icons'
import { useWyrm } from './store'
import type { ProjectSlice } from './store'
import { api, isElectron } from './lib/api'
import { summarize } from './lib/stats'
import { errorMessage } from './lib/errors'
import { DEFAULT_COMPILE_OPTIONS } from './lib/compile'

import { DEFAULT_APPEARANCE } from '../../shared/types'
import type { PrinterInfo } from '../../shared/types'

const isElectronMac = /Macintosh/.test(navigator.userAgent) && /Electron/.test(navigator.userAgent)
/** F-39: Windows Electron gets a hidden title bar plus a native caption-button
 *  overlay, so the menu bar needs clearance on the right the way the macOS
 *  build already needs it on the left for the traffic lights. */
const isElectronWin = /Windows/.test(navigator.userAgent) && /Electron/.test(navigator.userAgent)

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

/** Vertical Mode on or off (F-55), remembered like the rest of the look. */
function toggleVertical(): void {
  const state = useWyrm.getState()
  void state.setAppearance({ verticalMode: !(state.appearance?.verticalMode ?? false) })
}

function StatusBar({
  onOpenSaveTo
}: {
  onOpenSaveTo: (locationId?: string, tab?: SaveDrawerTab) => void
}): JSX.Element {
  const wordCount = useWyrm((s) => s.wordCount)
  const helpMode = useWyrm((s) => s.helpMode)
  const saveState = useWyrm((s) => s.saveState)
  const activeDoc = useWyrm((s) => s.activeDoc)
  // Select the stable slices and derive during render — a selector returning a
  // fresh object re-renders forever (house rule).
  const dailyStats = useWyrm((s) => s.dailyStats)
  const statsSettings = useWyrm((s) => s.statsSettings)
  const now = useNow(30000)

  const today = statsSettings ? summarize(dailyStats, statsSettings) : null

  const saveLabel = saveState === 'saved' ? 'SAVED' : saveState === 'saving' ? 'SAVING…' : 'EDITED'
  // One switch covers every ambient counter (here and in the editor header):
  // a writer who does not want to watch a number climb does not want it in
  // two places. Writing Stats still answers on demand.
  const showCounter = statsSettings?.showCounter ?? true

  return (
    <div className="status-bar">
      {showCounter && <span data-help="word-count">{wordCount.toLocaleString()} WORDS</span>}
      {activeDoc?.meta.status && <span>{activeDoc.meta.status.toUpperCase()}</span>}
      <span data-help="save-state">{saveLabel}</span>
      {showCounter && today && (
        <span
          className={today.goalMet ? 'stat-goal met' : 'stat-goal'}
          title="Words today, from your checkpoint history"
        >
          {/* A sign only when it means something: an unadorned "340" reads as
              progress, "−340" as a day of cutting. */}
          {today.today > 0 ? '+' : ''}
          {today.today.toLocaleString()} TODAY
          {statsSettings && statsSettings.dailyGoal > 0 && ` / ${statsSettings.dailyGoal}`}
          {today.goalMet && ' ★'}
        </span>
      )}
      <span className="spacer" />
      {/* F-50: where the work is kept, one envelope per place. It replaces
          the old place label (◆ LOCAL, ◆ SYNCED…) and the checkpoint age,
          and keeps their rule: say what is true, never claim a copy that is
          not there (a GitHub link gone from .git/config is an envelope
          marked "!", never a filled one). The preview still says it is a
          demo, since nothing in it reaches a disk. */}
      {!isElectron && <span>◇ DEMO — IN MEMORY</span>}
      <SaveLine now={now} onOpen={onOpenSaveTo} />
      {/* The way in. In the status bar because it is always there and always
          the same size — a question mark in the chrome is the oldest
          convention there is for "what is this?". */}
      <button
        type="button"
        className={`help-toggle${helpMode ? ' on' : ''}`}
        aria-pressed={helpMode}
        aria-label="Guided help"
        title="Guided help"
        onClick={() => useWyrm.getState().setHelpMode(!helpMode)}
      >
        ?
      </button>
    </div>
  )
}

/** The writing terminal, or a bible entry or folder listing in its place. */
/**
 * The desktop's usable size in pixels.
 *
 * Measured rather than assumed: window clamping has to know the real bounds,
 * and they change with the OS window, Focus Mode, and the menu bar's height.
 * Falls back to the viewport before the first measurement lands, and in jsdom,
 * which reports zero for everything.
 */
function useDesktopSize(): Size {
  // Seeded from the viewport rather than zero, and returned as-is, so the
  // identity is stable. Returning a freshly-built fallback object on every
  // render would make every effect depending on this re-run constantly —
  // which is not just wasteful, it hides real dependency bugs by papering
  // over them.
  const [size, setSize] = useState<Size>(() => ({
    width: window.innerWidth,
    height: window.innerHeight
  }))
  useEffect(() => {
    const read = (): void => {
      const el = document.querySelector('.desktop-windows')
      const rect = el?.getBoundingClientRect()
      // A degenerate measurement is worse than none. Before the first project
      // renders, `.desktop` is empty and measures exactly its own padding —
      // 28x28 — and a window sized from that is a 28-pixel square the writer
      // cannot read, click, or resize back. Anything narrower than a window's
      // own minimum is not a desktop.
      if (!rect || rect.width < MIN_WIDTH) return
      setSize((current) =>
        current.width === rect.width && current.height === rect.height
          ? current
          : { width: rect.width, height: rect.height }
      )
    }
    read()
    const observer = new ResizeObserver(read)
    const el = document.querySelector('.desktop-windows')
    if (el) observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return size
}

/**
 * Everything a project window needs to be dragged, resized and stacked
 * (F-41 step 4).
 *
 * A hook rather than props because both window kinds — the live one in front
 * and the snapshots behind it — need identical behaviour, and hooks cannot be
 * called from inside the `.map` that renders them. Each window is therefore a
 * component, and this is what they share.
 */
function useWindowChrome(path: string): {
  style: CSSProperties
  onTitlePointerDown: (e: ReactPointerEvent) => void
  onGrowPointerDown: (e: ReactPointerEvent) => void
} {
  const geometry = useWyrm((s) => s.windowGeometry[path])
  const desktop = useDesktopSize()

  // Read through getters rather than closing over the value: a drag lasts
  // many frames, and capturing a stale geometry would make the window jump
  // back to where it was when the drag began.
  const getGeometry = useCallback(
    () => useWyrm.getState().windowGeometry[path] ?? fullBleed(desktop),
    [path, desktop]
  )
  const getDesktop = useCallback(() => desktop, [desktop])
  const commit = useCallback(
    (next: WindowGeometry, done: boolean) => {
      useWyrm.getState().moveWindow(path, next)
      // Only the end of a gesture reaches disk; a pointermove-rate write would
      // hit the settings file a hundred times per drag.
      if (done) void useWyrm.getState().persistWindow(path)
    },
    [path]
  )

  const onTitlePointerDown = useWindowDrag({
    getGeometry,
    getDesktop,
    apply: moveBy,
    onCommit: commit
  })
  const onGrowPointerDown = useWindowDrag({
    getGeometry,
    getDesktop,
    apply: resizeBy,
    onCommit: commit
  })

  const g = geometry ?? fullBleed(desktop)
  return {
    style: { left: g.x, top: g.y, width: g.width, height: g.height },
    onTitlePointerDown,
    onGrowPointerDown
  }
}

/** The classic bottom-right grow box. Sized and styled in retro.css. */
function GrowBox({
  onPointerDown
}: {
  onPointerDown: (e: ReactPointerEvent) => void
}): JSX.Element {
  return (
    <div
      className="grow-box"
      role="separator"
      aria-label="Resize window"
      // Stops propagation before resizing: the window's click-to-focus surface
      // is on pointerdown, and raising a background window swaps the store's
      // focused slice, which unmounts this component mid-gesture and kills the
      // drag. So a corner grab resizes in place. The title bar deliberately
      // does the opposite — clicking it raises, because that is the main way
      // to bring a window forward.
      onPointerDown={(e) => {
        e.stopPropagation()
        onPointerDown(e)
      }}
    />
  )
}

/**
 * A minimised project, as an icon on the desktop.
 *
 * Auto-arranged along the bottom rather than placed freely. Draggable icons
 * would be more faithful to a real desktop, but they introduce the one thing
 * windowing must never do — put something where the writer cannot find it —
 * and a row that is always in the same place costs nothing to look at.
 *
 * A single click restores. Classic Mac wanted a double-click because the
 * first click selected the icon; there is no selection here for it to
 * compete with, so a hidden second click would be a gesture nobody discovers.
 */
function MinimizedIcons({
  paths,
  parked
}: {
  paths: string[]
  parked: Record<string, ProjectSlice>
}): JSX.Element | null {
  if (paths.length === 0) return null
  return (
    <div className="desktop-icons">
      {paths.map((path) => {
        const title = parked[path]?.project?.data.title ?? 'Untitled'
        return (
          <button
            key={path}
            type="button"
            className="desktop-icon"
            aria-label={`Restore ${title}`}
            // Restores a minimised project, and brings forward one that is
            // only out of sight (Vertical Mode, F-55).
            onClick={() => void useWyrm.getState().focusProject(path)}
          >
            <WyrmIcon size={22} />
            <span className="desktop-icon-label">{title}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The focused window's title bar: at the top of the window, or on the deck
 *  under the paper in Vertical Mode (F-55). */
function ProjectTitleBar({
  path,
  title,
  focusMode,
  onToggleFocusMode,
  onPointerDown
}: {
  path: string
  title: string
  focusMode: boolean
  onToggleFocusMode: () => void
  onPointerDown?: (e: ReactPointerEvent) => void
}): JSX.Element {
  return (
    <div className="title-bar" onPointerDown={onPointerDown}>
      <button
        type="button"
        aria-label="Close Project"
        className="close-box"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => void useWyrm.getState().closeProject(path)}
      />
      <span className="title">{title}</span>
      {/* The zoom box is the period-correct glyph for "fill the screen" —
            reusing it beats inventing a modern expand icon. */}
      {/* F-41 step 6: a third box. Classic Mac had two, but Focus Mode
            already owns the zoom box and changing what an existing control
            does would be worse than being one glyph less period-correct. */}
      <button
        type="button"
        className="minimize-box"
        data-help="minimize-box"
        aria-label={`Minimize ${title}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => void useWyrm.getState().minimizeProject(path)}
      />
      <button
        type="button"
        className="zoom-box"
        data-help="zoom-box"
        aria-label={focusMode ? 'Exit Focus Mode' : 'Enter Focus Mode'}
        aria-pressed={focusMode}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onToggleFocusMode}
      />
    </div>
  )
}

/**
 * The project in front: the live application, with a real editor.
 *
 * A component rather than inline JSX because it needs `useWindowChrome`, and
 * a hook cannot be called from inside the `.map` that renders the windows.
 */
function FocusedProjectWindow({
  path,
  title,
  alone,
  vertical,
  focusMode,
  onToggleFocusMode,
  children
}: {
  path: string
  title: string
  /** The only project open, which keeps the full-bleed layout it always had. */
  alone: boolean
  /** Vertical Mode: the window is the whole app, and its title bar is on the
   *  deck, drawn with the rest of it. */
  vertical: boolean
  focusMode: boolean
  onToggleFocusMode: () => void
  children: React.ReactNode
}): JSX.Element {
  const { style, onTitlePointerDown, onGrowPointerDown } = useWindowChrome(path)
  return (
    <div
      className={`mac-window ${alone ? 'main-window' : 'project-window'}`}
      style={alone ? undefined : { ...style, zIndex: 50 }}
    >
      {!vertical && (
        <ProjectTitleBar
          path={path}
          title={title}
          focusMode={focusMode}
          onToggleFocusMode={onToggleFocusMode}
          onPointerDown={alone ? undefined : onTitlePointerDown}
        />
      )}
      {children}
      {/* A lone window fills the desktop, so there is nothing to resize it to. */}
      {!alone && <GrowBox onPointerDown={onGrowPointerDown} />}
    </div>
  )
}

/**
 * A project that is open but not in front.
 *
 * It renders from that project's parked state, which is a snapshot rather
 * than a live editor — the TipTap instance belongs to the focused window (see
 * `store.ts`'s slice notes). So this deliberately shows the manuscript as a
 * page of text with no caret and no selection: it reads as the document it
 * is, while never inviting keystrokes that would go somewhere else. Clicking
 * anywhere brings it forward, at which point it becomes the real thing.
 */
function InactiveProjectWindow({
  path,
  slice,
  zIndex,
  onFocus,
  onClose
}: {
  path: string
  slice: ProjectSlice
  zIndex: number
  onFocus: () => void
  onClose: () => void
}): JSX.Element {
  const title = slice.project?.data.title ?? 'Untitled'
  const { style, onTitlePointerDown, onGrowPointerDown } = useWindowChrome(path)
  return (
    <div
      className="mac-window project-window inactive"
      style={{ ...style, zIndex }}
      // A window is brought forward by clicking anywhere in it, not just its
      // title bar — that is what every desktop does, and hunting for the bar
      // would be a small cruelty in a cascade.
      //
      // Deliberately `onPointerDown`, not `onMouseDown`: the drag handler on
      // the title bar calls `preventDefault`, which suppresses the
      // compatibility mouse events entirely. Listening for mousedown meant
      // clicking a background window's title bar silently failed to raise it.
      onPointerDown={onFocus}
    >
      <div className="title-bar" onPointerDown={onTitlePointerDown}>
        <button
          type="button"
          aria-label={`Close ${title}`}
          className="close-box"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        />
        <span className="title">{title}</span>
        <button
          type="button"
          className="minimize-box"
          aria-label={`Minimize ${title}`}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            void useWyrm.getState().minimizeProject(path)
          }}
        />
      </div>
      <div className="inactive-page">{slice.activeDoc?.body ?? ''}</div>
      {/* Names the project, not just the document: in a cascade this strip is
          often the only part of the window not covered, and the title bar
          above it may be behind the window in front. */}
      <div className="inactive-hint">
        {title}
        {slice.activeDoc?.meta.title ? ` — ${slice.activeDoc.meta.title}` : ''} — click to bring
        forward
      </div>
      <GrowBox onPointerDown={onGrowPointerDown} />
    </div>
  )
}

function MainPane({
  onTimeline,
  onPlotGraph,
  onPlotlines,
  onCharacterGraph,
  onWorldMap
}: {
  onTimeline: () => void
  onPlotGraph: () => void
  onPlotlines: () => void
  onCharacterGraph: () => void
  onWorldMap: () => void
}): JSX.Element {
  const mainView = useWyrm((s) => s.mainView)
  if (mainView.kind === 'entity') return <EntityEditor key={mainView.id} entityId={mainView.id} />
  if (mainView.kind === 'folder') return <FolderView key={mainView.id} folderId={mainView.id} />
  if (mainView.kind === 'stats') return <StatsPage />
  if (mainView.kind === 'tags') return <TagBrowser />
  if (mainView.kind === 'scratch') return <ScratchPad />
  if (mainView.kind === 'map') return <WorldMap />
  if (mainView.kind === 'corkboard')
    return (
      <Corkboard
        onTimeline={onTimeline}
        onPlotGraph={onPlotGraph}
        onPlotlines={onPlotlines}
        onCharacterGraph={onCharacterGraph}
        onWorldMap={onWorldMap}
      />
    )
  return <Editor />
}

function App(): JSX.Element {
  const quittingUi = useWyrm((s) => s.quittingUi)
  // Falls back to the defaults for the first paint only; the stored appearance
  // arrives with boot(). Rendering nothing until then would flash an empty
  // window, which is worse than one frame in the default palette.
  const appearance = useWyrm((s) => s.appearance) ?? DEFAULT_APPEARANCE
  const setAppearance = useWyrm((s) => s.setAppearance)
  const screenRef = useRef<HTMLDivElement>(null)
  // Told by the window, never toggled here: it can go full screen by routes
  // the page never sees, like the maximise button on Windows (I-22).
  const [fullScreen, setFullScreen] = useState(false)
  useEffect(() => api.onFullScreenChanged(setFullScreen), [])
  const typewriterMode = useWyrm((s) => s.typewriterMode)
  const printSettings = useWyrm((s) => s.printSettings)
  // F-38: fetched when Preferences opens rather than at boot — the printer
  // list is an OS query whose answer changes while the app runs (a printer
  // added, a laptop leaving a network), and nothing outside this dialog
  // needs it.
  const [printers, setPrinters] = useState<PrinterInfo[]>([])
  const statsSettings = useWyrm((s) => s.statsSettings)
  const setStatsSettings = useWyrm((s) => s.setStatsSettings)
  const [prefsOpen, setPrefsOpen] = useState(false)
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [plotGraphOpen, setPlotGraphOpen] = useState(false)
  const [plotlinesOpen, setPlotlinesOpen] = useState(false)
  const [characterGraphOpen, setCharacterGraphOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [cloneOpen, setCloneOpen] = useState(false)
  // 'github': straight to naming a novel to keep there, from the home screen's
  // list of GitHub novels when there are none (I-28).
  const [newProjectOpen, setNewProjectOpen] = useState<false | 'choose' | 'github'>(false)
  const [versionDialog, setVersionDialog] = useState<'commit' | 'history' | 'variants' | null>(null)
  const [compileOpen, setCompileOpen] = useState(false)
  /**
   * F-50: the Save To drawer — open, and where it opens: a tab (the palette's
   * GitHub and Restore From), and a card to focus (an envelope's location).
   * It replaced the Backup and Sync dialogs (step 3).
   */
  const [saveTo, setSaveTo] = useState<{ tab?: SaveDrawerTab; focus?: string } | null>(null)
  const openSaveTo = useCallback((tab?: SaveDrawerTab, focus?: string): void => {
    setSaveTo({ tab, focus })
  }, [])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  /** F-38: printing happens without a dialog, so a failure needs somewhere
   *  to land — silence would read as "nothing happened". */
  const [printError, setPrintError] = useState<string | null>(null)
  // Distraction-free writing (F-09): binder, side panel and status bar hide;
  // the page keeps its own measure and centres in the space that's left.
  // Deliberately not persisted — a fresh launch always starts in the normal
  // view.
  const [focusMode, setFocusMode] = useState(false)

  /**
   * F-41 step 5: a dialog belongs to the project that was in front when it
   * was opened.
   *
   * Dialogs are app-modal and read the focused project live, which is the
   * settled design — but the menu bar sits above the dialog overlay, so the
   * project underneath a dialog *can* change while it is open (File → Open in
   * New Window, or ⇧⌘O). The dialog would then silently retarget: Compile
   * opened for one novel, exporting another. Closing on a focus change is the
   * honest resolution — the writer re-opens it against the project they can
   * now see, rather than acting on one they cannot.
   */
  const closeAllDialogs = useCallback((): void => {
    setPrefsOpen(false)
    setTimelineOpen(false)
    setPlotGraphOpen(false)
    setPlotlinesOpen(false)
    setCharacterGraphOpen(false)
    setVersionDialog(null)
    setCompileOpen(false)
    setSaveTo(null)
    setPaletteOpen(false)
    setSearchOpen(false)
    // Deliberately not About: it belongs to the application, not a project,
    // and dismissing it on a window change would just be rude.
  }, [])

  const focusedPath = useWyrm((s) => s.project?.path)
  const previousFocused = useRef<string | undefined>(undefined)
  useEffect(() => {
    // Not on the first project opening — there was nothing to retarget from.
    if (previousFocused.current !== undefined && previousFocused.current !== focusedPath) {
      closeAllDialogs()
    }
    previousFocused.current = focusedPath
  }, [focusedPath, closeAllDialogs])
  // Set by MenuBar so ⌥F / F10 can move focus into the bar without App
  // reaching into its DOM (F-07).
  const focusMenusRef = useRef<(() => void) | null>(null)
  const syncConflicts = useWyrm((s) => s.syncConflicts)
  // When conflicts come up (Resolve…, Save Now, Sync Now), the drawer steps
  // aside for the merge screen (F-51), which takes the window: a dialog left
  // over it would hide the screen it opened (F-50 step 5).
  useEffect(
    () =>
      useWyrm.subscribe((state, prev) => {
        if (state.syncConflicts != null && prev.syncConflicts == null) setSaveTo(null)
      }),
    []
  )

  const project = useWyrm((s) => s.project)
  const booted = useWyrm((s) => s.booted)
  const parked = useWyrm((s) => s.parked)
  const openPaths = useWyrm((s) => s.openPaths)
  const windowGeometry = useWyrm((s) => s.windowGeometry)
  const minimized = useWyrm((s) => s.minimized)
  const onPage = useWyrm((s) => s.mainView.kind === 'doc')
  /** The corkboard and the world map take the whole window, binder included. */
  const boardOpen = useWyrm((s) => s.mainView.kind === 'corkboard' || s.mainView.kind === 'map')
  const boot = useWyrm((s) => s.boot)
  // F-55. Only with a project in front: the home screen and a desktop of
  // minimised novels have no paper to put above a deck.
  const vertical = appearance.verticalMode && project != null && !minimized.includes(project.path)

  // F-41: a window with no remembered position gets one. Done here rather than
  // in the store because only the view knows how big the desktop is, and the
  // answer changes with the OS window and Focus Mode.
  const desktopSize = useDesktopSize()
  useEffect(() => {
    // Wait for a believable desktop before placing anything; see useDesktopSize.
    if (desktopSize.width < MIN_WIDTH) return
    const state = useWyrm.getState()
    state.openPaths.forEach((openPath, index) => {
      if (state.windowGeometry[openPath]) return
      state.moveWindow(
        openPath,
        state.openPaths.length === 1 ? fullBleed(desktopSize) : cascadeFor(index, desktopSize)
      )
    })
    // Watches the geometry too: Clean Up Windows empties it, and without this
    // the windows would be forgotten and never laid out again — leaving the
    // writer with no windows at all, which is worse than the problem it was
    // meant to solve.
  }, [openPaths, desktopSize, windowGeometry])

  // Nothing may leave a window somewhere the writer cannot reach.
  //
  // Depends on the geometry as well as the desktop, because the dangerous case
  // is a *restored* position: reopening a project on a smaller screen than the
  // one it was last arranged on puts its window outside the frame, and a
  // desktop-only dependency would never re-check it — the desktop has not
  // changed since the app started. `sameGeometry` makes this idempotent, so
  // depending on the value it writes cannot loop.
  useEffect(() => {
    if (desktopSize.width < MIN_WIDTH) return
    const state = useWyrm.getState()
    for (const [openPath, geometry] of Object.entries(state.windowGeometry)) {
      const clamped = clampToDesktop(geometry, desktopSize)
      if (!sameGeometry(geometry, clamped)) state.moveWindow(openPath, clamped)
    }
  }, [desktopSize, windowGeometry])

  useEffect(() => {
    void boot()
  }, [boot])

  // F-38. Uses the compile dialog's defaults rather than opening it first:
  // "print the manuscript" is a single intent, and anyone wanting to choose
  // scenes or separators is already reaching for Compile Manuscript instead.
  const runPrint = (): void => {
    void useWyrm
      .getState()
      .printManuscript(DEFAULT_COMPILE_OPTIONS)
      .catch((err) => setPrintError(errorMessage(err)))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Enter the menu bar. Checked by e.code (the physical key), not e.key:
      // macOS remaps Option+letter to an accented/special character at the
      // .key layer — Option+F reports as 'ƒ', never 'f' — so an e.key check
      // here silently never fires. F10 stays too, for the Windows convention
      // and because it needs no modifier at all, but it needs Fn on most Mac
      // keyboards, which was the actual complaint (F-07).
      if (e.key === 'F10' || (e.altKey && !e.metaKey && !e.shiftKey && e.code === 'KeyF')) {
        e.preventDefault()
        focusMenusRef.current?.()
        return
      }
      // F11 — real OS fullscreen (F-39), the only thing that covers the
      // Windows taskbar; maximize never does. Deliberately left alone outside
      // Electron: the browser's own F11 already does this, and swallowing it
      // would take a working shortcut away in the preview.
      if (e.key === 'F11' && isElectron) {
        e.preventDefault()
        void api.toggleFullScreen()
        return
      }
      // Esc, in priority order (F-14, then F-36): a dialog wins first —
      // `useFocusTrap` stops propagation for Esc, so a dialog with focus
      // inside never reaches this handler, but focus can go loose (a click
      // on the overlay's own backdrop), so the open-dialog check is a real
      // guard rather than a belt-and-braces one. Every dialog in the app
      // renders `.dialog-overlay`, which makes this one query cover all of
      // them — including any added later — instead of a list of booleans
      // that would silently fall out of date. Next, unwind one story-bible
      // detour. Only once neither applies does Esc exit Focus Mode — last in
      // the chain, so a writer deep in a bible detour inside Focus Mode
      // steps back through their trail before the mode itself closes,
      // rather than Esc changing what's on screen twice in one keypress.
      if (e.key === 'Escape') {
        if (document.querySelector('.dialog-overlay')) return
        // The merge screen's Esc is its own (Later): going back would move
        // the view it covers, out of sight.
        if (useWyrm.getState().syncConflicts != null) return
        // A control that uses Esc for itself — cancelling a rename, closing a
        // menu — stops it from reaching here, so one keypress never does two
        // things. Not `defaultPrevented`: ProseMirror prevents the default of
        // every Esc pressed in the editor, used or not, so that would stop
        // Esc from ever going back from the page.
        // On the page in Focus Mode, Esc leaves Focus Mode before it goes
        // anywhere: a scene opened from a corkboard card remembers the board,
        // and drafting in it for an hour must not end with Esc swapping the
        // text for the board. A story-bible detour inside Focus Mode still
        // unwinds first, as it always has — that view is not the page.
        if (focusMode && useWyrm.getState().mainView.kind === 'doc') {
          e.preventDefault()
          setFocusMode(false)
          return
        }
        if (useWyrm.getState().goBack()) {
          e.preventDefault()
          return
        }
        if (focusMode) {
          e.preventDefault()
          setFocusMode(false)
        }
        return
      }
      if (!(e.metaKey || e.ctrlKey)) return
      const state = useWyrm.getState()
      if (e.key === 's' && !e.shiftKey) {
        e.preventDefault()
        if (state.project) {
          void state.flushSave().then(() => setVersionDialog('commit'))
        }
      } else if ((e.key === 'S' || (e.key === 's' && e.shiftKey)) && state.project) {
        // ⇧⌘S — Writing Stats page (F-26).
        e.preventDefault()
        state.showStats()
      } else if (e.shiftKey && !e.altKey && e.key.toLowerCase() === 'x' && state.activeDoc) {
        // ⇧⌘X — Move to Scratch Pad (F-51). Shift must really be held, never
        // inferred from an uppercase key: with Caps Lock on, ⌘X reports "X",
        // and an ordinary cut must never become a move. Only with focus in
        // the page itself: in a tag or rename field (or a dialog) the page
        // keeps its selection but nobody can see it, and moving text the
        // writer cannot see is not a cut they chose. Once per press: a held
        // key repeats.
        const page = state.editor?.view.dom
        if (!page || !page.contains(document.activeElement)) return
        e.preventDefault()
        if (e.repeat) return
        void state.moveToScratchPad()
      } else if (e.key === 'q' && !e.shiftKey && !e.altKey) {
        // ⌘Q (Ctrl+Q off the Mac). On the Mac the app menu's own ⌘Q usually
        // gets there first; either way it is the same quit, saving first.
        e.preventDefault()
        void state.quit()
      } else if (e.key === 'o' && !e.shiftKey) {
        // ⌘O — the menu has advertised this since Phase 2 but nothing was ever
        // bound to it, so it silently did nothing. Fixed here rather than
        // adding a second decorative shortcut beside it.
        e.preventDefault()
        void state.openProject()
      } else if ((e.key === 'O' || (e.key === 'o' && e.shiftKey)) && state.project) {
        // ⇧⌘O — open alongside, in its own window (F-41). ⌘O does the same
        // now (I-24), and Open in New Window… went from the menu with it;
        // the key stays for hands that learned it.
        e.preventDefault()
        void state.openAnotherProject()
      } else if (e.key === 'y' && state.activeDoc) {
        e.preventDefault()
        void state.flushSave().then(() => setVersionDialog('history'))
      } else if (e.key === 'n' && !e.shiftKey && !e.altKey && state.project) {
        e.preventDefault()
        void state.addDoc(null)
      } else if ((e.key === 'N' || (e.key === 'n' && e.shiftKey)) && !e.altKey && state.project) {
        e.preventDefault()
        void state.addFolder(null)
      } else if ((e.key === 'E' || (e.key === 'e' && e.shiftKey)) && state.project) {
        e.preventDefault()
        setCompileOpen(true)
      } else if (e.key === 'p' && !e.shiftKey && !e.altKey && state.project) {
        // ⌘P — print (F-38). Overrides the browser's own print in the
        // preview deliberately: printing the app's chrome is never what a
        // writer means here. It prints what is in front: the map, while the
        // map is up (F-52), with its Print panel; otherwise the manuscript.
        e.preventDefault()
        if (state.mainView.kind === 'map') state.openMapPrint()
        else runPrint()
      } else if (e.key === 'k' && !e.altKey && state.project) {
        e.preventDefault()
        setPaletteOpen(true)
      } else if ((e.key === 'F' || (e.key === 'f' && e.shiftKey)) && !e.altKey && state.project) {
        e.preventDefault()
        setSearchOpen(true)
      } else if (e.altKey && e.metaKey && !e.shiftKey && e.code === 'KeyF' && state.project) {
        // ⌥⌘F — Focus mode (F-09). Same e.code reasoning as the menu-bar
        // entry above: Option remaps e.key, so this must not check 'f'.
        e.preventDefault()
        setFocusMode((v) => !v)
      } else if (isVerticalModeKey(e) && state.project) {
        // ⌥⌘V — Vertical Mode (F-55), Ctrl+Alt+V off the Mac.
        e.preventDefault()
        if (!e.repeat) toggleVertical()
      } else if (e.altKey && e.metaKey && !e.shiftKey && e.code === 'KeyN' && state.project) {
        // ⌥⌘N — Add Card, from anywhere: it brings the board up with the
        // dialog open. e.code for the same reason as ⌥⌘B below. Not over
        // another dialog: its trap would take focus into a form hidden
        // behind the one the writer is looking at.
        e.preventDefault()
        if (document.querySelector('.dialog-overlay')) return
        state.openAddCard()
      } else if (e.altKey && e.metaKey && !e.shiftKey && e.code === 'KeyB' && state.project) {
        // ⌥⌘B — between the corkboard and the manuscript, the two places a
        // writer works. Same `e.code` reasoning as ⌥⌘F and ⌥⌘T: Option
        // remaps e.key (⌥B is "∫" on macOS), so checking 'b' would mean the
        // shortcut silently did nothing on the platform it was designed for.
        e.preventDefault()
        state.toggleCorkboard()
      } else if (e.altKey && e.metaKey && !e.shiftKey && e.code === 'KeyT' && state.project) {
        // ⌥⌘T — Typewriter scrolling (F-37). Same e.code reasoning as ⌥⌘F.
        e.preventDefault()
        state.setTypewriterMode(!state.typewriterMode)
      } else if (e.key === '/') {
        // ⌘/ — the legend. Not gated on a project: someone on the Welcome
        // screen asking what the keys are deserves an answer too.
        e.preventDefault()
        setShortcutsOpen(true)
      } else if (e.key === ',') {
        e.preventDefault()
        setPrefsOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // focusMode must be a real dependency, not read via a stale closure —
    // this effect only ever ran once before, so Esc always saw the Focus
    // Mode value from first mount (false) no matter how many times it was
    // actually toggled since (F-36).
  }, [focusMode])

  // F-39, Windows: keep the native caption buttons in the palette's colours.
  // The values are read back out of the live DOM rather than mapped in TS,
  // so `retro.css` stays the only place a palette's ink/paper is defined —
  // a second copy here would silently drift the first time a palette is
  // retuned. Runs after paint, so `data-palette` is already applied.
  useEffect(() => {
    if (!prefsOpen) return
    let live = true
    void api.listPrinters().then((list) => live && setPrinters(list))
    return () => {
      live = false
    }
  }, [prefsOpen])

  useEffect(() => {
    if (!isElectronWin || !screenRef.current) return
    const styles = getComputedStyle(screenRef.current)
    const paper = styles.getPropertyValue('--paper').trim()
    const ink = styles.getPropertyValue('--ink').trim()
    if (paper && ink) void api.setTitleBarOverlay(paper, ink)
  }, [appearance.palette, appearance.accents])

  // Quitting (F-49): everything else closes, and saves as it closes.
  if (quittingUi)
    return (
      <div className="screen" data-palette={appearance.palette} data-accents={appearance.accents}>
        <div className="quitting" role="status">
          Saving your work…
        </div>
      </div>
    )

  return (
    <div
      ref={screenRef}
      className={`screen${isElectronMac ? ' is-electron-mac' : ''}${
        isElectronWin ? ' is-electron-win' : ''
      }${fullScreen ? ' is-full-screen' : ''}${vertical ? ' vertical' : ''}`}
      data-centered={typewriterMode ? 'on' : 'off'}
      data-accents={appearance.accents}
      data-palette={appearance.palette}
      data-indent={appearance.firstLineIndent ? 'on' : 'off'}
      style={
        {
          // Geometry rides as inline custom properties so the page reflows
          // live while a stepper is held down (F-06).
          '--measure': `${appearance.measure}ch`,
          '--prose-size': `${appearance.fontSize}px`,
          '--prose-leading': String(appearance.lineHeight)
        } as CSSProperties
      }
    >
      <MenuBar
        onAbout={() => setAboutOpen(true)}
        onShortcuts={() => setShortcutsOpen(true)}
        onPreferences={() => setPrefsOpen(true)}
        onVersionDialog={(dialog) => {
          void useWyrm
            .getState()
            .flushSave()
            .then(() => setVersionDialog(dialog))
        }}
        onCompile={() => setCompileOpen(true)}
        onPrint={runPrint}
        onSaveTo={() => openSaveTo()}
        onStats={() => useWyrm.getState().showStats()}
        onBrowseTags={() => useWyrm.getState().showTags()}
        onTimeline={() => setTimelineOpen(true)}
        onPlotGraph={() => setPlotGraphOpen(true)}
        onPlotlines={() => setPlotlinesOpen(true)}
        onCharacterGraph={() => setCharacterGraphOpen(true)}
        onWorldMap={() => useWyrm.getState().showMap()}
        onRestoreFrom={() => openSaveTo('restore')}
        onNewProject={() => setNewProjectOpen('choose')}
        onSearch={() => setSearchOpen(true)}
        onPalette={() => setPaletteOpen(true)}
        focusMode={focusMode}
        onFocusMode={() => setFocusMode((v) => !v)}
        onFullScreen={() => void api.toggleFullScreen()}
        fullScreen={fullScreen}
        verticalMode={appearance.verticalMode}
        onVerticalMode={toggleVertical}
        registerFocusMenus={(focus) => {
          focusMenusRef.current = focus
        }}
      />
      {/* F-55: the menu bar is beneath the paper in Vertical Mode, and it was
          the window's handle. The strip is that handle, with room for the
          window's own buttons, so it is only there where the app draws its
          own frame; in full screen the paper has the top edge to itself. */}
      {vertical && (isElectronMac || isElectronWin) && !fullScreen && (
        <div className="vertical-handle">
          <span>{project.data.title}</span>
        </div>
      )}
      <div className="desktop">
        {/* The windows get their own box so the minimised-project strip below
            is real layout rather than an overlay. A strip floating on top
            would cover the status bar of any window reaching the bottom —
            word count and save state — and `.main-window`'s full-bleed inset
            would ignore it entirely. */}
        <div className="desktop-windows">
          {openPaths.length > 0
            ? openPaths.map((path, index) => {
                // A minimised project is still open — it just draws as an icon
                // below instead of a window.
                if (minimized.includes(path)) return null
                if (path !== project?.path) {
                  const slice = parked[path]
                  // One sheet of paper at a time in Vertical Mode: the other
                  // novels are icons on the deck.
                  return slice == null || vertical ? null : (
                    <InactiveProjectWindow
                      key={path}
                      path={path}
                      slice={slice}
                      // Stacking follows openPaths order, and focusing moves a
                      // path to the end — so raising a window never moves it.
                      zIndex={1 + index}
                      onFocus={() => void useWyrm.getState().focusProject(path)}
                      onClose={() => void useWyrm.getState().closeProject(path)}
                    />
                  )
                }
                return (
                  <FocusedProjectWindow
                    key={path}
                    path={path}
                    title={project.data.title}
                    alone={vertical || openPaths.length === 1}
                    vertical={vertical}
                    focusMode={focusMode}
                    onToggleFocusMode={() => setFocusMode((v) => !v)}
                  >
                    <div className="window-body">
                      {/* F-51: the merge screen covers the whole window, as
                      the board does — it needs the width for two stacks and
                      a page — until it is finished or set aside. What it
                      covers stays mounted, inert: unmounted, the page's
                      editor was gone when a merge landed (and came back with
                      the text from before it, to be saved over the merge),
                      and an entry's unsaved draft was thrown away. */}
                      <div
                        className={`window-panes${syncConflicts != null ? ' covered' : ''}`}
                        inert={syncConflicts != null}
                      >
                        {/* The corkboard replaces the manuscript view rather than
                        sitting beside it: the binder is the manuscript as a
                        list and the board is the same scenes as cards, so
                        showing both at once is the same information twice.
                        The tools pinned to the board take its place. */}
                        {!focusMode && boardOpen === false && <Binder />}
                        <ErrorBoundary
                          label="Story bible"
                          onDismiss={() => useWyrm.getState().showDoc()}
                        >
                          <MainPane
                            onTimeline={() => setTimelineOpen(true)}
                            onPlotGraph={() => setPlotGraphOpen(true)}
                            onPlotlines={() => setPlotlinesOpen(true)}
                            onCharacterGraph={() => setCharacterGraphOpen(true)}
                            onWorldMap={() => useWyrm.getState().showMap()}
                          />
                        </ErrorBoundary>
                        {!focusMode && <EntityPanel />}
                        {vertical && (
                          <>
                            {onPage && <Carriage />}
                            <ProjectTitleBar
                              path={path}
                              title={project.data.title}
                              focusMode={focusMode}
                              onToggleFocusMode={() => setFocusMode((v) => !v)}
                            />
                            {!focusMode && (
                              <DeckKeys
                                onTimeline={() => setTimelineOpen(true)}
                                onPlotGraph={() => setPlotGraphOpen(true)}
                                onPlotlines={() => setPlotlinesOpen(true)}
                                onCharacterGraph={() => setCharacterGraphOpen(true)}
                                onSearch={() => setSearchOpen(true)}
                                onPalette={() => setPaletteOpen(true)}
                                onPrint={runPrint}
                                onSavePoint={() =>
                                  void useWyrm
                                    .getState()
                                    .flushSave()
                                    .then(() => setVersionDialog('commit'))
                                }
                                onExit={toggleVertical}
                              />
                            )}
                          </>
                        )}
                      </div>
                      {syncConflicts != null && (
                        <ErrorBoundary
                          label="Combine changes"
                          onDismiss={() => useWyrm.getState().dismissConflicts()}
                        >
                          <MergeScreen />
                        </ErrorBoundary>
                      )}
                    </div>
                    {!focusMode && (
                      <StatusBar onOpenSaveTo={(focus, tab) => openSaveTo(tab ?? 'save', focus)} />
                    )}
                  </FocusedProjectWindow>
                )
              })
            : booted && <Welcome onCloneFromGithub={() => setCloneOpen(true)} />}
        </div>
        <MinimizedIcons
          paths={vertical ? openPaths.filter((p) => p !== project.path) : minimized}
          parked={parked}
        />
        {prefsOpen && statsSettings && (
          <PrefsDialog
            appearance={appearance}
            stats={statsSettings}
            typewriterMode={typewriterMode}
            print={printSettings}
            printers={printers}
            onPrintChange={(patch) => void useWyrm.getState().setPrintSettings(patch)}
            onChange={(patch) => void setAppearance(patch)}
            onStatsChange={(patch) => void setStatsSettings(patch)}
            onTypewriterModeChange={(enabled) => useWyrm.getState().setTypewriterMode(enabled)}
            onClose={() => setPrefsOpen(false)}
          />
        )}
        <HelpLayer />
        {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
        {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
        {cloneOpen && (
          <CloneDialog
            onClose={() => setCloneOpen(false)}
            onStartNew={() => {
              setCloneOpen(false)
              setNewProjectOpen('github')
            }}
          />
        )}
        {newProjectOpen && (
          <NewProjectDialog
            onClose={() => setNewProjectOpen(false)}
            startForGithub={newProjectOpen === 'github'}
            onKeepOnGithub={() => openSaveTo('github')}
          />
        )}
        {printError !== null && (
          <div className="dialog-overlay" onMouseDown={() => setPrintError(null)}>
            <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
              <div className="title-bar">
                <button
                  type="button"
                  aria-label="Close"
                  className="close-box"
                  onClick={() => setPrintError(null)}
                />
                <span className="title">Print</span>
              </div>
              <div className="dialog-body">
                <div className="error-text">{printError}</div>
              </div>
              <div className="dialog-buttons">
                <button type="button" className="btn default" onClick={() => setPrintError(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
        {timelineOpen && (
          <ErrorBoundary label="Timeline" onDismiss={() => setTimelineOpen(false)}>
            <TimelineDialog onClose={() => setTimelineOpen(false)} />
          </ErrorBoundary>
        )}
        {plotGraphOpen && (
          <ErrorBoundary label="Plot graph" onDismiss={() => setPlotGraphOpen(false)}>
            <PlotGraphDialog onClose={() => setPlotGraphOpen(false)} />
          </ErrorBoundary>
        )}
        {plotlinesOpen && (
          <ErrorBoundary label="Plotlines" onDismiss={() => setPlotlinesOpen(false)}>
            <PlotlinesDialog onClose={() => setPlotlinesOpen(false)} />
          </ErrorBoundary>
        )}
        {characterGraphOpen && (
          <ErrorBoundary label="Character graph" onDismiss={() => setCharacterGraphOpen(false)}>
            <CharacterGraphDialog onClose={() => setCharacterGraphOpen(false)} />
          </ErrorBoundary>
        )}
        {compileOpen && (
          <ErrorBoundary label="Compile" onDismiss={() => setCompileOpen(false)}>
            <CompileDialog onClose={() => setCompileOpen(false)} />
          </ErrorBoundary>
        )}
        {saveTo != null && (
          <ErrorBoundary label="Save To" onDismiss={() => setSaveTo(null)}>
            <SaveDrawer
              initialTab={saveTo.tab}
              focusId={saveTo.focus}
              onClose={() => setSaveTo(null)}
            />
          </ErrorBoundary>
        )}
        {paletteOpen && (
          <ErrorBoundary label="Go To" onDismiss={() => setPaletteOpen(false)}>
            <CommandPalette
              onClose={() => setPaletteOpen(false)}
              actions={[
                {
                  id: 'compile',
                  title: 'Compile Manuscript…',
                  subtitle: 'File',
                  run: () => setCompileOpen(true)
                },
                {
                  id: 'search',
                  title: 'Find in Project…',
                  subtitle: 'Project',
                  run: () => setSearchOpen(true)
                },
                {
                  id: 'restore-from',
                  title: 'Restore From…',
                  subtitle: 'File',
                  run: () => openSaveTo('restore')
                },
                {
                  id: 'shortcuts',
                  title: 'Keyboard Shortcuts…',
                  subtitle: 'WyrmStar',
                  run: () => setShortcutsOpen(true)
                },
                {
                  id: 'scratch-pad',
                  title: 'Scratch Pad',
                  subtitle: 'Project',
                  run: () => useWyrm.getState().showScratchPad()
                },
                {
                  id: 'corkboard',
                  title: 'Corkboard',
                  subtitle: 'Corkboard',
                  run: () => useWyrm.getState().toggleCorkboard()
                },
                {
                  id: 'add-card',
                  title: 'Add Card…',
                  subtitle: 'Corkboard',
                  run: () => useWyrm.getState().openAddCard()
                },
                {
                  id: 'timeline',
                  title: 'Timeline…',
                  subtitle: 'Corkboard',
                  run: () => setTimelineOpen(true)
                },
                {
                  id: 'plot-graph',
                  title: 'Plot Graph…',
                  subtitle: 'Corkboard',
                  run: () => setPlotGraphOpen(true)
                },
                {
                  id: 'plotlines',
                  title: 'Plotlines…',
                  subtitle: 'Corkboard',
                  run: () => setPlotlinesOpen(true)
                },
                {
                  id: 'character-graph',
                  title: 'Character Graph…',
                  subtitle: 'Corkboard',
                  run: () => setCharacterGraphOpen(true)
                },
                {
                  id: 'world-map',
                  title: 'World Map',
                  subtitle: 'Corkboard',
                  run: () => useWyrm.getState().showMap()
                },
                {
                  id: 'checkpoint',
                  title: 'Create Save Point…',
                  subtitle: 'File',
                  run: () => setVersionDialog('commit')
                },
                {
                  id: 'save-to',
                  title: 'Save To…',
                  subtitle: 'File',
                  run: () => openSaveTo()
                },
                {
                  id: 'history',
                  title: 'History',
                  subtitle: 'File',
                  run: () => setVersionDialog('history')
                },
                {
                  id: 'save-settings',
                  title: 'Saving Settings (Save To)',
                  subtitle: 'File',
                  run: () => openSaveTo('settings')
                },
                {
                  id: 'github',
                  title: 'GitHub (Save To)',
                  subtitle: 'File',
                  run: () => openSaveTo('github')
                },
                {
                  id: 'conflicts',
                  title: 'Conflicts (Save To)',
                  subtitle: 'File',
                  run: () => openSaveTo('conflicts')
                },
                {
                  id: 'prefs',
                  title: 'Preferences…',
                  subtitle: 'WyrmStar',
                  run: () => setPrefsOpen(true)
                },
                {
                  id: 'vertical-mode',
                  title: vertical ? 'Exit Vertical Mode' : 'Vertical Mode',
                  subtitle: 'View',
                  run: toggleVertical
                },
                {
                  id: 'new-doc',
                  title: 'New Document',
                  subtitle: 'File',
                  run: () => void useWyrm.getState().addDoc(null)
                },
                {
                  id: 'new-folder',
                  title: 'New Folder',
                  subtitle: 'File',
                  run: () => void useWyrm.getState().addFolder(null)
                }
              ]}
            />
          </ErrorBoundary>
        )}
        {searchOpen && (
          <ErrorBoundary label="Find in Project" onDismiss={() => setSearchOpen(false)}>
            <SearchDialog onClose={() => setSearchOpen(false)} />
          </ErrorBoundary>
        )}
        {versionDialog !== null && (
          <ErrorBoundary
            label={
              versionDialog === 'commit'
                ? 'Checkpoint'
                : versionDialog === 'history'
                  ? 'History'
                  : 'Variants'
            }
            onDismiss={() => setVersionDialog(null)}
          >
            {versionDialog === 'commit' && <CommitDialog onClose={() => setVersionDialog(null)} />}
            {versionDialog === 'history' && (
              <HistoryDialog onClose={() => setVersionDialog(null)} />
            )}
            {versionDialog === 'variants' && (
              <VariantsDialog onClose={() => setVersionDialog(null)} />
            )}
          </ErrorBoundary>
        )}
      </div>
    </div>
  )
}

export default App
