import type { JSONContent } from '@tiptap/core'
import type {
  BinderNode,
  CompileBlock,
  CompileInline,
  CompileMap,
  CompileOptions,
  CompileFormat,
  CompileResult,
  CompileRun,
  DocFile,
  ProjectData
} from '../../../shared/types'
import { countWords, docToMarkdown, markdownToDoc } from './markdown'
import { docxBytes } from './docx'

/**
 * Compile: assemble binder items into a finished manuscript (brief §8).
 *
 * The pipeline is deliberately two-stage — binder + documents are flattened
 * into a format-independent block list first (`buildBlocks`), and each output
 * format is a pure function of that list. Selection, ordering and separator
 * behaviour therefore exist in exactly one place regardless of how many
 * formats are added later.
 *
 * Story-bible auto-links never appear here by construction: they are
 * ProseMirror decorations, never marks, so they are not part of the stored
 * Markdown at all (house rules). `tests/compile.test.ts` pins that down.
 */

export const SEPARATOR_PRESETS = ['#', '* * *', '~', ''] as const

/** Formats with real pages: where a page break between folders, or a map
 *  on a page of its own, means something. */
export const PAGED_FORMATS: CompileFormat[] = ['docx', 'pdf']

export const DEFAULT_COMPILE_OPTIONS: CompileOptions = {
  format: 'txt',
  includeIds: null,
  separator: '#',
  titlePage: false,
  docTitles: false,
  folderTitles: false,
  pageBreakBetweenFolders: false
}

/** One binder document, in binder order, with the folder path above it. */
interface FlatItem {
  node: BinderNode
  /** Folder titles from the root down to this document's parent. */
  folders: string[]
}

/**
 * Flatten the binder in reading order, keeping only documents whose id is
 * selected. Trash is skipped by construction: `ProjectData.trash` is a
 * separate tree and is never walked here.
 */
export function flattenBinder(binder: BinderNode[], includeIds: string[] | null): FlatItem[] {
  const wanted = includeIds === null ? null : new Set(includeIds)
  const items: FlatItem[] = []
  const walk = (nodes: BinderNode[], folders: string[]): void => {
    for (const node of nodes) {
      if (node.type === 'folder') {
        walk(node.children ?? [], [...folders, node.title])
      } else if (wanted === null || wanted.has(node.id)) {
        items.push({ node, folders })
      }
    }
  }
  walk(binder, [])
  return items
}

/** Every document id in the binder, in order — the "whole project" selection. */
export function allDocIds(binder: BinderNode[]): string[] {
  return flattenBinder(binder, null).map((item) => item.node.id)
}

function runsFromParagraph(paragraph: JSONContent): CompileInline[] {
  const runs: CompileInline[] = []
  for (const node of paragraph.content ?? []) {
    if (node.type === 'hardBreak') {
      runs.push({ break: true })
      continue
    }
    if (node.type !== 'text' || !node.text) continue
    const marks = (node.marks ?? []).map((m) => m.type)
    const run: CompileRun = { text: node.text }
    if (marks.includes('bold')) run.bold = true
    if (marks.includes('italic')) run.italic = true
    if (marks.includes('highlight')) run.highlight = true
    runs.push(run)
  }
  return runs
}

function isBlank(body: string): boolean {
  return body.trim().length === 0
}

/**
 * The selected documents that will actually contribute output. A missing
 * document is skipped rather than throwing — a compile must never fail
 * because one file went missing.
 */
function compiledItems(
  project: ProjectData,
  docs: Map<string, DocFile>,
  options: CompileOptions
): FlatItem[] {
  return flattenBinder(project.binder, options.includeIds).filter((item) => {
    const doc = docs.get(item.node.id)
    // An empty document contributes nothing unless its title is being printed,
    // so an unwritten scene never shows up as a stray separator.
    return doc != null && (options.docTitles || !isBlank(doc.body))
  })
}

/**
 * Turn a project's binder plus its documents into the block list.
 * `docs` is keyed by document id.
 */
export function buildBlocks(
  project: ProjectData,
  docs: Map<string, DocFile>,
  options: CompileOptions
): CompileBlock[] {
  const items = compiledItems(project, docs, options)
  const blocks: CompileBlock[] = []
  let previousFolders: string[] | null = null

  items.forEach((item, index) => {
    const doc = docs.get(item.node.id)
    if (!doc) return
    const folderPath = item.folders.join(' / ')
    const newFolder = previousFolders === null || folderPath !== previousFolders.join(' / ')

    if (index > 0) {
      if (newFolder && options.pageBreakBetweenFolders) blocks.push({ kind: 'pageBreak' })
      else blocks.push({ kind: 'separator', text: options.separator })
    }
    if (newFolder && options.folderTitles && item.folders.length > 0) {
      blocks.push({ kind: 'heading', level: 1, text: item.folders[item.folders.length - 1] })
    }
    if (options.docTitles) {
      blocks.push({ kind: 'heading', level: 2, text: item.node.title })
    }
    for (const paragraph of markdownToDoc(doc.body).content ?? []) {
      if (paragraph.type !== 'paragraph') continue
      const runs = runsFromParagraph(paragraph)
      // Parsing never yields interior empty paragraphs (blank lines collapse),
      // so an empty one is noise from a blank document, not authored spacing.
      if (runs.length > 0) blocks.push({ kind: 'paragraph', runs })
    }
    previousFolders = item.folders
  })

  if (options.titlePage) {
    const words = countBlockWords(blocks)
    blocks.unshift({
      kind: 'titlePage',
      title: project.title,
      lines: [`${words.toLocaleString()} words`]
    })
  }
  // A frontispiece faces the title page, so it comes before it: first of all.
  if (options.frontispiece && PAGED_FORMATS.includes(options.format))
    blocks.unshift({ kind: 'map', alt: `Map of ${project.title}` })
  return blocks
}

/** Prose words only — headings, separators and the title page do not count. */
export function countBlockWords(blocks: CompileBlock[]): number {
  let total = 0
  for (const block of blocks) {
    if (block.kind !== 'paragraph') continue
    total += countWords(runsToPlain(block.runs, ' '))
  }
  return total
}

function runsToPlain(runs: CompileInline[], breakAs: string): string {
  return runs.map((run) => ('break' in run ? breakAs : run.text)).join('')
}

/**
 * F-38 part 2: blocks from a live ProseMirror document fragment — one
 * auto-printed page — rather than from stored Markdown.
 *
 * Deliberately routed through the same `runsFromParagraph` the compile
 * pipeline uses, so an auto-printed page and a compiled PDF render bold,
 * italic and highlight identically. Extracting plain text here instead would
 * have been simpler and silently wrong: the page coming off the printer would
 * lose every mark the PDF keeps.
 */
export function blocksFromDoc(doc: JSONContent): CompileBlock[] {
  const blocks: CompileBlock[] = []
  for (const node of doc.content ?? []) {
    if (node.type !== 'paragraph') continue
    const runs = runsFromParagraph(node)
    if (runs.length > 0) blocks.push({ kind: 'paragraph', runs })
  }
  return blocks
}

/* ---------- plain text ---------- */

/**
 * Plain text keeps the words and drops the markup — there is no honest way to
 * render bold in a .txt file, and inventing asterisks would be Markdown.
 */
export function renderText(blocks: CompileBlock[]): string {
  const chunks: string[] = []
  for (const block of blocks) {
    switch (block.kind) {
      case 'titlePage':
        chunks.push([block.title, '', ...block.lines].join('\n'))
        break
      case 'heading':
        chunks.push(block.text)
        break
      case 'separator':
        if (block.text) chunks.push(block.text)
        break
      case 'pageBreak':
        // Form feed is the plain-text page break, and has been since teletypes.
        chunks.push('\f')
        break
      case 'map':
        // Only the paged formats carry the map; this is their preview.
        chunks.push('[ The map, on a page of its own ]')
        break
      case 'paragraph':
        chunks.push(runsToPlain(block.runs, '\n'))
        break
    }
  }
  return chunks.join('\n\n') + (chunks.length > 0 ? '\n' : '')
}

/* ---------- markdown ---------- */

function runsToJson(runs: CompileInline[]): JSONContent {
  const content: JSONContent[] = runs.map((run) => {
    if ('break' in run) return { type: 'hardBreak' }
    const marks: { type: string }[] = []
    if (run.highlight) marks.push({ type: 'highlight' })
    if (run.bold) marks.push({ type: 'bold' })
    if (run.italic) marks.push({ type: 'italic' })
    const node: JSONContent = { type: 'text', text: run.text }
    if (marks.length > 0) node.marks = marks
    return node
  })
  return { type: 'doc', content: [{ type: 'paragraph', content }] }
}

/**
 * Paragraphs are serialized by the same writer the editor saves through
 * (`docToMarkdown`), so compiled Markdown is byte-identical to the stored
 * files — escaping, mark nesting and hard breaks included.
 */
export function renderMarkdown(blocks: CompileBlock[]): string {
  const chunks: string[] = []
  for (const block of blocks) {
    switch (block.kind) {
      case 'titlePage':
        chunks.push([`# ${block.title}`, '', ...block.lines].join('\n'))
        break
      case 'heading':
        chunks.push(`${'#'.repeat(block.level + 1)} ${block.text}`)
        break
      case 'separator':
        chunks.push(block.text || '')
        break
      case 'pageBreak':
        chunks.push('---')
        break
      case 'map':
        // A Markdown file carries no picture; the option is not offered.
        break
      case 'paragraph':
        chunks.push(docToMarkdown(runsToJson(block.runs)).replace(/\n$/, ''))
        break
    }
  }
  // An empty separator means "blank line between scenes", which the join
  // already provides — keeping it would double the gap.
  const kept = chunks.filter((chunk) => chunk !== '')
  return kept.join('\n\n') + (kept.length > 0 ? '\n' : '')
}

/* ---------- html (F-38, for PDF) ---------- */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Text as base64 of its UTF-8. The map goes into the print HTML this way, not
 * percent-encoded: the PDF path loads the whole page as a percent-encoded
 * data: URL, so a percent-encoded picture inside it was encoded twice over —
 * near three times its size — against Chromium's limit on a URL's length.
 */
export function base64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function runsToHtml(runs: CompileInline[]): string {
  return runs
    .map((run) => {
      if ('break' in run) return '<br>'
      let html = escapeHtml(run.text)
      // Nested innermost-out, matching how the other renderers stack marks.
      if (run.highlight) html = `<mark>${html}</mark>`
      if (run.italic) html = `<em>${html}</em>`
      if (run.bold) html = `<strong>${html}</strong>`
      return html
    })
    .join('')
}

/**
 * F-38: print-ready HTML — the input to a real PDF, produced by Electron's
 * own print engine rather than a hand-rolled PDF serializer.
 *
 * **This is the one format whose pagination is not ours.** Every other
 * renderer here decides its own layout; this one deliberately hands that job
 * to the browser's layout engine against a real paper size, because that is
 * the only definition of "page" that matches what physically comes out. The
 * `@page` rule below is the whole page model.
 *
 * Styled as standard manuscript format — 12pt monospace, double-spaced, 1in
 * margins, indented paragraphs — which is both what fiction submissions
 * expect and, conveniently, what this app already looks like.
 */
export function renderHtml(blocks: CompileBlock[], map?: CompileMap): string {
  const body: string[] = []
  for (const block of blocks) {
    switch (block.kind) {
      case 'map':
        // Drawn as SVG, so it prints as sharp as the type; without a picture
        // there is nothing to draw, and the book goes on without it.
        if (map)
          body.push(
            `<section class="map-page"><img alt="${escapeHtml(block.alt)}" src="data:image/svg+xml;base64,${base64Utf8(map.svg)}"></section>`
          )
        break
      case 'titlePage':
        body.push(
          `<section class="title-page"><h1>${escapeHtml(block.title)}</h1>` +
            block.lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('') +
            `</section>`
        )
        break
      case 'heading':
        body.push(`<h${block.level + 1}>${escapeHtml(block.text)}</h${block.level + 1}>`)
        break
      case 'separator':
        if (block.text) body.push(`<p class="sep">${escapeHtml(block.text)}</p>`)
        break
      case 'pageBreak':
        body.push('<div class="page-break"></div>')
        break
      case 'paragraph':
        body.push(`<p>${runsToHtml(block.runs)}</p>`)
        break
    }
  }

  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  @page { size: Letter; margin: 1in; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: 'Courier New', Courier, monospace;
    font-size: 12pt;
    line-height: 2;
    color: #000;
  }
  p { margin: 0; text-indent: 2em; orphans: 2; widows: 2; }
  /* The first paragraph after a break starts flush left, as in print. */
  h1 + p, h2 + p, h3 + p, .sep + p, .page-break + p { text-indent: 0; }
  .sep { text-indent: 0; text-align: center; margin: 1em 0; }
  h1, h2, h3 { font-weight: normal; text-align: center; margin: 0 0 2em; page-break-after: avoid; }
  mark { background: none; text-decoration: underline; }
  .page-break { page-break-after: always; }
  .title-page { text-align: center; page-break-after: always; }
  .title-page p { text-indent: 0; }
  .map-page { text-align: center; page-break-after: always; }
  .map-page img { max-width: 100%; max-height: 8.9in; }
</style></head><body>
${body.join('\n')}
</body></html>`
}

/* ---------- entry point ---------- */

const EXTENSIONS: Record<CompileOptions['format'], string> = {
  txt: 'txt',
  md: 'md',
  docx: 'docx',
  pdf: 'pdf'
}

/**
 * `withBytes` is off by default because the compile dialog recomputes on every
 * option change: building the .docx container for a 100,000-word manuscript on
 * each keystroke would stall the UI, and the preview only ever shows text.
 */
export function compile(
  project: ProjectData,
  docs: Map<string, DocFile>,
  options: CompileOptions,
  withBytes = false,
  map?: CompileMap
): CompileResult {
  const blocks = buildBlocks(project, docs, options)
  const result: CompileResult = {
    blocks,
    wordCount: countBlockWords(blocks),
    docCount: compiledItems(project, docs, options).length,
    text: options.format === 'md' ? renderMarkdown(blocks) : renderText(blocks),
    extension: EXTENSIONS[options.format]
  }
  // The .docx preview shows the plain-text rendering; the bytes are what gets
  // written to disk.
  if (withBytes && options.format === 'docx') result.bytes = docxBytes(blocks, map)
  return result
}

/** Filesystem-safe default filename for a compiled manuscript. */
export function compileFileName(title: string, extension: string): string {
  const base = title.replace(/[/\\:*?"<>|]/g, '').trim() || 'Manuscript'
  return `${base}.${extension}`
}
