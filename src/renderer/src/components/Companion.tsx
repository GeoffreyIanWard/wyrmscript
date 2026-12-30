import { useEffect, useMemo, useState } from 'react'
import type { JSX, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DEFAULT_APPEARANCE } from '../../../shared/types'
import { api, isElectron } from '../lib/api'
import { companionRoot, nameCompanionWindow } from '../lib/companionWindow'
import { isSecondWindowKey } from '../lib/keys'
import { OwnWindowContext } from '../lib/ownWindow'
import type { OwnWindow } from '../lib/ownWindow'
import { pageGeometry } from '../lib/pageGeometry'
import { useWyrm } from '../store'
import type { CompanionView } from '../store'
import { CharacterGraphDialog } from './CharacterGraphDialog'
import { Corkboard } from './Corkboard'
import { EntityNotes } from './EntityPanel'
import { ErrorBoundary } from './ErrorBoundary'
import { HelpLayer } from './HelpLayer'
import { PlotGraphDialog } from './PlotGraphDialog'
import { PlotlinesDialog } from './PlotlinesDialog'
import { TimelineDialog } from './TimelineDialog'
import { WorldMap } from './WorldMap'

/**
 * F-54: the second window's contents — the corkboard and the other ways of
 * seeing the story, on another monitor beside the page.
 *
 * Drawn by the same page through a portal (`lib/companionWindow.ts` says
 * why), so it shows the project in front, live, and follows when another
 * comes forward. There is no editor in it: the page is in the main window,
 * and one scene is never open to be typed in twice.
 */

const TABS: { view: CompanionView; label: string }[] = [
  { view: 'corkboard', label: 'Corkboard' },
  { view: 'map', label: 'World Map' },
  { view: 'characters', label: 'Characters' },
  { view: 'timeline', label: 'Timeline' },
  { view: 'plot-graph', label: 'Plot Graph' },
  { view: 'plotlines', label: 'Plotlines' }
]

export function CompanionWindow(): JSX.Element | null {
  const view = useWyrm((s) => s.companion)
  const root = view != null ? companionRoot() : null
  if (view == null || !root) return null
  return createPortal(<CompanionScreen view={view} document={root.ownerDocument} />, root)
}

function CompanionScreen({
  view,
  document
}: {
  view: CompanionView
  document: Document
}): JSX.Element {
  const appearance = useWyrm((s) => s.appearance) ?? DEFAULT_APPEARANCE
  const path = useWyrm((s) => s.project?.path)
  const title = useWyrm((s) => s.project?.data.title)
  const helpMode = useWyrm((s) => s.helpMode)
  // The merge screen (F-51) is up in the main window: what is on disk is
  // about to change under everything here, so it waits, as the page does.
  const combining = useWyrm((s) => s.syncConflicts != null)
  // The entry whose notes are open, and the novel they were opened in: they
  // must not outlive it being in front.
  const [notes, setNotes] = useState<{ path: string; id: string } | null>(null)
  const notesId = notes && notes.path === path ? notes.id : null

  const own = useMemo<OwnWindow>(
    () => ({
      document,
      companion: true,
      embedded: false,
      openNotes: (id) => {
        const at = useWyrm.getState().project?.path
        if (at) setNotes({ path: at, id })
      }
    }),
    [document]
  )

  useEffect(() => {
    nameCompanionWindow(title ? `${title} — WyrmStar` : 'WyrmStar')
  }, [title])

  // The app's keys that mean something here. The rest belong to the page, and
  // the main window's own listener never hears a key pressed in this one.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const state = useWyrm.getState()
      if (e.key === 'F11' && isElectron) {
        // Whichever window is in front, which is this one.
        e.preventDefault()
        void api.toggleFullScreen()
        return
      }
      if (e.key === 'Escape') {
        // Whatever used it for itself has stopped it before here.
        if (!document.querySelector('.dialog-overlay:not(.companion-view .dialog-overlay)'))
          setNotes(null)
        return
      }
      if (!(e.metaKey || e.ctrlKey) || !state.project) return
      if (e.key === 'q' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        void state.quit()
      } else if (isSecondWindowKey(e)) {
        e.preventDefault()
        if (!e.repeat) state.closeCompanion()
      } else if (state.syncConflicts != null) {
        return
      } else if (e.altKey && !e.shiftKey && e.code === 'KeyN') {
        e.preventDefault()
        if (document.querySelector('.dialog-overlay:not(.companion-view .dialog-overlay)')) return
        state.openCompanion('corkboard')
        state.openAddCard()
      } else if (e.key === 'p' && !e.shiftKey && !e.altKey) {
        // ⌘P prints what is in front (F-52). Of these, that is the map.
        e.preventDefault()
        if (state.companion === 'map') state.openMapPrint()
      }
    }
    const win = document.defaultView
    win?.addEventListener('keydown', onKey)
    return () => win?.removeEventListener('keydown', onKey)
  }, [document])

  return (
    <OwnWindowContext.Provider value={own}>
      <div
        className="screen companion"
        data-accents={appearance.accents}
        data-palette={appearance.palette}
        data-indent={appearance.firstLineIndent ? 'on' : 'off'}
        style={pageGeometry(appearance)}
      >
        <nav className="companion-bar" aria-label="Second window" data-help="second-window">
          {TABS.map((tab) => (
            <button
              key={tab.view}
              type="button"
              className={`companion-tab${tab.view === view ? ' on' : ''}`}
              aria-current={tab.view === view ? 'page' : undefined}
              onClick={() => useWyrm.getState().openCompanion(tab.view)}
            >
              {tab.label}
            </button>
          ))}
          <span className="spacer" />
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
        </nav>
        {path == null ? (
          <div className="companion-wait">Open a project in the main window to see it here.</div>
        ) : (
          <>
            {combining && (
              <div className="companion-wait" role="status">
                Changes from two computers are being combined in the main window.
              </div>
            )}
            <div
              // Another novel, or another view: everything half-done in the
              // last one ends, and is saved, as it goes.
              key={`${path}\0${view}`}
              className={`window-body${combining ? ' covered' : ''}`}
              inert={combining}
            >
              <ErrorBoundary
                label={TABS.find((t) => t.view === view)?.label ?? 'Second window'}
                onDismiss={() => useWyrm.getState().closeCompanion()}
              >
                <View view={view} own={own} />
              </ErrorBoundary>
              <EntityNotes entityId={notesId} onClose={() => setNotes(null)} />
            </div>
          </>
        )}
        <HelpLayer />
      </div>
    </OwnWindowContext.Provider>
  )
}

function View({ view, own }: { view: CompanionView; own: OwnWindow }): JSX.Element {
  if (view === 'corkboard') return <Corkboard {...NO_TOOLS} />
  if (view === 'map') return <WorldMap />
  return (
    <Embedded own={own}>
      {view === 'characters' && <CharacterGraphDialog onClose={nothing} />}
      {view === 'timeline' && <TimelineDialog onClose={nothing} />}
      {view === 'plot-graph' && <PlotGraphDialog onClose={nothing} />}
      {view === 'plotlines' && <PlotlinesDialog onClose={nothing} />}
    </Embedded>
  )
}

const nothing = (): void => {}
/** The board leaves its buttons for the other views out here: they are the
 *  tabs above it. */
const NO_TOOLS = {
  onTimeline: nothing,
  onPlotGraph: nothing,
  onPlotlines: nothing,
  onCharacterGraph: nothing,
  onWorldMap: nothing
}

/** A dialog as the whole view: it fills the window, with no title bar or Close
 *  (`.companion-view` in retro.css), and neither traps focus nor takes Esc. */
function Embedded({ own, children }: { own: OwnWindow; children: ReactNode }): JSX.Element {
  const value = useMemo(() => ({ ...own, embedded: true }), [own])
  return (
    <OwnWindowContext.Provider value={value}>
      <div className="terminal companion-view">{children}</div>
    </OwnWindowContext.Provider>
  )
}
