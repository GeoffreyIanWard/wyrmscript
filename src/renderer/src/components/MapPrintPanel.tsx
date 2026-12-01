import { useEffect, useRef, useState } from 'react'
import type { JSX, KeyboardEvent } from 'react'
import { DEFAULT_MAP_PRINT_OPTIONS } from '../lib/mapPrint'
import type { MapPrintOptions } from '../lib/mapPrint'
import { errorMessage } from '../lib/errors'
import { afterKeysUp } from '../lib/keys'
import { usePanelDismiss } from '../lib/usePanelDismiss'

/**
 * F-52: printing the map — the same clean picture as Export, headed with
 * the map's name, with a legend of what is drawn on it and an index of every
 * name and its square. Hung from the toolbar beside Export…, and opened by
 * ⌘P and File → Print Map… too, so the Print button takes the keyboard:
 * ⌘P, then Return, prints.
 *
 * It closes as the Export panel does; Print is never silently dead, and
 * with nothing drawn says so instead.
 */
export function MapPrintPanel({
  hasScale,
  empty,
  toggle,
  onPrint,
  onClose
}: {
  hasScale: boolean
  /** Nothing is drawn on the map: there is nothing to print. */
  empty: boolean
  /** The button that opens it: a press there is its own, not one elsewhere. */
  toggle: string
  /** Prints; resolves true once printed, false if the writer cancelled. */
  onPrint: (options: MapPrintOptions) => Promise<boolean>
  /** `printed`, whether it went to the printer; `focus`, whether focus goes
   *  back to the button — not when the writer pressed or moved somewhere
   *  else, which has its own focus. */
  onClose: (printed: boolean, focus: boolean) => void
}): JSX.Element {
  const [options, setOptions] = useState<MapPrintOptions>(DEFAULT_MAP_PRINT_OPTIONS)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const print = useRef<HTMLButtonElement | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  // Once the key that opened it is up: opened by Return on File → Print
  // Map…, a button focused at once is handed that Return, and prints.
  useEffect(() => afterKeysUp(() => print.current?.focus()), [])

  const onBlur = usePanelDismiss(root, toggle, busy, () => onClose(false, false))

  const run = (): void => {
    if (busy) return
    if (empty) {
      setProblem('Nothing is drawn on the map yet, so there is nothing to print.')
      return
    }
    setBusy(true)
    setProblem(null)
    onPrint({ ...options, scaleBar: options.scaleBar && hasScale })
      .then((printed) => (printed ? onClose(true, true) : setBusy(false)))
      .catch((e: unknown) => {
        setProblem(errorMessage(e))
        setBusy(false)
      })
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose(false, true)
    }
  }

  const check = (key: keyof MapPrintOptions, label: string): JSX.Element => (
    <button
      type="button"
      role="checkbox"
      aria-checked={options[key]}
      className="control-row"
      onClick={() => setOptions((o) => ({ ...o, [key]: !o[key] }))}
    >
      <span className={`check${options[key] ? ' on' : ''}`} />
      <span>{label}</span>
    </button>
  )

  return (
    <div
      className="map-scale-panel map-export-panel map-print-panel"
      role="dialog"
      aria-label="Print map"
      ref={root}
      onKeyDown={onKey}
      onBlur={onBlur}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="field-name">PRINT MAP</div>
      <div className="field-name">SHOW</div>
      {check('legend', 'A legend of what each symbol means')}
      {check('index', 'An index of every name, with its square')}
      {check('trim', 'Only what is drawn, not the empty sea')}
      {hasScale && check('scaleBar', 'The scale bar')}
      <div className="dialog-hint">
        Black on white, whatever the palette, headed with the map’s name. A wide map prints
        landscape.
      </div>
      {problem && (
        <div className="map-name-problem map-scale-problem" role="alert">
          {problem}
        </div>
      )}
      <div className="dialog-buttons">
        <button type="button" className="btn" onClick={() => onClose(false, true)}>
          Cancel
        </button>
        <button type="button" className="btn default" ref={print} onClick={run} aria-busy={busy}>
          {busy ? 'Printing…' : 'Print'}
        </button>
      </div>
    </div>
  )
}
