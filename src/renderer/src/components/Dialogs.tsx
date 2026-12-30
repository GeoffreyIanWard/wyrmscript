import type { JSX } from 'react'
import { useFocusTrap } from '../lib/useFocusTrap'
import { SHORTCUT_GROUPS } from '../lib/shortcuts'
import { WyrmIcon } from './icons'
import type {
  AppearanceSettings,
  AccentTheme,
  PaletteTheme,
  PrinterInfo,
  PrintSettings,
  StatsSettings
} from '../../../shared/types'

const DEFAULT_GEOMETRY = { measure: 62, fontSize: 17, lineHeight: 1.7 } as const

function Radio({
  label,
  on,
  onPick
}: {
  label: string
  on: boolean
  onPick: () => void
}): JSX.Element {
  return (
    <button type="button" role="radio" aria-checked={on} className="control-row" onClick={onPick}>
      <span className={`radio${on ? ' on' : ''}`} />
      <span>{label}</span>
    </button>
  )
}

function Check({
  label,
  on,
  onToggle
}: {
  label: string
  on?: boolean
  /** Omit for settings whose feature does not exist yet — renders inert. */
  onToggle?: (value: boolean) => void
}): JSX.Element {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={!!on}
      disabled={!onToggle}
      className="control-row"
      onClick={() => onToggle?.(!on)}
    >
      <span className={`check${on ? ' on' : ''}`} />
      <span>{label}</span>
    </button>
  )
}

/** Rounds to one decimal so repeated 0.1 steps (lineHeight) never drift off
 *  the grid from float error (0.1 + 0.1 + 0.1 !== 0.3). */
function roundToTenth(v: number): number {
  return Math.round(v * 10) / 10
}

/** A labelled +/- row for one F-06 page-geometry number. `name` feeds the
 *  button aria-labels in plain lowercase, distinct from the uppercase
 *  chrome `label` so "Increase line width" reads naturally to a screen
 *  reader without shouting. */
function Stepper({
  label,
  name,
  value,
  min,
  max,
  step,
  format,
  onChange
}: {
  label: string
  name: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  onChange: (v: number) => void
}): JSX.Element {
  const clamp = (v: number): number => Math.min(max, Math.max(min, roundToTenth(v)))
  return (
    <div className="control-row">
      <span className="field-name">{label}</span>
      <span className="spacer" />
      <button
        type="button"
        className="btn"
        aria-label={`Decrease ${name}`}
        disabled={value <= min}
        onClick={() => onChange(clamp(value - step))}
      >
        −
      </button>
      <span>{format(value)}</span>
      <button
        type="button"
        className="btn"
        aria-label={`Increase ${name}`}
        disabled={value >= max}
        onClick={() => onChange(clamp(value + step))}
      >
        +
      </button>
    </div>
  )
}

export function PrefsDialog({
  appearance,
  stats,
  typewriterMode,
  print,
  // Defaulted rather than required: a dialog that hard-crashes because a list
  // prop was absent is exactly the "one panel takes down the app" failure the
  // house rules forbid, and `print` already tolerates being null.
  printers = [],
  onPrintChange,
  onChange,
  onStatsChange,
  onTypewriterModeChange,
  onClose
}: {
  appearance: AppearanceSettings
  stats: StatsSettings
  typewriterMode: boolean
  print: PrintSettings | null
  printers?: PrinterInfo[]
  onPrintChange: (patch: Partial<PrintSettings>) => void
  onChange: (patch: Partial<AppearanceSettings>) => void
  onStatsChange: (patch: Partial<StatsSettings>) => void
  onTypewriterModeChange: (enabled: boolean) => void
  onClose: () => void
}): JSX.Element {
  const trapRef = useFocusTrap<HTMLDivElement>(onClose)
  const pickPalette = (palette: PaletteTheme): void => onChange({ palette })
  const pickAccents = (accents: AccentTheme): void => onChange({ accents })

  return (
    <div className="dialog-overlay" onMouseDown={onClose}>
      <div className="dialog" ref={trapRef} onMouseDown={(e) => e.stopPropagation()}>
        <div className="title-bar">
          <button type="button" aria-label="Close" className="close-box" onClick={onClose} />
          <span className="title">Preferences</span>
        </div>
        <div className="dialog-body">
          <fieldset className="fieldset">
            <legend>PALETTE</legend>
            <Radio
              label="Paper — 1-bit black & white"
              on={appearance.palette === 'paper'}
              onPick={() => pickPalette('paper')}
            />
            <Radio
              label="E-reader — warm grey & deep blue"
              on={appearance.palette === 'ereader'}
              onPick={() => pickPalette('ereader')}
            />
            <Radio
              label="Night — tan & brown, for after dark"
              on={appearance.palette === 'night'}
              onPick={() => pickPalette('night')}
            />
            <Radio
              label="Dark — inverse of the default"
              on={appearance.palette === 'dark'}
              onPick={() => pickPalette('dark')}
            />
            <Radio
              label="Green phosphor (CRT)"
              on={appearance.palette === 'green'}
              onPick={() => pickPalette('green')}
            />
            <Radio
              label="Amber phosphor (CRT)"
              on={appearance.palette === 'amber'}
              onPick={() => pickPalette('amber')}
            />
            <Radio
              label="Vaporwave (CRT) — magenta glow"
              on={appearance.palette === 'vaporwave'}
              onPick={() => pickPalette('vaporwave')}
            />
            <Radio
              label="Virtual Wyrm (CRT) — red glow"
              on={appearance.palette === 'virtualwyrm'}
              onPick={() => pickPalette('virtualwyrm')}
            />
            <Radio
              label="Halftone — newsprint dot screen"
              on={appearance.palette === 'halftone'}
              onPick={() => pickPalette('halftone')}
            />
            <Radio
              label="Ledger — cream stock, rust correction ink"
              on={appearance.palette === 'ledger'}
              onPick={() => pickPalette('ledger')}
            />
            <Radio
              label="Arcade — marquee stripes, hot colour"
              on={appearance.palette === 'arcade'}
              onPick={() => pickPalette('arcade')}
            />
            <Radio
              label="Blueprint — drafting navy & cyan"
              on={appearance.palette === 'blueprint'}
              onPick={() => pickPalette('blueprint')}
            />
            <Radio
              label="BIOS — classic setup-screen blue"
              on={appearance.palette === 'bios'}
              onPick={() => pickPalette('bios')}
            />
            <Radio
              label="Collegiate — hunter green & varsity gold"
              on={appearance.palette === 'collegiate'}
              onPick={() => pickPalette('collegiate')}
            />
            <Radio
              label="Famicom — full-colour NES palette"
              on={appearance.palette === 'famicom'}
              onPick={() => pickPalette('famicom')}
            />
            <Radio
              label="Windows 95 — teal desktop, silver chrome"
              on={appearance.palette === 'win95'}
              onPick={() => pickPalette('win95')}
            />
            <Radio
              label="Manuscript — vellum, iron gall ink, illuminated capitals"
              on={appearance.palette === 'manuscript'}
              onPick={() => pickPalette('manuscript')}
            />
            <div className="dialog-hint">CRT variants add scanlines and glow.</div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>ACCENTS</legend>
            <Radio
              label="None — pure two-colour"
              on={appearance.accents === '1bit'}
              onPick={() => pickAccents('1bit')}
            />
            <Radio
              label="4-bit accents (labels & entity links)"
              on={appearance.accents === '4bit'}
              onPick={() => pickAccents('4bit')}
            />
            <div className="dialog-hint">
              Accents only tint labels and story-bible links — never the manuscript.
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>THE PAGE</legend>
            <Check
              label="Vertical mode, for a tall screen"
              on={appearance.verticalMode}
              onToggle={(verticalMode) => onChange({ verticalMode })}
            />
            <Stepper
              label="LINE WIDTH"
              name="line width"
              value={appearance.measure}
              min={40}
              max={100}
              step={4}
              format={(v) => `${v} characters`}
              onChange={(measure) => onChange({ measure })}
            />
            <Stepper
              label="TEXT SIZE"
              name="text size"
              value={appearance.fontSize}
              min={12}
              max={28}
              step={1}
              format={(v) => `${v} px`}
              onChange={(fontSize) => onChange({ fontSize })}
            />
            <Stepper
              label="LINE SPACING"
              name="line spacing"
              value={appearance.lineHeight}
              min={1.2}
              max={2.4}
              step={0.1}
              format={(v) => v.toFixed(1)}
              onChange={(lineHeight) => onChange({ lineHeight })}
            />
            <div className="control-row" style={{ marginTop: 6 }}>
              <button type="button" className="btn" onClick={() => onChange(DEFAULT_GEOMETRY)}>
                Reset to defaults
              </button>
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>GUTTER</legend>
            <Check
              label="Line numbers"
              on={appearance.lineNumbers}
              onToggle={(lineNumbers) => onChange({ lineNumbers })}
            />
            <Check
              label="Page view"
              on={appearance.pageView}
              onToggle={(pageView) => onChange({ pageView })}
            />
            <Stepper
              label="LINES PER PAGE"
              name="lines per page"
              value={appearance.pageViewLines}
              min={10}
              max={60}
              step={5}
              format={(v) => `~${v} lines`}
              onChange={(pageViewLines) => onChange({ pageViewLines })}
            />
            <div className="dialog-hint">
              Line numbers count paragraphs, not wrapped lines, so they stay put across a resize.
              Page view&rsquo;s rule is an approximation, not a real page break — it won&rsquo;t
              match how the compiled manuscript actually paginates.
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>PRINTING</legend>
            <Check
              label="Print each page as it fills"
              on={print?.autoPrint ?? false}
              onToggle={(autoPrint) => onPrintChange({ autoPrint })}
            />
            <div className="control-row">
              <label className="field-name" htmlFor="printer">
                PRINTER
              </label>
              <span className="spacer" />
              <select
                id="printer"
                className="text-field"
                value={print?.printerName ?? ''}
                onChange={(e) => onPrintChange({ printerName: e.target.value })}
              >
                <option value="">Choose a printer…</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName}
                    {p.isDefault ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="dialog-hint">
              {printers.length === 0
                ? 'No printers found. Auto-printing needs one chosen here.'
                : 'A page is your Lines per page setting above, not a measured sheet — so a page may not exactly fill one. Auto-printing prints silently to the chosen printer and never interrupts you, which also means a paper jam is between you and the printer.'}
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>WRITING STATS</legend>
            <Check
              label="Show word counts while writing"
              on={stats.showCounter}
              onToggle={(showCounter) => onStatsChange({ showCounter })}
            />
            <Stepper
              label="DAILY GOAL"
              name="daily goal"
              value={stats.dailyGoal}
              min={0}
              max={5000}
              step={100}
              format={(v) => (v === 0 ? 'no goal' : `${v.toLocaleString()} words`)}
              onChange={(dailyGoal) => onStatsChange({ dailyGoal })}
            />
            <Radio
              label="Net — today's total minus yesterday's"
              on={stats.mode === 'net'}
              onPick={() => onStatsChange({ mode: 'net' })}
            />
            <Radio
              label="Added — count words written, ignore cuts"
              on={stats.mode === 'added'}
              onPick={() => onStatsChange({ mode: 'added' })}
            />
            <Radio
              label="Net, never below zero"
              on={stats.mode === 'net-positive'}
              onPick={() => onStatsChange({ mode: 'net-positive' })}
            />
            <div className="dialog-hint">
              Counts come from your checkpoint history, so they survive a reinstall and follow the
              project. A day spent cutting reads as a loss under Net — that is the honest number,
              and your streak counts it as work either way.
            </div>
          </fieldset>
          <fieldset className="fieldset">
            <legend>WRITING</legend>
            <Check
              label="Indent first line of paragraphs"
              on={appearance.firstLineIndent}
              onToggle={(firstLineIndent) => onChange({ firstLineIndent })}
            />
            <Check
              label="Typewriter scrolling"
              on={typewriterMode}
              onToggle={onTypewriterModeChange}
            />
            <Check label="WordStar key diamond (Ctrl-S/D/E/X)" />
            <Check label="UI sounds" />
          </fieldset>
        </div>
        <div className="dialog-buttons">
          <button type="button" className="btn default" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * The keyboard legend (⌘/).
 *
 * Reads `SHORTCUT_GROUPS` rather than listing keys of its own — see that
 * file for why a legend that can drift is worse than none at all.
 */
export function ShortcutsDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const trapRef = useFocusTrap<HTMLDivElement>(onClose)
  return (
    <div className="dialog-overlay" onMouseDown={onClose}>
      <div className="dialog wide" ref={trapRef} onMouseDown={(e) => e.stopPropagation()}>
        <div className="title-bar">
          <button type="button" aria-label="Close" className="close-box" onClick={onClose} />
          <span className="title">Keyboard Shortcuts</span>
        </div>
        <div className="dialog-body">
          <div className="shortcut-groups">
            {SHORTCUT_GROUPS.map((group) => (
              <div className="shortcut-group" key={group.title}>
                <div className="shortcut-group-title">{group.title}</div>
                {group.items.map((item) => (
                  <div className="shortcut-row" key={item.keys + item.what}>
                    <span className="shortcut-keys">{item.keys}</span>
                    <span className="shortcut-what">{item.what}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="dialog-buttons">
          <button className="btn default" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  )
}

export function AboutDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const trapRef = useFocusTrap<HTMLDivElement>(onClose)
  return (
    <div className="dialog-overlay" onMouseDown={onClose}>
      <div className="dialog" ref={trapRef} onMouseDown={(e) => e.stopPropagation()}>
        <div className="title-bar">
          <button type="button" aria-label="Close" className="close-box" onClick={onClose} />
          <span className="title">About WyrmStar</span>
        </div>
        <div className="dialog-body">
          <div className="about-art">
            <WyrmIcon size={48} />
          </div>
          <div className="about-small">
            <div>WYRMSTAR {__APP_VERSION__}</div>
            <div>A retro word processor for novel writing.</div>
            <div>Nothing is ever truly lost.</div>
          </div>
        </div>
        <div className="dialog-buttons">
          <button className="btn default" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  )
}
