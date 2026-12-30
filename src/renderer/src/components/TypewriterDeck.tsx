import { useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { Editor } from '@tiptap/react'
import { afterKeysUp } from '../lib/keys'
import { carriageMarks } from '../lib/verticalMode'
import { useWyrm } from '../store'

/**
 * Vertical Mode's machine (F-55): what sits under the paper when the window
 * is on a tall screen. The carriage is the strip the paper comes out of, and
 * the keys are the app's own commands as a typewriter's keyboard.
 *
 * Nothing here is new behaviour. Every key does what a menu item already
 * does, through the same handler, so the menus and the keys cannot disagree.
 */

/** Where the text column starts on the strip, and how wide it is. */
interface Column {
  left: number
  width: number
}

/**
 * The platen, with the column scale on it and a type element that follows
 * the caret. The scale is real: a tick at 10 is under the tenth character of
 * the line, measured from where the page's text actually starts.
 */
export function Carriage(): JSX.Element {
  const editor = useWyrm((s) => s.editor)
  const appearance = useWyrm((s) => s.appearance)
  const stripRef = useRef<HTMLDivElement>(null)
  const chRef = useRef<HTMLSpanElement>(null)
  const ballRef = useRef<HTMLDivElement>(null)
  const [column, setColumn] = useState<Column | null>(null)
  const [columns, setColumns] = useState(0)

  useEffect(() => {
    const strip = stripRef.current
    if (!strip || !editor || editor.isDestroyed) return
    const page = editor.view.dom
    let frame = 0

    // Straight to the element, not through state: this runs on every
    // keystroke, and re-rendering the scale for each one would be waste.
    const follow = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed || !ballRef.current) return
        try {
          const caret = editor.view.coordsAtPos(editor.state.selection.head)
          const x = caret.left - strip.getBoundingClientRect().left
          ballRef.current.style.transform = `translateX(${Math.round(x)}px)`
        } catch {
          // No layout to measure (the page is on its way out, or a test).
        }
      })
    }

    const measure = (): void => {
      const style = getComputedStyle(page)
      const box = page.getBoundingClientRect()
      const left = parseFloat(style.paddingLeft) || 0
      const right = parseFloat(style.paddingRight) || 0
      const width = box.width - left - right
      const ch = chRef.current?.getBoundingClientRect().width ?? 0
      setColumn({ left: box.left + left - strip.getBoundingClientRect().left, width })
      setColumns(ch > 0 ? Math.floor(width / ch) : 0)
      follow()
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(page)
    observer.observe(strip)
    // The palette's own face can arrive after the first measurement.
    let live = true
    void document.fonts?.ready.then(() => live && measure())
    editor.on('transaction', follow)
    return () => {
      live = false
      cancelAnimationFrame(frame)
      observer.disconnect()
      editor.off('transaction', follow)
    }
    // The settings that move the text column without resizing the page.
  }, [editor, appearance?.measure, appearance?.fontSize, appearance?.palette])

  return (
    <div className="carriage" data-help="carriage" ref={stripRef}>
      <span className="carriage-ch" ref={chRef} aria-hidden="true">
        0
      </span>
      <div className="carriage-scale" aria-hidden="true">
        {column && (
          <div className="carriage-track" style={{ left: column.left, width: column.width }}>
            {carriageMarks(columns).map((n) => (
              <span
                key={n}
                className={`carriage-tick${n % 10 === 0 ? ' ten' : ''}`}
                style={{ left: `${n}ch` }}
              >
                {n % 10 === 0 && <span className="carriage-number">{n}</span>}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="carriage-ball" ref={ballRef} aria-hidden="true">
        <svg width="22" height="24" viewBox="0 0 22 24" shapeRendering="crispEdges">
          <path
            d="M10 0h2v3h-2zM7 3h8v2h2v2h2v8h-2v2h-2v2H7v-2H5v-2H3V7h2V5h2z"
            fill="var(--ink)"
          />
          <path d="M7 5h8v2h2v8h-2v2H7v-2H5V7h2z" fill="var(--paper)" />
          <path
            d="M7 8h2v2H7zM11 8h2v2h-2zM9 11h2v2H9zM13 11h2v2h-2zM7 14h2v1H7zM11 14h2v1h-2z"
            fill="var(--ink)"
          />
          <path d="M1 19h20v3H1z" fill="var(--ink)" />
        </svg>
      </div>
      <div className="platen" aria-hidden="true">
        <span className="platen-knob" />
        <span className="platen-roller" />
        <span className="platen-knob" />
      </div>
    </div>
  )
}

interface Key {
  label: string
  /** The command in full, for a screen reader and the tooltip. */
  name: string
  /** Lit: this is what is on now. Absent on keys that are not a state. */
  on?: boolean
  off?: boolean
  run: () => void
}

function KeyCap({ k }: { k: Key }): JSX.Element {
  return (
    <button
      type="button"
      className={`key-cap${k.on ? ' on' : ''}`}
      aria-label={k.name}
      aria-pressed={k.on}
      title={k.name}
      disabled={k.off}
      // The page keeps the caret and the selection, so Bold has something to
      // act on and typing goes on where it was.
      onMouseDown={(e) => e.preventDefault()}
      onClick={k.run}
    >
      {k.label}
    </button>
  )
}

export function DeckKeys({
  onTimeline,
  onPlotGraph,
  onPlotlines,
  onCharacterGraph,
  onSearch,
  onPalette,
  onPrint,
  onSavePoint,
  onExit
}: {
  onTimeline: () => void
  onPlotGraph: () => void
  onPlotlines: () => void
  onCharacterGraph: () => void
  onSearch: () => void
  onPalette: () => void
  onPrint: () => void
  onSavePoint: () => void
  /** Back to the ordinary layout. */
  onExit: () => void
}): JSX.Element {
  const view = useWyrm((s) => s.mainView.kind)
  const editor = useWyrm((s) => s.editor)
  const padEditor = useWyrm((s) => s.padEditor)
  const typewriterMode = useWyrm((s) => s.typewriterMode)
  // The same answer Edit's menu gives: the page's text, the pad's sheet, or
  // nothing to act on.
  const writingIn: Editor | null = view === 'doc' ? editor : view === 'scratch' ? padEditor : null
  const store = useWyrm.getState
  const off = !writingIn

  const rows: Key[][] = [
    [
      { label: 'Undo', name: 'Undo', off, run: () => writingIn?.chain().focus().undo().run() },
      { label: 'Redo', name: 'Redo', off, run: () => writingIn?.chain().focus().redo().run() },
      {
        label: 'Bold',
        name: 'Bold',
        off,
        run: () => writingIn?.chain().focus().toggleBold().run()
      },
      {
        label: 'Italic',
        name: 'Italic',
        off,
        run: () => writingIn?.chain().focus().toggleItalic().run()
      },
      {
        label: 'Mark',
        name: 'Highlight',
        off,
        run: () => writingIn?.chain().focus().toggleHighlight().run()
      },
      {
        label: 'Center',
        name: 'Typewriter Scrolling',
        on: typewriterMode,
        run: () => store().setTypewriterMode(!typewriterMode)
      }
    ],
    [
      { label: 'Page', name: 'Manuscript', on: view === 'doc', run: () => store().showDoc() },
      {
        label: 'Board',
        name: 'Corkboard',
        on: view === 'corkboard',
        run: () => view !== 'corkboard' && store().toggleCorkboard()
      },
      { label: 'Map', name: 'World Map', on: view === 'map', run: () => store().showMap() },
      { label: 'Time', name: 'Timeline', run: onTimeline },
      { label: 'Plot', name: 'Plot Graph', run: onPlotGraph },
      { label: 'Lines', name: 'Plotlines', run: onPlotlines },
      { label: 'Cast', name: 'Character Graph', run: onCharacterGraph }
    ],
    [
      { label: 'Find', name: 'Project Search', run: onSearch },
      { label: 'Go To', name: 'Command Palette', run: onPalette },
      {
        label: 'Pad',
        name: 'Scratch Pad',
        on: view === 'scratch',
        run: () => store().showScratchPad()
      },
      { label: 'Tags', name: 'Browse by Tag', on: view === 'tags', run: () => store().showTags() },
      {
        label: 'Stats',
        name: 'Writing Stats',
        on: view === 'stats',
        run: () => store().showStats()
      },
      {
        label: 'Print',
        name: view === 'map' ? 'Print Map' : 'Print Manuscript',
        run: view === 'map' ? () => store().openMapPrint() : onPrint
      }
    ]
  ]

  return (
    <div className="deck-keys" role="group" aria-label="Keys" data-help="deck-keys">
      <div className="deck-badge">
        <span className="deck-maker" aria-hidden="true">
          WyrmStar <em>Electric 80</em>
        </span>
        <button
          type="button"
          className="deck-switch"
          role="switch"
          aria-checked="true"
          aria-label="Vertical Mode"
          title="Exit Vertical Mode"
          data-help="vertical-switch"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            // The switch goes with the deck, and focus must not go with it.
            const hadFocus = document.activeElement === e.currentTarget
            onExit()
            if (hadFocus) afterKeysUp(() => store().editor?.view.focus())
          }}
        >
          <span aria-hidden="true">Vertical</span>
          <span className="deck-rocker" aria-hidden="true" />
        </button>
      </div>
      {rows.map((row, i) => (
        <div key={i} className="key-row">
          {row.map((k) => (
            <KeyCap key={k.label} k={k} />
          ))}
        </div>
      ))}
      <div className="key-row">
        <button
          type="button"
          className="key-cap space-bar"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onSavePoint}
        >
          Create Save Point
        </button>
      </div>
    </div>
  )
}
