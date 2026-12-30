import type { MapBounds, MapStampKind } from '../../../shared/types'
import { base64Utf8, escapeHtml } from './compile'
import { isStamp, MARK_NAME, STAMP_ORDER } from './mapMarks'
import { DRAW_ORDER, KIND_NAME } from './mapShapes'
import {
  legendSwatch,
  mapPictureSvg,
  pictureFrame,
  referenceGrid,
  referenceOf,
  shapeNameAt,
  wholeMap
} from './mapPicture'
import type { LegendSymbol, MapPictureInput, ReferenceGrid } from './mapPicture'

/**
 * F-52: a map printed on its own — the picture the book uses (black on
 * white, whatever the palette, none of the screen's tools), its name at the
 * top, a legend of the symbols drawn on it, and an index of every name on it
 * with the square it is in. Pure, like the picture: HTML in, and the print
 * engine does the pages.
 *
 * Page one holds the map and its legend; the index follows in columns,
 * onto the next page when it needs one. A wide map prints landscape.
 */

export interface MapPrintOptions {
  /** The symbols drawn on the map, explained under it. */
  legend: boolean
  /** Every name on the map, A to Z, with its square — and the squares
   *  lettered and numbered round the map's border for it. */
  index: boolean
  /** Only what is drawn, with a margin, rather than the whole extent. */
  trim: boolean
  /** The scale bar, when there is a scale. */
  scaleBar: boolean
}

export const DEFAULT_MAP_PRINT_OPTIONS: MapPrintOptions = {
  legend: true,
  index: true,
  trim: true,
  scaleBar: true
}

export interface LegendEntry {
  symbol: LegendSymbol
  label: string
}

/**
 * The legend: only what this map draws, never the whole palette — land and
 * the sea round it, then the other shapes in the order they are drawn,
 * places, and the stamps in the palette's order (a place drawn as a stamp
 * counts as that stamp). A label is lettering, not a symbol, so it has none.
 */
export function legendOf(input: Pick<MapPictureInput, 'shapes' | 'marks' | 'pins'>): LegendEntry[] {
  const out: LegendEntry[] = []
  const shapes = new Set(input.shapes.map((s) => s.kind))
  for (const kind of DRAW_ORDER) {
    if (!shapes.has(kind)) continue
    out.push({ symbol: { kind: 'shape', shape: kind }, label: KIND_NAME[kind] })
    // The dots are the sea only where there is land to be the sea round, and
    // there is none round land that is the whole map.
    if (kind === 'land' && !input.shapes.some((s) => s.edge?.way === 'all'))
      out.push({ symbol: { kind: 'sea' }, label: 'Sea' })
  }
  if (input.pins.some((p) => !p.stamp)) out.push({ symbol: { kind: 'place' }, label: 'Place' })
  const stamps = new Set<MapStampKind>([
    ...input.marks.flatMap((m) => (isStamp(m.kind) ? [m.kind] : [])),
    ...input.pins.flatMap((p) => (p.stamp ? [p.stamp] : []))
  ])
  for (const kind of STAMP_ORDER)
    if (stamps.has(kind))
      out.push({ symbol: { kind: 'stamp', stamp: kind }, label: MARK_NAME[kind] })
  return out
}

export interface IndexEntry {
  /** As the writer wrote it. */
  name: string
  /** What it is — a place, a river, a castle — or nothing for a free label,
   *  which names a sea or a region the writer did not draw. */
  what?: string
  /** For a place inside another, the one it is in. */
  within?: string
  /** Its square: "C4". */
  ref: string
}

/** How a name is filed: without a leading "The", so The Narrows is under N. */
export function fileUnder(name: string): string {
  return name.trim().replace(/^the\s+/i, '')
}

/**
 * Every name on the map, A to Z, each in the square where it is drawn: a
 * shape's where its name is lettered, a stamp's, a label's and a place's at
 * the point itself. Places whose entry has gone are already left out of the
 * input, as they are left off the picture.
 */
export function mapIndex(
  input: MapPictureInput,
  grid: ReferenceGrid,
  withinOf: (entityId: string) => string | undefined = () => undefined
): IndexEntry[] {
  const out: IndexEntry[] = []
  const whole = wholeMap(input)
  for (const shape of input.shapes) {
    if (!shape.name) continue
    out.push({
      name: shape.name,
      what: KIND_NAME[shape.kind].toLowerCase(),
      ref: referenceOf(grid, shapeNameAt(shape, whole))
    })
  }
  for (const mark of input.marks) {
    if (!mark.name) continue
    out.push({
      name: mark.name,
      what: isStamp(mark.kind) ? MARK_NAME[mark.kind].toLowerCase() : undefined,
      ref: referenceOf(grid, mark)
    })
  }
  for (const pin of input.pins) {
    const name = input.nameOf(pin.entityId)
    if (!name) continue
    out.push({
      name,
      what: pin.stamp ? MARK_NAME[pin.stamp].toLowerCase() : 'place',
      within: withinOf(pin.entityId),
      ref: referenceOf(grid, pin)
    })
  }
  const order = (a: string, b: string): number =>
    a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
  return out.sort(
    (a, b) =>
      order(fileUnder(a.name), fileUnder(b.name)) ||
      order(a.what ?? '', b.what ?? '') ||
      order(a.ref, b.ref)
  )
}

/** What the printed page is headed with. */
export interface MapPrintTitle {
  /** The book's title, set small above the map's name. */
  book: string
  /** The map's own name. */
  map: string
}

/** A map wider than this, against its height, is printed landscape. */
export const LANDSCAPE_FROM = 1.15

/*
 * The page, in inches, sized to fit both Letter and A4 with half-inch
 * margins — whichever the printer is set to — so page one never spills:
 * the room is the smaller of the two in each direction.
 */
const ROOM = { landscape: 7.27, portrait: 10 }
const HEADER = 0.6
const LEGEND_HEAD = 0.32
const LEGEND_ROW = 0.34
const LEGEND_PER_ROW = { landscape: 5, portrait: 4 }

/** How tall the map may be drawn on page one, in inches: the page, less
 *  the heading and the legend under it. */
export function mapHeightOnPage(landscape: boolean, legendEntries: number): number {
  const rows = Math.ceil(legendEntries / LEGEND_PER_ROW[landscape ? 'landscape' : 'portrait'])
  const legend = legendEntries > 0 ? LEGEND_HEAD + rows * LEGEND_ROW : 0
  const room = landscape ? ROOM.landscape : ROOM.portrait
  return Math.max(3, Math.round((room - HEADER - legend - 0.15) * 100) / 100)
}

/** The page's width for the map, in inches, the narrower of Letter and A4
 *  within half-inch margins. */
const WIDTH = { landscape: 10, portrait: 7.27 }

/** How tall a map's ordinary names are printed, in CSS pixels: about 7.5pt,
 *  the smallest an atlas sets a name in. */
export const NAME_PX = 10

/** The most the lettering is ever scaled up. */
const MOST = 4

/**
 * How many times larger to letter a map so its names print at `NAME_PX`
 * once it is shrunk to fit page one — never smaller than the map's own
 * lettering, and never more than `MOST` times it.
 */
export function letterScaleFor(
  frame: MapBounds,
  landscape: boolean,
  legendEntries: number
): number {
  const across = (WIDTH[landscape ? 'landscape' : 'portrait'] * 96) / frame.width
  const down = (mapHeightOnPage(landscape, legendEntries) * 96) / frame.height
  // Printed pixels to a map pixel; an ordinary name is 10 map pixels high.
  const shrink = Math.min(across, down)
  return Math.round(Math.min(MOST, Math.max(1, NAME_PX / (10 * shrink))) * 100) / 100
}

const img = (svg: string, alt: string, cls?: string): string =>
  `<img${cls ? ` class="${cls}"` : ''} alt="${escapeHtml(alt)}" src="data:image/svg+xml;base64,${base64Utf8(svg)}">`

/**
 * The page as HTML for the print engine, and which way up it goes. Squares
 * are lettered round the map only when the index has names to refer to them.
 */
export function mapPrintHtml(
  input: MapPictureInput,
  options: MapPrintOptions,
  title: MapPrintTitle,
  withinOf?: (entityId: string) => string | undefined
): { html: string; landscape: boolean } {
  const legend = options.legend ? legendOf(input) : []
  // Which way up, and how large to letter it, from the map as drawn; then
  // the frame again with names that size, which need more room.
  const drawn = pictureFrame(input, options.trim)
  const landscape = drawn.width / drawn.height > LANDSCAPE_FROM
  const letterScale = letterScaleFor(drawn, landscape, legend.length)
  const grid = referenceGrid(pictureFrame(input, options.trim, letterScale))
  const index = options.index ? mapIndex(input, grid, withinOf) : []
  const picture = mapPictureSvg(
    input,
    {
      grid: false,
      trim: options.trim,
      scaleBar: options.scaleBar,
      references: index.length > 0,
      letterScale
    },
    'print-'
  )
  const across = LEGEND_PER_ROW[landscape ? 'landscape' : 'portrait']

  const body: string[] = []
  body.push(
    `<header>` +
      (title.book ? `<div class="book">${escapeHtml(title.book)}</div>` : '') +
      `<h1>${escapeHtml(title.map)}</h1>` +
      `</header>`
  )
  body.push(`<figure class="map">${img(picture.svg, `Map: ${title.map}`)}</figure>`)
  if (legend.length > 0)
    body.push(
      `<section class="legend"><h2>Legend</h2><ul>` +
        legend
          .map(
            (e, i) =>
              `<li>${img(legendSwatch(e.symbol, `k${i}-`), '', 'swatch')}<span>${escapeHtml(e.label)}</span></li>`
          )
          .join('') +
        `</ul></section>`
    )
  if (index.length > 0)
    body.push(
      `<section class="index"><h2>Index</h2>` +
        `<p class="how">Each name is followed by its square: the letters run across the top and bottom of the map, the numbers down its sides.</p>` +
        `<ol>` +
        index
          .map(
            (e) =>
              `<li><span class="name">${escapeHtml(e.name)}` +
              (e.within ? `<span class="within">, in ${escapeHtml(e.within)}</span>` : '') +
              `</span>` +
              (e.what ? `<span class="what">${escapeHtml(e.what)}</span>` : '') +
              `<span class="lead"></span><span class="ref">${e.ref}</span></li>`
          )
          .join('') +
        `</ol></section>`
    )

  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(title.map)}</title><style>
  @page { size: ${landscape ? 'landscape' : 'portrait'}; margin: 0.5in; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #000; font-size: 9.5pt; }
  header { text-align: center; height: ${HEADER - 0.1}in; }
  .book { font-size: 8pt; letter-spacing: 0.22em; text-transform: uppercase; }
  h1 { font-size: 18pt; font-weight: normal; letter-spacing: 0.06em; margin: 0.02in 0 0; }
  .map { margin: 0; }
  .map img { display: block; margin: 0 auto; max-width: 100%; max-height: ${mapHeightOnPage(landscape, legend.length)}in; }
  h2 { font-size: 9pt; font-weight: normal; letter-spacing: 0.22em; text-transform: uppercase; margin: 0 0 0.06in; }
  .legend { margin-top: 0.12in; break-inside: avoid; }
  .legend ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(${across}, 1fr); row-gap: 0.04in; column-gap: 0.15in; }
  .legend li { display: flex; align-items: center; gap: 0.08in; height: 0.3in; }
  .legend .swatch { width: 0.46in; height: auto; flex: none; }
  .index { margin-top: 0.2in; }
  .index h2, .index .how { break-after: avoid; }
  .index .how { font-style: italic; margin: 0 0 0.08in; }
  .index ol { list-style: none; margin: 0; padding: 0; columns: ${landscape ? 3 : 2}; column-gap: 0.3in; }
  .index li { display: flex; align-items: baseline; gap: 0.05in; break-inside: avoid; line-height: 1.45; }
  .index .within, .index .what { font-style: italic; }
  .index .what { font-size: 8.5pt; }
  .index .lead { flex: 1; border-bottom: 1px dotted #000; min-width: 0.15in; }
  .index .ref { font-variant-numeric: tabular-nums; }
</style></head><body>
${body.join('\n')}
</body></html>`
  return { html, landscape }
}
