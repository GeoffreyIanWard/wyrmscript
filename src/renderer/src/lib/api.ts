import type {
  AppearanceSettings,
  BackupRun,
  WindowGeometry,
  BackupSettings,
  SaveCheck,
  SaveSettingsPatch,
  BinderNode,
  BoardString,
  BoardSticker,
  ConflictAnswer,
  Scrap,
  CommitInfo,
  DeviceCodeInfo,
  SignInPoll,
  SyncOutcome,
  SyncStatus,
  DocFile,
  Entity,
  EntityType,
  DayStat,
  MapPin,
  MapMark,
  MapShape,
  Plotline,
  ProjectData,
  ProjectInfo,
  RecentProject,
  Relationship,
  PrinterInfo,
  PrintSettings,
  StatsSettings,
  GithubAccount,
  GithubRepo,
  VariantInfo,
  WyrmApi
} from '../../../shared/types'
import { guessRemovable } from '../../../shared/removable'
import {
  DEFAULT_APPEARANCE,
  DEFAULT_PRINT,
  DEFAULT_STATS,
  storedColour,
  storedMapId
} from '../../../shared/types'

/** A map record as the disk keeps it: its map only when it is not World. */
function withMap<T extends { map?: string }>(record: T): T {
  const out = { ...record }
  const map = storedMapId(out.map)
  if (map) out.map = map
  else delete out.map
  return out
}

/**
 * In Electron the preload script exposes the real filesystem/git API on
 * window.wyrm. In a plain browser (the dev preview pane) we substitute an
 * in-memory mock seeded with a demo project — including fake history and
 * variants — so the full UI stays exercisable. Nothing here touches disk.
 */

function id(): string {
  return Math.random().toString(36).slice(2, 10)
}

const cloneDoc = (doc: DocFile): DocFile => ({ meta: { ...doc.meta }, body: doc.body })
const cloneEntity = (entity: Entity): Entity => ({ ...entity, aliases: [...entity.aliases] })

/**
 * F-47: what every "chosen" portrait is in the browser preview. It stands in
 * for the native picker, which does not exist in a browser tab. A colour
 * head-and-shoulders silhouette over a gradient rather than a single pixel:
 * the palettes print portraits in their own two inks, and judging that needs
 * an image with colour, shadows and highlights in it. Base64, the shape main
 * hands back for a real file.
 */
const DEMO_PORTRAIT =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPSc5NicgaGVpZ2h0PSc5Nic+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSdnJyB4Mj0nMScgeTI9JzEnPjxzdG9wIG9mZnNldD0nMCcgc3RvcC1jb2xvcj0nI2Y2ZDM2NScvPjxzdG9wIG9mZnNldD0nMScgc3RvcC1jb2xvcj0nIzJiNTg3NicvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSc5NicgaGVpZ2h0PSc5NicgZmlsbD0ndXJsKCNnKScvPjxjaXJjbGUgY3g9JzQ4JyBjeT0nMzgnIHI9JzE4JyBmaWxsPScjYzAzOTJiJy8+PHBhdGggZD0nTTE0IDk2YzQtMjQgMTgtMzQgMzQtMzRzMzAgMTAgMzQgMzR6JyBmaWxsPScjNDAyMDIwJy8+PC9zdmc+'

/** Mirrors main's `ENTITY_DIRS`, which the renderer cannot import: the name
 *  handed back has to be the one the real import would write on the entry. */
const PORTRAIT_DIRS: Record<EntityType, string> = {
  glossary: 'glossary',
  character: 'characters',
  world: 'world'
}

interface MockCommit extends CommitInfo {
  snapshot: Map<string, DocFile>
}

interface MockProject {
  info: ProjectInfo
  docs: Map<string, DocFile>
  commits: MockCommit[] // newest last
  variants: Map<string, (VariantInfo & { doc: DocFile })[]>
  entities: Map<string, Entity>
  plotlines: Map<string, Plotline>
  relationships: Map<string, Relationship>
  mapPins: Map<string, MapPin>
  mapShapes: Map<string, MapShape>
  mapMarks: Map<string, MapMark>
  boardStrings: Map<string, BoardString>
  boardStickers: Map<string, BoardSticker>
  /** F-51: the scratch pad, by scrap id. */
  scraps: Map<string, Scrap>
  /** F-47: portrait data URLs by entry id — the image files of a project with no disk. */
  portraits: Map<string, string>
}

function snapshotOf(docs: Map<string, DocFile>): Map<string, DocFile> {
  return new Map([...docs].map(([k, v]) => [k, cloneDoc(v)]))
}

function commitInto(project: MockProject, message: string, timestamp = Date.now()): boolean {
  const last = project.commits[project.commits.length - 1]
  const same =
    last &&
    last.snapshot.size === project.docs.size &&
    [...project.docs].every(([k, v]) => last.snapshot.get(k)?.body === v.body)
  if (same) return false
  project.commits.push({
    oid: id() + id(),
    message,
    timestamp,
    snapshot: snapshotOf(project.docs)
  })
  return true
}

function starterProject(title: string): MockProject {
  const now = new Date().toISOString()
  const docId = id()
  const docs = new Map<string, DocFile>([
    [
      docId,
      {
        meta: { id: docId, title: 'First Scene', status: 'draft', created: now, modified: now },
        body: ''
      }
    ]
  ])
  const info: ProjectInfo = {
    path: `/demo/${title}.wyrm`,
    data: {
      version: 1,
      title,
      binder: [
        {
          id: id(),
          type: 'folder',
          title: 'Manuscript',
          children: [{ id: docId, type: 'doc', title: 'First Scene' }]
        },
        { id: id(), type: 'folder', title: 'Notes', children: [] }
      ],
      trash: []
    }
  }
  const project: MockProject = {
    info,
    docs,
    commits: [],
    variants: new Map(),
    entities: new Map(),
    plotlines: new Map(),
    relationships: new Map(),
    mapPins: new Map(),
    mapShapes: new Map(),
    mapMarks: new Map(),
    boardStrings: new Map(),
    boardStickers: new Map(),
    scraps: new Map(),
    portraits: new Map()
  }
  commitInto(project, `Create project “${title}”`)
  return project
}

function demoProject(): MockProject {
  const now = new Date().toISOString()
  const docs = new Map<string, DocFile>()
  const mkDoc = (title: string, body: string): BinderNode => {
    const docId = id()
    docs.set(docId, {
      meta: { id: docId, title, status: 'draft', created: now, modified: now },
      body
    })
    return { id: docId, type: 'doc', title }
  }

  const scene1 = mkDoc(
    'The Wyrmlight Fades',
    'The last of the wyrmlight was going out of the harbor glass, pane by pane, the way the tide leaves a flat.\n'
  )
  const scene2 = mkDoc(
    'A Knock at Night',
    'The knock came an hour past midnight, three slow raps that carried through the shutters like stones dropped down a well. Elara Voss was awake before the third. Old habits from the war did not sleep, even when she did.\n\nShe lit no candle. The wyrmlight in the window-glass gave enough of a glow to dress by — that faint green shimmer every house in Harrowgate had learned to live with, the way one lives with tinnitus or a creaking stair. *Someone is standing very still out there,* she thought, buckling her belt.\n\nThe knock came again. Not louder. **Exactly** as loud, which was worse — a patience that had rehearsed itself.\n\nOn the landing she paused at the little shrine to the Drowned Saints and did not pray, exactly, but made the old harbor-sign with two fingers. Marten would have laughed at her for it. Marten laughed at everything, which was ==the first thing the sea took== and the last thing she intended to get back.\n'
  )
  const scene3 = mkDoc('Ashes on the Tide', '')
  const timeline = mkDoc('Timeline', 'Year 0 — the Siege of the Narrows.\n')

  const info: ProjectInfo = {
    path: '/demo/The Wyrm of Winter.wyrm',
    data: {
      version: 1,
      title: 'The Wyrm of Winter',
      binder: [
        {
          id: id(),
          type: 'folder',
          title: 'Manuscript',
          children: [
            {
              id: id(),
              type: 'folder',
              title: 'Part One — The Harbor',
              children: [scene1, scene2, scene3]
            }
          ]
        },
        { id: id(), type: 'folder', title: 'Notes', children: [timeline] }
      ],
      trash: []
    }
  }

  const entities = new Map<string, Entity>()
  const mkEntity = (type: EntityType, name: string, aliases: string[], body: string): string => {
    const entityId = id()
    entities.set(entityId, { id: entityId, type, name, aliases, body, created: now, modified: now })
    return entityId
  }
  const elaraId = mkEntity(
    'character',
    'Elara Voss',
    ['Elara', 'Captain Voss', 'the Captain'],
    'Former harbor-guard captain of Harrowgate, cashiered after the Siege of the Narrows. Keeps her old commission folded in a tobacco tin she never opens. Sister to Marten (deceased). Sleeps badly; notices everything.'
  )
  const martenId = mkEntity(
    'character',
    'Marten',
    [],
    "Elara's younger brother. Laughed at everything, which is the first thing the sea took. Drowned during the Siege; she has never said his name out loud since."
  )
  const harrowgateId = mkEntity(
    'world',
    'Harrowgate',
    ['the harbor city'],
    'Salt-eaten harbor city built on the bones of an older one. Every window pane in it carries a faint green wyrmlight shimmer the residents no longer notice.'
  )
  mkEntity(
    'world',
    'Winter Court',
    ['the Court'],
    'The inland power that sends envoys rather than armies. Its regards are never only regards.'
  )
  mkEntity(
    'glossary',
    'wyrmlight',
    ['wyrm-light'],
    'The faint green luminescence that clings to glass in Harrowgate. Harmless, constant, and impossible to scrub off.'
  )
  mkEntity(
    'glossary',
    'Drowned Saints',
    ['the Saints'],
    'Harbor deities of uncertain number. Sailors make the harbor-sign with two fingers rather than pray aloud.'
  )

  const plotlines = new Map<string, Plotline>()
  const plotlineId = id()
  plotlines.set(plotlineId, {
    id: plotlineId,
    name: 'The Siege of the Narrows',
    colour: '#8b2e2e',
    status: 'open',
    created: now,
    modified: now
  })

  const relationships = new Map<string, Relationship>()
  const relationshipId = id()
  relationships.set(relationshipId, {
    id: relationshipId,
    fromId: elaraId,
    toId: martenId,
    label: 'sister of',
    created: now,
    modified: now
  })

  const mapPins = new Map<string, MapPin>()
  const mapPinId = id()
  mapPins.set(mapPinId, {
    id: mapPinId,
    entityId: harrowgateId,
    x: 180,
    y: 120,
    created: now,
    modified: now
  })

  const project: MockProject = {
    info,
    docs,
    commits: [],
    variants: new Map(),
    entities,
    plotlines,
    relationships,
    mapPins,
    mapShapes: new Map(),
    mapMarks: new Map(),
    // F-46: no strings seeded — the preview's board starts bare, so the
    // first string a reader draws is the first one on it.
    boardStrings: new Map(),
    boardStickers: new Map(),
    scraps: new Map(),
    portraits: new Map()
  }

  // Fabricate believable history for the demo: three drafts of scene2.
  const hours = 3600_000
  const knockId = scene2.id
  const current = docs.get(knockId)!
  const draft1 =
    'The knock came after midnight. Elara Voss woke at once. Old habits from the war did not sleep.\n'
  const draft2 =
    'The knock came an hour past midnight, three slow raps. Elara Voss was awake before the third. Old habits from the war did not sleep, even when she did.\n\nShe lit no candle. The wyrmlight in the window-glass gave enough of a glow to dress by.\n'

  docs.set(knockId, { ...current, body: draft1 })
  commitInto(project, 'First pass at the opening', Date.now() - 26 * hours)
  docs.set(knockId, { ...current, body: draft2 })
  commitInto(project, 'Slower rhythm on the knocks', Date.now() - 20 * hours)
  docs.set(knockId, current)
  commitInto(project, 'Finished second draft of the confrontation scene', Date.now() - 2 * hours)

  return project
}

const demoBackup = (): BackupSettings => ({ targets: [], auto: false })

/** Monotonic, so a removed target's id is never handed out again — reusing one
 *  would collide as a React key and make Forget remove the wrong row. */
let demoTargetSeq = 0

/**
 * A fortnight of plausible writing days, ending today, for the browser
 * preview. Deliberately includes a day spent cutting (negative net, nothing
 * added) and a day off, because those are exactly the cases the counting
 * modes and the streak rule disagree about — a demo of only good days would
 * make the stats screen look correct when it wasn't.
 */
function demoDailyStats(): DayStat[] {
  // net per day, oldest first; the gap and the cut are the interesting bits.
  const pattern = [420, 610, 0, 780, 350, -540, 900, 0, 1120, 260, 480, 730, -220, 640]
  const days: DayStat[] = []
  let total = 12_000
  for (let i = pattern.length - 1; i >= 0; i--) {
    const net = pattern[pattern.length - 1 - i]
    if (net === 0) continue // a day away from the desk records no checkpoints
    const at = new Date()
    at.setDate(at.getDate() - i)
    const month = String(at.getMonth() + 1).padStart(2, '0')
    const day = String(at.getDate()).padStart(2, '0')
    total += net
    days.push({
      date: `${at.getFullYear()}-${month}-${day}`,
      total,
      net,
      // A cutting day still had words added before they were cut back out.
      added: net < 0 ? 0 : net,
      commits: net < 0 ? 3 : 2
    })
  }
  return days
}

export function createMockApi(): WyrmApi {
  const demo = demoProject()
  const projects = new Map<string, MockProject>([[demo.info.path, demo]])
  const backups = new Map<string, BackupSettings>()
  let appearance: AppearanceSettings = { ...DEFAULT_APPEARANCE }
  let statsSettings: StatsSettings = { ...DEFAULT_STATS }
  let printSettings: PrintSettings = { ...DEFAULT_PRINT }
  const sync = new Map<string, SyncStatus>()
  // The app carries its own client id now, as main does (`BUILT_IN_CLIENT_ID`).
  let mockClientIdSet = true
  let mockLogin: string | null = null
  let mockPolls = 0
  // F-24: mirrors the main process's settings.json bookkeeping in memory —
  // auto-reopen pointer plus a most-recent-first recents list, seeded with
  // the demo project so the preview's Welcome screen has something to show.
  /** F-41: window positions, remembered for as long as the preview lives. */
  const windows = new Map<string, WindowGeometry>()
  let lastProjectPath: string | null = demo.info.path
  /** See openProject: the preview needs a way to reach a second project. */
  let openedOnce = false
  let recentProjects: RecentProject[] = [
    { path: demo.info.path, title: demo.info.data.title, openedAt: new Date().toISOString() }
  ]
  const touchRecent = (path: string, title: string): void => {
    recentProjects = [
      { path, title, openedAt: new Date().toISOString() },
      ...recentProjects.filter((p) => p.path !== path)
    ]
  }
  const demoSync = (): SyncStatus => ({
    mode: 'unset',
    remoteUrl: null,
    login: mockLogin,
    clientIdSet: mockClientIdSet,
    lastSyncAt: null,
    pendingSync: false
  })

  const mustGet = (path: string): MockProject => {
    const project = projects.get(path)
    if (!project) throw new Error(`No such project: ${path}`)
    return project
  }

  const findAtRef = (project: MockProject, docId: string, ref: string): DocFile | null => {
    const commit = project.commits.find((c) => c.oid === ref)
    if (commit) return commit.snapshot.get(docId) ?? null
    for (const list of project.variants.values()) {
      const variant = list.find((v) => v.branch === ref)
      if (variant) return cloneDoc(variant.doc)
    }
    return null
  }

  return {
    async createProject(title: string): Promise<ProjectInfo> {
      const project = starterProject(title || 'Untitled Novel')
      projects.set(project.info.path, project)
      lastProjectPath = project.info.path
      touchRecent(project.info.path, project.info.data.title)
      return project.info
    },
    async openProject(): Promise<ProjectInfo> {
      // There is no native picker in the browser preview, so "which project?"
      // has to be answered for us. The demo is handed back only if it has not
      // been opened yet; since boot auto-opens it, in practice this invents a
      // new novel each time — which is what makes opening a *second* project,
      // and therefore several windows, explorable here rather than only in
      // Electron (F-41).
      if (!openedOnce) {
        openedOnce = true
        lastProjectPath = demo.info.path
        touchRecent(demo.info.path, demo.info.data.title)
        return demo.info
      }
      const invented = starterProject(`Novel ${projects.size}`)
      projects.set(invented.info.path, invented)
      lastProjectPath = invented.info.path
      touchRecent(invented.info.path, invented.info.data.title)
      return invented.info
    },
    async openProjectPath(path: string): Promise<ProjectInfo | null> {
      // Boot comes through here, so the demo counts as already handed out.
      openedOnce = true
      const info = projects.get(path)?.info ?? null
      if (info) {
        lastProjectPath = path
        touchRecent(path, info.data.title)
      } else {
        recentProjects = recentProjects.filter((p) => p.path !== path)
      }
      return info
    },
    async saveProject(path: string, data: ProjectData): Promise<void> {
      const project = projects.get(path)
      if (project) project.info = { path, data }
    },
    async readDoc(path: string, docId: string): Promise<DocFile> {
      const doc = mustGet(path).docs.get(docId)
      if (!doc) throw new Error(`No such document: ${docId}`)
      return doc
    },
    async writeDoc(path: string, doc: DocFile): Promise<void> {
      mustGet(path).docs.set(doc.meta.id, cloneDoc(doc))
    },
    async commit(path: string, message: string): Promise<boolean> {
      return commitInto(mustGet(path), message)
    },
    async getLastProjectPath(): Promise<string | null> {
      return lastProjectPath
    },
    async getRecentProjects(): Promise<RecentProject[]> {
      return recentProjects
    },
    async closeProject(): Promise<void> {
      lastProjectPath = null
    },

    async log(path: string, docId?: string): Promise<CommitInfo[]> {
      const project = mustGet(path)
      const all = [...project.commits].reverse()
      if (!docId) return all.map(({ oid, message, timestamp }) => ({ oid, message, timestamp }))
      // Keep only commits where this doc changed relative to its parent.
      const result: CommitInfo[] = []
      for (let i = 0; i < project.commits.length; i++) {
        const cur = project.commits[i].snapshot.get(docId)
        const prev = i > 0 ? project.commits[i - 1].snapshot.get(docId) : undefined
        if (cur && cur.body !== prev?.body) {
          const { oid, message, timestamp } = project.commits[i]
          result.unshift({ oid, message, timestamp })
        }
      }
      return result
    },
    async readDocAtRef(path: string, docId: string, ref: string): Promise<DocFile | null> {
      return findAtRef(mustGet(path), docId, ref)
    },
    async restoreDocToRef(
      path: string,
      docId: string,
      ref: string,
      label: string
    ): Promise<DocFile> {
      const project = mustGet(path)
      const doc = findAtRef(project, docId, ref)
      if (!doc) throw new Error(`Document ${docId} does not exist at ${ref}`)
      commitInto(project, 'Auto: before restore')
      project.docs.set(docId, cloneDoc(doc))
      commitInto(project, label)
      return doc
    },
    async createVariant(path: string, docId: string, name: string): Promise<VariantInfo> {
      const project = mustGet(path)
      commitInto(project, `Snapshot for variant “${name}”`)
      const doc = project.docs.get(docId)
      if (!doc) throw new Error(`No such document: ${docId}`)
      const slug =
        name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'variant'
      const variant = {
        branch: `variant/${docId}/${slug}-${id()}`,
        name,
        createdAt: Date.now(),
        oid: project.commits[project.commits.length - 1].oid,
        doc: cloneDoc(doc)
      }
      const list = project.variants.get(docId) ?? []
      list.push(variant)
      project.variants.set(docId, list)
      return { branch: variant.branch, name, createdAt: variant.createdAt, oid: variant.oid }
    },
    async listVariants(path: string, docId: string): Promise<VariantInfo[]> {
      const list = mustGet(path).variants.get(docId) ?? []
      return [...list]
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(({ branch, name, createdAt, oid }) => ({ branch, name, createdAt, oid }))
    },
    async deleteVariant(path: string, branch: string): Promise<void> {
      const project = mustGet(path)
      for (const [docId, list] of project.variants) {
        project.variants.set(
          docId,
          list.filter((v) => v.branch !== branch)
        )
      }
    },

    async listEntities(path: string): Promise<Entity[]> {
      return [...mustGet(path).entities.values()].map(cloneEntity)
    },
    async writeEntity(path: string, entity: Entity): Promise<void> {
      mustGet(path).entities.set(entity.id, {
        ...cloneEntity(entity),
        modified: new Date().toISOString()
      })
    },
    async deleteEntity(path: string, _type: EntityType, id: string): Promise<void> {
      const project = mustGet(path)
      project.entities.delete(id)
      // As main does: the portrait goes with the entry.
      project.portraits.delete(id)
    },
    async readAllDocs(path: string): Promise<DocFile[]> {
      return [...mustGet(path).docs.values()].map(cloneDoc)
    },

    async importPortrait(path: string, entityId: string): Promise<string | null> {
      const project = mustGet(path)
      const entity = project.entities.get(entityId)
      // Null, as main answers an unknown id: no picker, nothing recorded.
      if (!entity) return null
      project.portraits.set(entityId, DEMO_PORTRAIT)
      return `${PORTRAIT_DIRS[entity.type]}/${entityId}.png`
    },
    async readPortrait(path: string, entityId: string): Promise<string | null> {
      return mustGet(path).portraits.get(entityId) ?? null
    },
    async removePortrait(path: string, entityId: string): Promise<void> {
      mustGet(path).portraits.delete(entityId)
    },

    async listPlotlines(path: string): Promise<Plotline[]> {
      return [...mustGet(path).plotlines.values()].map((p) => ({ ...p }))
    },
    async writePlotline(path: string, plotline: Plotline): Promise<void> {
      mustGet(path).plotlines.set(plotline.id, { ...plotline, modified: new Date().toISOString() })
    },
    async deletePlotline(path: string, id: string): Promise<void> {
      mustGet(path).plotlines.delete(id)
    },

    async listRelationships(path: string): Promise<Relationship[]> {
      return [...mustGet(path).relationships.values()].map((r) => ({ ...r }))
    },
    async writeRelationship(path: string, relationship: Relationship): Promise<void> {
      mustGet(path).relationships.set(relationship.id, {
        ...relationship,
        modified: new Date().toISOString()
      })
    },
    async deleteRelationship(path: string, id: string): Promise<void> {
      mustGet(path).relationships.delete(id)
    },

    async listMapPins(path: string): Promise<MapPin[]> {
      return [...mustGet(path).mapPins.values()].map((p) => ({ ...p }))
    },
    async writeMapPin(path: string, pin: MapPin): Promise<void> {
      // As on disk: World is never written as a record's map.
      mustGet(path).mapPins.set(pin.id, withMap({ ...pin, modified: new Date().toISOString() }))
    },
    async deleteMapPin(path: string, id: string): Promise<void> {
      mustGet(path).mapPins.delete(id)
    },
    async listMapShapes(path: string): Promise<MapShape[]> {
      return [...mustGet(path).mapShapes.values()].map((s) => ({
        ...s,
        points: s.points.map((p) => ({ ...p }))
      }))
    },
    async writeMapShape(path: string, shape: MapShape): Promise<void> {
      mustGet(path).mapShapes.set(
        shape.id,
        withMap({
          ...shape,
          points: shape.points.map((p) => ({ x: p.x, y: p.y })),
          modified: new Date().toISOString()
        })
      )
    },
    async deleteMapShape(path: string, id: string): Promise<void> {
      mustGet(path).mapShapes.delete(id)
    },
    async listMapMarks(path: string): Promise<MapMark[]> {
      return [...mustGet(path).mapMarks.values()].map((m) => ({ ...m }))
    },
    async writeMapMark(path: string, mark: MapMark): Promise<void> {
      const stored: MapMark = withMap({ ...mark, modified: new Date().toISOString() })
      if (!stored.name) delete stored.name
      mustGet(path).mapMarks.set(mark.id, stored)
    },
    async deleteMapMark(path: string, id: string): Promise<void> {
      mustGet(path).mapMarks.delete(id)
    },

    async listBoardStrings(path: string): Promise<BoardString[]> {
      // The ends are copied too: a caller mutating `from` on a listed string
      // would otherwise edit the mock's stored record in place.
      return [...mustGet(path).boardStrings.values()].map((s) => ({
        ...s,
        from: { ...s.from },
        to: { ...s.to }
      }))
    },
    async writeBoardString(path: string, s: BoardString): Promise<void> {
      mustGet(path).boardStrings.set(s.id, { ...s, modified: new Date().toISOString() })
    },
    async deleteBoardString(path: string, id: string): Promise<void> {
      mustGet(path).boardStrings.delete(id)
    },
    async listBoardStickers(path: string): Promise<BoardSticker[]> {
      return [...mustGet(path).boardStickers.values()].map((s) => ({ ...s }))
    },
    async writeBoardSticker(path: string, s: BoardSticker): Promise<void> {
      // As on disk: red is never written.
      const stored: BoardSticker = { ...s, modified: new Date().toISOString() }
      if (!storedColour(stored.colour)) delete stored.colour
      if (!stored.cardId) delete stored.cardId
      mustGet(path).boardStickers.set(s.id, stored)
    },
    async deleteBoardSticker(path: string, id: string): Promise<void> {
      mustGet(path).boardStickers.delete(id)
    },
    async listScraps(path: string): Promise<Scrap[]> {
      return [...mustGet(path).scraps.values()].map((s) => ({ ...s }))
    },
    async writeScrap(path: string, scrap: Scrap): Promise<void> {
      // As on disk: the body ends in a newline, and modified is the write's.
      const body = scrap.body.endsWith('\n') ? scrap.body : scrap.body + '\n'
      mustGet(path).scraps.set(scrap.id, { ...scrap, body, modified: new Date().toISOString() })
    },
    async deleteScrap(path: string, id: string): Promise<void> {
      mustGet(path).scraps.delete(id)
    },

    async getSyncStatus(path: string): Promise<SyncStatus> {
      // login/clientIdSet are app-level and change after a stored snapshot —
      // compose them fresh so the preview never shows a stale sign-in state.
      const stored = sync.get(path)
      return stored
        ? {
            ...demoSync(),
            mode: stored.mode,
            remoteUrl: stored.remoteUrl,
            lastSyncAt: stored.lastSyncAt,
            pendingSync: stored.pendingSync
          }
        : demoSync()
    },
    async setSyncClientId(): Promise<SyncStatus> {
      mockClientIdSet = true
      return { ...demoSync(), clientIdSet: true }
    },
    async signInStart(): Promise<DeviceCodeInfo> {
      mockPolls = 0
      return {
        userCode: 'WYRM-1234',
        verificationUri: 'https://github.com/login/device',
        expiresIn: 900
      }
    },
    async signInPoll(): Promise<SignInPoll> {
      // Two pending beats so the waiting state is visible in the preview.
      mockPolls += 1
      if (mockPolls < 3) return { state: 'pending' }
      mockLogin = 'demo-writer'
      return { state: 'ok', login: 'demo-writer' }
    },
    async signOut(path: string): Promise<SyncStatus> {
      mockLogin = null
      const settings = { ...(sync.get(path) ?? demoSync()), login: null }
      sync.set(path, settings)
      return { ...settings }
    },
    async connectSync(
      path: string,
      options: { create: boolean; name?: string; url?: string }
    ): Promise<SyncStatus> {
      const url = options.create
        ? `https://github.com/demo-writer/${options.name ?? 'novel'}.git`
        : (options.url ?? '')
      const settings: SyncStatus = { ...demoSync(), mode: 'github', remoteUrl: url }
      sync.set(path, settings)
      return { ...settings }
    },
    async disconnectSync(path: string): Promise<SyncStatus> {
      const settings: SyncStatus = { ...demoSync(), mode: 'unset', remoteUrl: null }
      sync.set(path, settings)
      return { ...settings }
    },
    async setLocalOnly(path: string): Promise<SyncStatus> {
      const settings: SyncStatus = { ...demoSync(), mode: 'local-only' }
      sync.set(path, settings)
      return { ...settings }
    },
    async syncNow(path: string): Promise<SyncOutcome> {
      const settings = sync.get(path)
      if (!settings || settings.mode !== 'github') {
        return { status: 'error', detail: 'This project is not connected.' }
      }
      const at = Date.now()
      const first = settings.lastSyncAt == null
      sync.set(path, { ...settings, lastSyncAt: at, pendingSync: false })
      return first ? { status: 'pushed', at } : { status: 'up-to-date', at }
    },
    async resolveSyncConflicts(path: string, answer: ConflictAnswer): Promise<SyncOutcome> {
      const settings = sync.get(path)
      const at = Date.now()
      // As the engine does: kept cards land on the pad with the merge.
      for (const scrap of answer.scraps ?? []) {
        mustGet(path).scraps.set(scrap.id, { ...scrap, modified: new Date(at).toISOString() })
      }
      if (settings) sync.set(path, { ...settings, lastSyncAt: at, pendingSync: false })
      return { status: 'merged', at, pushed: true }
    },

    async getAppearance(): Promise<AppearanceSettings> {
      return { ...appearance }
    },
    async setAppearance(patch: Partial<AppearanceSettings>): Promise<AppearanceSettings> {
      appearance = { ...appearance, ...patch }
      return { ...appearance }
    },

    async getStatsSettings(): Promise<StatsSettings> {
      return { ...statsSettings }
    },
    async setStatsSettings(patch: Partial<StatsSettings>): Promise<StatsSettings> {
      statsSettings = { ...statsSettings, ...patch }
      return { ...statsSettings }
    },
    async getDailyStats(): Promise<DayStat[]> {
      return demoDailyStats()
    },

    async getWindowGeometry(path: string): Promise<WindowGeometry | null> {
      return windows.get(path) ?? null
    },
    async setWindowGeometry(path: string, geometry: WindowGeometry): Promise<void> {
      windows.set(path, geometry)
    },
    async clearWindowGeometry(path: string): Promise<void> {
      windows.delete(path)
    },

    async getBackupSettings(path: string): Promise<BackupSettings> {
      return { ...(backups.get(path) ?? demoBackup()) }
    },
    async chooseBackupLocation(path: string): Promise<BackupSettings> {
      // No native dialog in the browser preview — stand in plausible drives so
      // the configured state, and several targets at once, stay explorable.
      const current = backups.get(path) ?? demoBackup()
      const name = path
        .split('/')
        .pop()
        ?.replace(/\.wyrm$/, '')
      const volumes = ['/Volumes/Backup', '/Volumes/CARD', '/Volumes/Archive']
      const next = volumes[current.targets.length % volumes.length]
      const settings: BackupSettings = {
        ...current,
        targets: [
          ...current.targets,
          {
            id: `target-${++demoTargetSeq}`,
            path: `${next}/${name}.wyrm.git`,
            lastBackupAt: null,
            removable: guessRemovable(`${next}/${name}.wyrm.git`)
          }
        ]
      }
      backups.set(path, settings)
      return { ...settings }
    },
    async setBackupAuto(path: string, auto: boolean): Promise<BackupSettings> {
      const settings = { ...(backups.get(path) ?? demoBackup()), auto }
      backups.set(path, settings)
      return { ...settings }
    },
    async removeBackupTarget(path: string, targetId: string): Promise<BackupSettings> {
      const current = backups.get(path) ?? demoBackup()
      const settings = { ...current, targets: current.targets.filter((t) => t.id !== targetId) }
      backups.set(path, settings)
      return { ...settings }
    },
    async setTargetRemovable(
      path: string,
      targetId: string,
      removable: boolean
    ): Promise<BackupSettings> {
      const current = backups.get(path) ?? demoBackup()
      const settings = {
        ...current,
        targets: current.targets.map((t) => (t.id === targetId ? { ...t, removable } : t))
      }
      backups.set(path, settings)
      return { ...settings }
    },
    async setSaveSettings(path: string, patch: SaveSettingsPatch): Promise<BackupSettings> {
      const settings = { ...(backups.get(path) ?? demoBackup()), ...patch }
      backups.set(path, settings)
      return { ...settings }
    },
    async setSaveOrder(path: string, order: string[]): Promise<BackupSettings> {
      const settings = { ...(backups.get(path) ?? demoBackup()), order: [...order] }
      backups.set(path, settings)
      return { ...settings }
    },
    async checkSaveLocations(path: string): Promise<SaveCheck> {
      // The same stand-in for an unplugged card as backupNow uses below; and
      // "behind" by time, since the preview has no repositories to compare.
      const project = mustGet(path)
      const head = project.commits[project.commits.length - 1]?.timestamp ?? null
      const targets = backups.get(path)?.targets ?? []
      const unreachable = targets
        .filter((t) => t.path.startsWith('/Volumes/Archive'))
        .map((t) => t.id)
      if (head == null) return { unreachable, behind: [], diverged: [] }
      const behind = targets
        .filter((t) => !unreachable.includes(t.id))
        .filter((t) => t.lastBackupAt == null || t.lastBackupAt < head)
        .map((t) => t.id)
      const linked = sync.get(path)
      if (linked?.mode === 'github' && (linked.lastSyncAt == null || linked.lastSyncAt < head)) {
        behind.push('github')
      }
      return { unreachable, behind, diverged: [] }
    },
    async backupNow(path: string): Promise<BackupRun> {
      const settings = backups.get(path)
      if (!settings?.targets.length)
        throw new Error('No backup location has been chosen for this project.')
      const at = Date.now()
      // The third demo volume stands in for an unplugged card, so the panel's
      // stale/unreachable state is visible in the preview without disk.
      const results = settings.targets.map((t) =>
        t.path.startsWith('/Volumes/Archive')
          ? ({ targetId: t.id, status: 'unreachable' } as const)
          : ({
              targetId: t.id,
              status: 'ok',
              outcome: {
                status: 'backed-up',
                objectsCopied: 12,
                branches: 1,
                filesVerified: 5,
                at
              }
            } as const)
      )
      backups.set(path, {
        ...settings,
        targets: settings.targets.map((t) =>
          results.some((r) => r.targetId === t.id && r.status === 'ok')
            ? { ...t, lastBackupAt: at }
            : t
        )
      })
      return { at, results: [...results] }
    },
    async restoreFromBackup(): Promise<ProjectInfo | null> {
      // Restoring needs real repositories on disk; the preview has neither.
      return null
    },
    async getGithubAccount(): Promise<GithubAccount> {
      return { clientIdSet: mockClientIdSet, login: mockLogin }
    },
    async setGithubClientId(): Promise<GithubAccount> {
      mockClientIdSet = true
      return { clientIdSet: true, login: mockLogin }
    },
    async listGithubRepos(): Promise<GithubRepo[]> {
      // As main does: the list is the signed-in account's, so there is none
      // until someone signs in — which is what a new computer looks like.
      if (!mockLogin) throw new Error('Sign in with GitHub first.')
      // Enough shape for the dialog's list, sorting and empty states to be
      // walked in the preview. Cloning itself needs git and a disk.
      return [
        {
          name: 'wyrm-of-winter',
          fullName: 'demo/wyrm-of-winter',
          cloneUrl: 'https://github.com/demo/wyrm-of-winter.git',
          private: true,
          updatedAt: new Date(Date.now() - 3 * 86400000).toISOString()
        },
        {
          name: 'saltmarsh-notes',
          fullName: 'demo/saltmarsh-notes',
          cloneUrl: 'https://github.com/demo/saltmarsh-notes.git',
          private: false,
          updatedAt: new Date(Date.now() - 40 * 86400000).toISOString()
        }
      ]
    },
    async cloneProject(): Promise<ProjectInfo | null> {
      // Needs a real repository and a real disk, like restoring does.
      return null
    },
    async projectWithRemote(): Promise<{ path: string; title: string } | null> {
      // Nothing in the preview is linked to GitHub.
      return null
    },
    async exportFile(defaultName: string): Promise<string | null> {
      // No save dialog and no disk in the browser preview — the compile
      // dialog's preview pane is where the output is actually inspected.
      return `/demo/${defaultName}`
    },
    async renderPdf(): Promise<Uint8Array | null> {
      // No Chromium print engine in a browser tab — the compile dialog
      // surfaces this as "PDF export needs the desktop app" rather than
      // writing a file that isn't a PDF.
      return null
    },
    async listPrinters(): Promise<PrinterInfo[]> {
      // No print subsystem in a browser tab; Preferences shows its
      // "no printers found" state rather than an empty dropdown that looks
      // like a loading bug.
      return []
    },
    async getPrintSettings(): Promise<PrintSettings> {
      return { ...printSettings }
    },
    async setPrintSettings(patch: Partial<PrintSettings>): Promise<PrintSettings> {
      printSettings = { ...printSettings, ...patch }
      return { ...printSettings }
    },
    async printHtml(): Promise<boolean> {
      // Throws rather than returning false: false means "the writer
      // cancelled", and reporting a missing print engine as a cancellation
      // would leave ⌘P silently doing nothing in the preview.
      throw new Error('Printing needs the desktop app.')
    },
    async toggleFullScreen(): Promise<boolean> {
      // There is no OS window to take fullscreen in the browser preview, and
      // the browser's own F11 already does the equivalent — App.tsx only
      // intercepts the key under Electron, so this is never reached there.
      return false
    },
    async setTitleBarOverlay(): Promise<void> {
      // Windows-only native chrome; nothing to recolour in a browser tab.
    },
    async quitApp(): Promise<void> {
      // A tab cannot quit the browser; closing it is the nearest thing, and
      // browsers allow it only for a tab a script opened.
      window.close()
    },
    onQuitRequested(): () => void {
      // Nothing outside the tab ever asks it to quit.
      return () => {}
    },
    onFullScreenChanged(): () => void {
      // The tab has no OS window of its own to take full screen.
      return () => {}
    }
  }
}

/**
 * Every call to the bridge still in flight. Quitting closes the whole UI so
 * that each part saves the way it does when it closes — the page, a card's
 * back, a name being typed on the map, a nudge waiting to settle — and then
 * waits for those writes here, rather than every component reporting its
 * own (F-49).
 */
const inFlight = new Set<Promise<unknown>>()

/** Also for work waiting to call the bridge: a write queued behind another. */
export function trackInFlight(result: Promise<unknown>): void {
  inFlight.add(result)
  result.then(
    () => inFlight.delete(result),
    () => inFlight.delete(result)
  )
}

/** For tests: a call a spy has replaced is not tracked, so say it is. */
export const __trackInFlight = trackInFlight

function tracked(raw: WyrmApi): WyrmApi {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(raw)) {
    const fn = (raw as unknown as Record<string, unknown>)[key]
    if (typeof fn !== 'function') {
      out[key] = fn
      continue
    }
    out[key] = (...args: unknown[]) => {
      const result = fn.apply(raw, args)
      if (result instanceof Promise) trackInFlight(result)
      return result
    }
  }
  return out as unknown as WyrmApi
}

/**
 * Resolves true once nothing is in flight — including anything started
 * while it waited — or false if `ms` passes first.
 */
/** For tests: the tracking wrapper, around any object of calls. */
export const __tracked = tracked as unknown as <T extends object>(raw: T) => T

export async function apiSettled(ms: number): Promise<boolean> {
  const deadline = Date.now() + ms
  while (inFlight.size > 0) {
    const left = deadline - Date.now()
    if (left <= 0) return false
    const timedOut = await Promise.race([
      Promise.allSettled([...inFlight]).then(() => false),
      new Promise<boolean>((done) => setTimeout(() => done(true), left))
    ])
    if (timedOut) return false
  }
  return true
}

export const api: WyrmApi = tracked(window.wyrm ?? createMockApi())
export const isElectron = Boolean(window.wyrm)
