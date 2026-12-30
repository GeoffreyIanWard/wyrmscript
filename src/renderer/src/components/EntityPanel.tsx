import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import type { Entity } from '../../../shared/types'
import { api } from '../lib/api'
import { ENTITY_LABELS, findBacklinks, type Backlink } from '../lib/entities'
import { locationChain } from '../lib/locations'
import { useInCompanion, useOpenDoc } from '../lib/ownWindow'
import { useWyrm } from '../store'

/**
 * Reference panel beside the writing terminal. Opened by clicking a linked name
 * in the prose; deliberately does not take focus, so the writer keeps their place
 * (brief §12 — a side panel rather than navigating away).
 */
export function EntityPanel(): JSX.Element | null {
  const panelEntityId = useWyrm((s) => s.panelEntityId)
  const openEntityPanel = useWyrm((s) => s.openEntityPanel)
  return <EntityNotes entityId={panelEntityId} onClose={() => openEntityPanel(null)} />
}

/**
 * One entry's notes, to read beside something else: the page, or a view in
 * the second window (F-54). Open Entry always opens the editor in the main
 * window, so there is only ever one draft of an entry.
 */
export function EntityNotes({
  entityId,
  onClose
}: {
  entityId: string | null
  onClose: () => void
}): JSX.Element | null {
  const project = useWyrm((s) => s.project)
  const entities = useWyrm((s) => s.entities)
  const showEntity = useWyrm((s) => s.showEntity)
  const selectDoc = useOpenDoc()
  const inCompanion = useInCompanion()

  const entity = entities.find((e) => e.id === entityId) ?? null
  const [backlinks, setBacklinks] = useState<Backlink[] | null>(null)

  useEffect(() => {
    if (!project || !entity) return
    let live = true
    void api
      .readAllDocs(project.path)
      .then((docs) => {
        if (live) setBacklinks(findBacklinks(docs, entity))
      })
      .catch(() => live && setBacklinks([]))
    return () => {
      live = false
    }
  }, [project, entity])

  if (!entity) return null

  const locatedIn = entity.type === 'world' ? locationChain(entities, entity.id).slice(0, -1) : []

  return (
    <div className="entity-panel" data-help="entity-panel">
      <div className="panel-title">
        <button type="button" aria-label="Close" className="close-box" onClick={onClose} />
        <span className="title-text">{ENTITY_LABELS[entity.type].toUpperCase()}</span>
      </div>
      <div className="panel-body">
        <h3>{entity.name}</h3>
        {locatedIn.length > 0 && (
          <div className="panel-field">
            <div className="field-name">LOCATED IN</div>
            <div className="field-value">{locatedIn.map((a) => a.name).join(' → ')}</div>
          </div>
        )}
        {entity.aliases.length > 0 && (
          <div className="panel-field">
            <div className="field-name">ALIASES</div>
            <div className="field-value">{entity.aliases.join(' · ')}</div>
          </div>
        )}
        {/* F-31: the same chips the full editor shows, read-only. Rendered as
            spans rather than the editor's buttons — nothing here is editable,
            and a control that looks pressable but does nothing is worse than
            plain text. Only what is actually set is listed: an unset pin is
            not news, and greying out the other two would be noise in a panel
            whose whole job is a quick glance. */}
        {(entity.tags?.length ?? 0) > 0 && (
          <div className="panel-field">
            <div className="field-name">TAGS</div>
            <div className="entity-tags">
              {entity.tags?.map((tag) => (
                <span key={tag} className="tag-chip on-paper">
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        )}
        {(entity.pins?.length ?? 0) > 0 && (
          <div className="panel-field">
            <div className="field-name">PINS</div>
            <div className="entity-tags">
              {entity.pins?.map((pin) => (
                <span key={pin} className="pin-toggle on">
                  {pin}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="panel-field">
          <div className="field-name">
            {entity.type === 'glossary'
              ? 'DEFINITION'
              : entity.type === 'character'
                ? 'NOTES'
                : 'DESCRIPTION'}
          </div>
          <div className="field-value">
            {entity.body.trim() || <span className="dialog-hint">Nothing written yet.</span>}
          </div>
        </div>
        <div className="backlinks">
          <div className="field-name" style={{ marginBottom: 6 }}>
            MENTIONED IN
          </div>
          {backlinks == null && <div className="dialog-hint">Searching…</div>}
          {backlinks?.length === 0 && <div className="dialog-hint">No mentions found.</div>}
          {backlinks?.map((link) => (
            <button
              type="button"
              key={link.docId}
              className="backlink-row"
              onClick={() => void selectDoc(link.docId)}
            >
              <span>▸</span>
              <span className="row-title">{link.title}</span>
              {link.count > 1 && <span className="backlink-count">{link.count}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="panel-footer">
        <button
          type="button"
          className="btn small"
          onClick={() => {
            if (inCompanion) window.focus()
            showEntity(entity.id)
          }}
        >
          Open Entry
        </button>
      </div>
    </div>
  )
}

/** Quick-create form shown after "Add to…" from the writing terminal. */
export function NewEntityDialog({
  type,
  initialName,
  onClose
}: {
  type: Entity['type']
  initialName: string
  onClose: () => void
}): JSX.Element {
  const createEntity = useWyrm((s) => s.createEntity)
  const saveEntity = useWyrm((s) => s.saveEntity)
  const openEntityPanel = useWyrm((s) => s.openEntityPanel)
  const [name, setName] = useState(initialName)
  const [aliases, setAliases] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)

  const save = (): void => {
    if (!name.trim() || busy) return
    setBusy(true)
    void createEntity(type, name).then(async (created) => {
      if (created) {
        await saveEntity({
          ...created,
          aliases: aliases
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
          body
        })
        openEntityPanel(created.id)
      }
      onClose()
    })
  }

  return (
    <div className="dialog-overlay" onMouseDown={onClose}>
      <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div className="title-bar">
          <button type="button" aria-label="Close" className="close-box" onClick={onClose} />
          <span className="title">Add to {ENTITY_LABELS[type]}</span>
        </div>
        <div className="dialog-body">
          <div className="entry-field">
            <div className="field-name">NAME</div>
            <input
              className="text-field"
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') save()
                if (e.key === 'Escape') {
                  // Used, so stopped (see Binder's rename).
                  e.stopPropagation()
                  onClose()
                }
              }}
            />
          </div>
          <div className="entry-field">
            <div className="field-name">ALIASES (COMMA-SEPARATED)</div>
            <input
              className="text-field"
              value={aliases}
              placeholder="Elara, Captain Voss, the Captain"
              onChange={(e) => setAliases(e.target.value)}
            />
          </div>
          <div className="entry-field">
            <div className="field-name">
              {type === 'glossary'
                ? 'DEFINITION'
                : type === 'character'
                  ? 'BIO / NOTES'
                  : 'DESCRIPTION'}
            </div>
            <textarea
              className="text-area"
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
        </div>
        <div className="dialog-buttons">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn default" disabled={!name.trim()} onClick={save}>
            Add
          </button>
        </div>
      </div>
    </div>
  )
}
