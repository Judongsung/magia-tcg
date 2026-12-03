import { useEffect, useMemo, useRef, useState } from 'react'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { FACTION_ORDER } from '../../constants/factions.ts'
import { ABILITY_KIND } from '../../constants/workshop.ts'
import { DEVELOPMENT_UPDATE, OFFICIAL_HERO_ID_PREFIX } from '../../constants/development.ts'
import { officialCatalogId, type HeroSource } from '../../data/developmentCatalog.ts'
import { decks } from '../../data/decks/index.ts'
import { registerTestHero } from '../../data/heroes/index.ts'
import { addHeroDraft, createHeroDraft, deleteHeroDraft, heroDefinition, heroEditorText, heroPowerPreview, loadHeroDrafts, saveHeroDraft, setWorkshopHeroIncluded, type HeroDraft } from '../../data/workshop/heroDraft.ts'
import { readWorkshopHeroImage, writeWorkshopHeroImage } from '../../data/workshop/images/heroImage.ts'
import { downloadPreviewPng } from '../../images/downloadImage.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { createBattleSample, SAMPLE_DECKS } from '../../samples/battle.ts'
import { BattleScreen } from '../battle/BattleScreen.tsx'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { PowerDescription } from '../decks/HeroPowerDetails.tsx'
import { CardList } from '../shared/cards/CardList.tsx'
import { CardArtworkField } from './CardArtworkField.tsx'
import { ImageImportButton } from './ImageImportButton.tsx'
import { GameInclusionCheckbox } from './GameInclusionCheckbox.tsx'
import { HeroDialogueFields } from './HeroDialogueFields.tsx'
import { CardWorkshopDialog } from './CardWorkshopDialog.tsx'
import { OfficialIdField } from './OfficialIdField.tsx'
import { useWorkshopDraft } from './useWorkshopDraft.ts'
import { useWorkshopSave, workshopSaveError, type WorkshopPublisher } from './useWorkshopSave.ts'
import { AbilityFields, ConditionFields } from './effects/EffectFields.tsx'
import './card-workshop.css'

const NAME_PLACEHOLDER = '{name}'

function hasActivePower(hero: HeroDraft) {
  return hero.abilities.some(row => row.kind === ABILITY_KIND.TRIGGERED)
}

export function HeroWorkshop({ text: baseText, onBack, onBackToTitle, publish }: {
  text: GameText; onBack: () => void; onBackToTitle: () => void
  publish?: WorkshopPublisher<HeroSource>
}) {
  const text = useMemo(() => heroEditorText(baseText), [baseText])
  const labels = text.workshop
  const [library, setLibrary] = useState(() => {
    if (publish) return { heroes: [], message: '', loadFailed: false }

    try {
      const { entries, loadFailed } = loadHeroDrafts()

      return { heroes: entries, message: '', loadFailed }
    } catch (error) {
      console.error('Could not read workshop heroes', error)

      return { heroes: [], message: '', loadFailed: true }
    }
  })
  const { draft, open, edit, navigate, pendingNavigation, cancelNavigation, confirmNavigation } = useWorkshopDraft(createHeroDraft)
  const [deleting, setDeleting] = useState(false)
  const [transferringImage, setTransferringImage] = useState(false)
  const { persist, publishing } = useWorkshopSave(publish)
  const [officialSuffix, setOfficialSuffix] = useState('')
  const [battle, setBattle] = useState<{ decks: BattleDecks; text: GameText }>()
  const unregister = useRef<() => void>(null)
  const frame = useRef<HTMLSpanElement>(null)
  const heroPreview = useRef<HTMLDivElement>(null)
  const saved = library.heroes.find(hero => hero.id === draft?.id)
  const preview = useMemo(() => draft && heroPowerPreview(draft, text), [draft, text])
  const active = draft && hasActivePower(draft)
  const complete = !!(draft?.name.trim() && draft.powerName.trim() && draft.abilities.length && preview?.valid)
  const officialId = publish && officialCatalogId(OFFICIAL_HERO_ID_PREFIX, officialSuffix)
  const canSave = complete && (!publish || Boolean(officialId))
  const heading = draft?.name.trim() || labels.newHero
  const saveLabel = publish ? text.development.save : labels.saveCard
  const busy = publishing || transferringImage

  useEffect(() => () => unregister.current?.(), [])

  function update(changes: Partial<HeroDraft>) {
    edit(changes)
    setLibrary(current => ({ ...current, message: '' }))
  }

  function openDraft(next: HeroDraft | null) {
    open(next)
    setOfficialSuffix('')
  }

  async function save() {
    if (!draft || !canSave || !preview) return false

    const hero = { ...draft, name: draft.name.trim(), powerName: draft.powerName.trim(),
      dialogues: draft.dialogues.map(line => line.trim()).filter(Boolean) }

    try {
      const heroes = await persist(() => saveHeroDraft(hero), officialId, () => ({
        type: DEVELOPMENT_UPDATE.HERO, definition: { ...heroDefinition(hero), opponentOnly: true },
        copy: { name: hero.name, dialogues: hero.dialogues, power: { ...preview.source, name: hero.powerName } },
      }))

      setLibrary(previous => ({ ...previous, heroes: heroes ?? previous.heroes, message: publish ? text.development.saved : labels.heroSaved }))
      open(hero)

      return true
    } catch (error) {
      console.error('Could not save workshop hero', error)
      setLibrary(current => ({ ...current, message: workshopSaveError(error, labels.heroSaveError, labels.artSaveQuota, Boolean(publish)) }))

      return false
    }
  }

  function remove() {
    if (!draft) return

    try {
      const heroes = saved ? deleteHeroDraft(draft.id) : library.heroes

      setLibrary({ ...library, heroes, message: labels.heroDeleted })
      setDeleting(false)
      openDraft(null)
    } catch (error) {
      console.error('Could not delete workshop hero', error)
      setLibrary(current => ({ ...current, message: workshopSaveError(error, labels.heroDeleteError, labels.artSaveQuota) }))
    }
  }

  function setIncluded(heroId: string, included: boolean) {
    try {
      setLibrary({ ...library, heroes: setWorkshopHeroIncluded(heroId, included), message: '' })
    } catch (error) {
      console.error('Could not update workshop hero availability', heroId, error)
      setLibrary(previous => ({ ...previous, message: workshopSaveError(error, labels.heroSaveError, labels.artSaveQuota) }))
    }
  }

  async function exportImage() {
    if (!draft || !complete || !heroPreview.current) return

    setTransferringImage(true)
    setLibrary(current => ({ ...current, message: '' }))

    try {
      await downloadPreviewPng(heroPreview.current, heading, image => writeWorkshopHeroImage(image, draft))
    } catch (error) {
      console.error('Could not export workshop hero image', draft.id, error)
      setLibrary(current => ({ ...current, message: labels.exportHeroImageError }))
    } finally {
      setTransferringImage(false)
    }
  }

  async function importImage(file: File) {
    setTransferringImage(true)

    try {
      const hero = await readWorkshopHeroImage(file)

      if (!heroPowerPreview(hero, text).valid) throw new Error(`Invalid imported hero description: ${hero.id}`)
      if (publish) {
        openDraft(hero)
        return
      }

      try {
        const { heroes, added } = addHeroDraft(hero)

        setLibrary(current => ({ ...current, heroes, message: added ? labels.heroImageImported : labels.heroImageDuplicate }))
        if (added) open(hero)
      } catch (error) {
        console.error('Could not store imported workshop hero', hero.id, error)
        setLibrary(current => ({ ...current, message: workshopSaveError(error, labels.heroSaveError, labels.artSaveQuota) }))
      }
    } catch (error) {
      console.error('Could not read workshop hero image', error)
      setLibrary(current => ({ ...current, message: labels.importHeroImageError }))
    } finally {
      setTransferringImage(false)
    }
  }

  function testPower() {
    if (!draft || !preview || !complete || unregister.current) return

    const hero = { ...heroDefinition(draft), id: crypto.randomUUID() }
    const preset = decks.find(deck => deck.faction === hero.faction && deck.official)
      ?? decks.find(deck => deck.faction === hero.faction)

    if (!preset) throw new Error('Missing test deck for hero faction')

    const player = { ...preset, heroId: hero.id, heroPresentation: undefined, userName: heading, id: hero.id }
    const copy = { name: heading, power: preview.copy, dialogues: draft.dialogues }

    unregister.current = registerTestHero(hero)
    const powerTemplates = { ...text.powerTemplates, [hero.id]: preview.source }

    setBattle({ decks: [player, SAMPLE_DECKS[1]], text: { ...text, powerTemplates, heroes: { ...text.heroes, [hero.id]: copy } } })
  }

  if (battle) return <BattleScreen {...battle} subtitle={text.workshopEffects.test}
    createInitial={() => {
      const state = createBattleSample(battle.decks)
      const player = state.players[0]

      player.mana = player.maxMana = Math.max(player.mana, draft!.cost)

      return state
    }} onBack={() => {
      unregister.current?.()
      unregister.current = null
      setBattle(undefined)
    }} />

  return <main className="card-workshop">
    <header className="card-workshop__header"><h1>{labels.createHero}</h1>
      <div className="card-workshop__navigation" inert={busy}>
        <button className="menu-button" onClick={() => navigate(onBack)}>{text.title.previous}</button>
        <button className="menu-button" onClick={() => navigate(onBackToTitle)}>{text.title.back}</button>
      </div>
    </header>
    <div className="card-workshop__layout" inert={busy}>
      <div className="card-workshop__rail">
        <button className="menu-button" onClick={() => navigate(() => openDraft(createHeroDraft()))}>{labels.addHero}</button>
        <ImageImportButton label={labels.importHeroImage} onPick={file => navigate(() => { void importImage(file) })} />
        {!publish && <aside className="card-workshop__sidebar"><h2>{labels.heroList}</h2>
          <div className="card-workshop__card-list">
            <CardList label={labels.heroList} text={text} selectedId={draft?.id} rows={library.heroes.map(hero => ({
              name: hero.name, item: { id: hero.id, cost: hasActivePower(hero) ? hero.cost : undefined,
                artUrl: hero.artwork?.url, artCrop: hero.artwork?.crop },
              control: <GameInclusionCheckbox checked={hero.includedInGame !== false}
                label={labels.includeInGame.replace(NAME_PLACEHOLDER, () => hero.name)}
                hint={labels.includeHeroInGameHint} onChange={checked => setIncluded(hero.id, checked)} />,
            }))} onSelect={id => {
              const hero = library.heroes.find(entry => entry.id === id)

              if (hero && hero.id !== draft?.id) navigate(() => open(hero))
            }} />
          </div>
        </aside>}
        {library.message && <p role="status">{library.message}</p>}
        {library.loadFailed && <p role="alert">{labels.heroReadError}</p>}
      </div>
      {draft && preview ? <section key={draft.id} className="card-workshop__editor">
        <div className="card-workshop__preview">
          <div ref={heroPreview} className="hero-workshop__sheet">
            <span className="hero-workshop__portrait" ref={frame}><DeckHeroArt deck={{ heroId: draft.id, heroPresentation: { portraitUrl: draft.artwork?.url, portraitCrop: draft.artwork?.crop } }} /></span>
            <strong>{heading}</strong>
            <PowerDescription power={preview.copy} text={text} cost={active ? draft.cost : undefined} />
          </div>
          <button type="button" className="menu-button" disabled={!complete} onClick={exportImage}>{labels.exportImage}</button>
        </div>
        <div className="card-workshop__fields">
          <CardArtworkField artwork={draft.artwork} frame={frame} name={heading} text={text} onChange={artwork => update({ artwork })} />
          <label>{labels.heroName}<input value={draft.name} onChange={event => update({ name: event.target.value })} /></label>
          {publish && <OfficialIdField prefix={OFFICIAL_HERO_ID_PREFIX} suffix={officialSuffix} id={officialId} text={text} onChange={setOfficialSuffix} />}
          <label>{text.catalog.faction}<select value={draft.faction} onChange={event => update({ faction: event.target.value })}>
            {FACTION_ORDER.map(id => <option key={id} value={id}>{text.catalog.factions[id]}</option>)}</select></label>
          <label>{labels.powerName}<input value={draft.powerName} onChange={event => update({ powerName: event.target.value })} /></label>
          <label>{labels.mana}<input type="number" min={0} disabled={!active} value={draft.cost}
            onChange={event => update({ cost: Math.max(0, Math.trunc(event.target.valueAsNumber) || 0) })} /></label>
          {active && <div className="card-workshop__wide"><ConditionFields label={labels.heroCondition} conditions={draft.conditions}
            previews={preview.conditions} text={text} onChange={conditions => update({ conditions })} /></div>}
          <AbilityFields heroPower rows={draft.abilities} previews={preview.rows} cardType={CARD_TYPES.UNIT} text={text}
            onChange={abilities => update({ abilities, conditions: abilities.some(row => row.kind === ABILITY_KIND.TRIGGERED) ? draft.conditions : [] })} />
          <HeroDialogueFields dialogues={draft.dialogues} text={text} onChange={dialogues => update({ dialogues })} />
          {!complete && <p className="card-workshop__wide">{preview.valid ? labels.heroRequired : text.workshopEffects.invalid}</p>}
          <div className="card-workshop__wide card-workshop__actions">
            <button className="menu-button card-workshop__wide" disabled={!complete} onClick={testPower}>{text.workshopEffects.test}</button>
            <button className="menu-button" disabled={!canSave} onClick={save}>{saveLabel}</button>
            <button className="menu-button" onClick={() => setDeleting(true)}>{labels.deleteCard}</button>
          </div>
        </div>
      </section> : <p className="card-workshop__empty">{labels.selectHero}</p>}
    </div>
    {pendingNavigation && <CardWorkshopDialog title={labels.confirmHeroSave.replace(NAME_PLACEHOLDER, () => heading)}
      message={library.message} onCancel={() => { if (!publishing) cancelNavigation() }}>
      <button className="menu-button" disabled={publishing || !canSave} onClick={() => confirmNavigation(save)}>{saveLabel}</button>
      <button className="menu-button" disabled={publishing} onClick={() => confirmNavigation()}>{labels.discard}</button>
      <button className="menu-button" disabled={publishing} onClick={cancelNavigation}>{labels.cancel}</button>
    </CardWorkshopDialog>}
    {deleting && <CardWorkshopDialog title={labels.confirmHeroDelete.replace(NAME_PLACEHOLDER, () => heading)}
      message={library.message} onCancel={() => setDeleting(false)}>
      <button className="menu-button" onClick={remove}>{labels.deleteCard}</button>
      <button className="menu-button" onClick={() => setDeleting(false)}>{labels.cancel}</button>
    </CardWorkshopDialog>}
  </main>
}
