import { useEffect, useState } from 'react'
import { DEVELOPMENT_HISTORY, DEVELOPMENT_UPDATE } from '../../../constants/development.ts'
import { WORKSHOP_EDITOR, type WorkshopEditor } from '../../../constants/workshop.ts'
import { validCatalogLinks, canSaveCatalogSource, parseCatalogSource, reidentifyCatalogSource,
  type CatalogEntry, type CatalogSource, type DevelopmentCatalog as Catalog } from '../../../workshop/developmentCatalog.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardList } from '../../shared/cards/list/CardList.tsx'
import { CardWorkshop } from '../../workshop/cards/CardWorkshop.tsx'
import { CardWorkshopDialog } from '../../workshop/shared/CardWorkshopDialog.tsx'
import { HeroWorkshop } from '../../workshop/heroes/HeroWorkshop.tsx'
import { useWorkshopDraft } from '../../workshop/shared/useWorkshopDraft.ts'
import { descriptionPreview } from '../../../workshop/effects/effectCopy.ts'
import { CatalogEditor } from './CatalogEditor.tsx'
import { useWorkshopBattle } from '../../workshop/battle/useWorkshopBattle.tsx'
import { DevelopmentCardPicker } from './DevelopmentCardPicker.tsx'
import { loadCatalog, saveCatalog } from './catalogRequests.ts'
import { WorkshopLayout } from '../../workshop/shared/WorkshopLayout.tsx'
import '../development.css'

type EditorDraft = { entry: CatalogEntry; definition: string; copy: string; invalidDescription?: boolean }

function format(value: unknown) {
  return JSON.stringify(value, null, 2)
}

function createDraft(entry: CatalogEntry): EditorDraft {
  return { entry, definition: format(entry.definition), copy: format(entry.copy) }
}

function rememberEntry(id: string) {
  window.history.replaceState({ ...window.history.state, [DEVELOPMENT_HISTORY.ENTRY]: id }, '')
}

function parseDraft(draft: EditorDraft): { source?: CatalogSource; issue?: string } {
  try {
    let issue: string | undefined
    const source = parseCatalogSource(draft.entry.type, JSON.parse(draft.definition), JSON.parse(draft.copy), detail => { issue = detail })

    return { source: source?.definition.id === draft.entry.definition.id ? source : undefined, issue }
  } catch {
    return {}
  }
}

export default function DevelopmentCatalog({ text, editor, onBack, onBackToTitle }: {
  text: GameText; editor: WorkshopEditor; onBack: () => void; onBackToTitle: () => void
}) {
  const labels = text.development
  const [catalog, setCatalog] = useState<Catalog>()
  const { battle, testCard, testHero } = useWorkshopBattle(text)
  const [creating, setCreating] = useState(false)
  const [pickingCard, setPickingCard] = useState(false)
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState('')
  const { draft, open, edit, navigate, pendingNavigation, cancelNavigation, confirmNavigation } = useWorkshopDraft<EditorDraft>(() => null)
  const cardEditor = editor === WORKSHOP_EDITOR.CARD
  const heading = cardEditor ? labels.editCards : labels.editHeroes
  const { source, issue } = draft ? parseDraft(draft) : {}
  const preview = source && (source.type === DEVELOPMENT_UPDATE.CARD
    ? descriptionPreview(source.copy, source.definition, text, source.definition.id)
    : descriptionPreview(source.copy.power, source.definition.power, text, source.definition.id))
  const linksValid = source && validCatalogLinks(source, catalog?.cards ?? [])
  const canSave = source && linksValid && canSaveCatalogSource(source) && preview?.valid && !draft?.invalidDescription
  const entries: CatalogEntry[] = (cardEditor ? catalog?.cards : catalog?.heroes) ?? []
  const search = query.trim().toLocaleLowerCase()
  const rows = entries.filter(({ definition, copy }) => `${copy.name} ${definition.id}`.toLocaleLowerCase().includes(search))
    .sort((a, b) => a.copy.name.localeCompare(b.copy.name, document.documentElement.lang)).map(entry => ({
      item: entry.type === DEVELOPMENT_UPDATE.CARD ? entry.definition : {
        id: entry.definition.id, cost: entry.definition.power.effects.length ? entry.definition.power.cost : undefined,
        artUrl: entry.definition.portraitUrl, artCrop: entry.definition.portraitCrop,
      },
      name: entry.copy.name,
    }))

  useEffect(() => {
    const request = new AbortController()

    void loadCatalog(text, request.signal).then(next => {
      if (request.signal.aborted) return

      const list = cardEditor ? next.cards : next.heroes
      // Vite reloads after writing a source file, so restore the last selected entry.
      const id = window.history.state?.[DEVELOPMENT_HISTORY.ENTRY]
      const remembered = list.find(entry => entry.definition.id === id)

      setCatalog(next)
      if (remembered) open(createDraft(remembered))
    }).catch(error => {
      if (request.signal.aborted) return

      console.error('Could not load development catalog', error)
      setNotice(text.development.catalogLoadError)
    })

    return () => request.abort()
  }, [text, cardEditor, open])

  function selectEntry(id: string) {
    const entry = entries.find(item => item.definition.id === id)

    if (!entry || id === draft?.entry.definition.id) return

    navigate(() => {
      rememberEntry(id)
      open(createDraft(entry))
      setNotice('')
    })
  }

  async function store(source: CatalogSource, revision: string | null) {
    rememberEntry(source.definition.id)
    await saveCatalog(text, { ...source, revision })

    const fresh = await loadCatalog(text)
    const list = source.type === DEVELOPMENT_UPDATE.CARD ? fresh.cards : fresh.heroes
    const saved = list.find(entry => entry.definition.id === source.definition.id)

    if (!saved) throw new Error(labels.catalogLoadError)

    setCatalog(fresh)
    open(createDraft(saved))
    setNotice(labels.saved)
  }

  async function save() {
    if (!draft || !source || !canSave || saving) return false

    setSaving(true)
    setNotice('')

    try {
      await store(source, draft.entry.revision)

      return true
    } catch (error) {
      console.error('Could not save development catalog entry', error)
      setNotice(error instanceof Error ? error.message : labels.saveError)

      return false
    } finally {
      setSaving(false)
    }
  }

  async function publish(source: CatalogSource, id: string) {
    await store(reidentifyCatalogSource(source, id), null)
    setCreating(false)
  }

  function startTest() {
    if (!source || !canSave || !preview) return

    if (source.type === DEVELOPMENT_UPDATE.HERO) {
      testHero(source.definition, { ...source.copy, power: preview.copy }, source.copy.power)
      return
    }
    const test = reidentifyCatalogSource(source, crypto.randomUUID())

    if (test.type !== DEVELOPMENT_UPDATE.CARD) return

    const { definition, copy } = test
    const cardPreview = descriptionPreview(copy, definition, text, definition.id)
    const library = { ...text, cards: { ...text.cards, [definition.id]: cardPreview.copy },
      cardTemplates: { ...text.cardTemplates, [definition.id]: copy } }

    testCard(definition, { customCards: [definition], text: library })
  }

  if (battle) return battle

  if (creating) {
    const back = () => setCreating(false)

    return cardEditor
      ? <CardWorkshop text={text} onBack={back} onBackToTitle={onBackToTitle} publish={publish} />
      : <HeroWorkshop text={text} onBack={back} onBackToTitle={onBackToTitle} publish={publish} />
  }

  return <main className="card-workshop development-catalog" inert={saving}>
    <header className="card-workshop__header">
      <h1>{heading}</h1>
      <div className="card-workshop__navigation">
        <button className="menu-button" type="button" onClick={() => navigate(onBack)}>{text.title.previous}</button>
        <button className="menu-button" type="button" onClick={() => navigate(onBackToTitle)}>{text.title.back}</button>
      </div>
    </header>
    <WorkshopLayout rail={
      <>
        <div className="card-workshop__actions">
          <button className="menu-button" type="button" disabled={!catalog} onClick={() => navigate(() => setCreating(true))}>
            {cardEditor ? text.workshop.newCard : text.workshop.addHero}
          </button>
          {cardEditor && <button className="menu-button" type="button" aria-haspopup="dialog" disabled={!catalog}
            onClick={() => setPickingCard(true)}>{labels.pickCardFromCatalog}</button>}
        </div>
        <aside className="card-workshop__sidebar">
          <input type="search" aria-label={labels.searchEntry} placeholder={labels.searchEntry} value={query} onChange={event => setQuery(event.currentTarget.value)} />
          <div className="card-workshop__card-list">
            <CardList rows={rows} label={heading} text={text} selectedId={draft?.entry.definition.id} onSelect={selectEntry} />
          </div>
        </aside>
        {notice && <p role="status">{notice}</p>}
      </>
    }>
      {draft ? <section className="card-workshop__editor" key={draft.entry.definition.id}>
        <small>{labels.officialId} <code>{draft.entry.definition.id}</code></small>
        {source && preview && <CatalogEditor source={source} copy={preview.copy} text={text} onChange={(changed, valid) => edit({
          definition: format(changed.definition), copy: format(changed.copy), invalidDescription: valid === false || undefined,
        })} />}
        <details className="card-workshop__fields development-catalog__source" open={!source || undefined}>
          <summary>{labels.editSource}</summary>
          <label>{labels.definitionJson}<textarea rows={13} spellCheck={false} value={draft.definition} onChange={event => edit({ definition: event.currentTarget.value, invalidDescription: undefined })} /></label>
          <label>{labels.translationJson}<textarea rows={7} spellCheck={false} value={draft.copy} onChange={event => edit({ copy: event.currentTarget.value, invalidDescription: undefined })} /></label>
        </details>
        {preview && (!preview.valid || draft.invalidDescription) && <p role="alert">{text.workshopEffects.invalid} {preview.error}</p>}
        {source && !linksValid && <p role="alert">{labels.invalidLinks}</p>}
        {(!source || !canSaveCatalogSource(source)) && <p role="alert">{source ? labels.missingCatalogNames : labels.invalidJson} {issue}</p>}
        <div className="development-catalog__actions">
          <button type="button" className="menu-button" disabled={!canSave || saving} onClick={startTest}>{text.workshopEffects.test}</button>
          <button type="button" className="menu-button" disabled={!canSave || saving} onClick={save}>{labels.save}</button>
        </div>
      </section> : <p className="card-workshop__empty">{catalog ? labels.selectEntry : notice || labels.loading}</p>}
    </WorkshopLayout>
    {cardEditor && pickingCard && catalog && <DevelopmentCardPicker entries={catalog.cards} text={text}
      onClose={() => setPickingCard(false)} onPick={id => {
        setPickingCard(false)
        selectEntry(id)
      }} />}
    {pendingNavigation && <CardWorkshopDialog title={labels.unsaved} message={notice} onCancel={() => { if (!saving) cancelNavigation() }}>
      <button className="menu-button" type="button" disabled={saving || !canSave} onClick={() => confirmNavigation(save)}>{labels.save}</button>
      <button className="menu-button" type="button" disabled={saving} onClick={() => confirmNavigation()}>{text.workshop.discard}</button>
      <button className="menu-button" type="button" disabled={saving} onClick={cancelNavigation}>{text.title.cancel}</button>
    </CardWorkshopDialog>}
  </main>
}
