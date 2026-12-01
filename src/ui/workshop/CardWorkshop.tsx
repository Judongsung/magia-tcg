import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { WorkshopCardReferences } from './effects/cardReferences.ts'
import { workshopBattleLibrary, workshopReferenceText } from '../../data/workshop/includedCards.ts'
import { officialCards, registerBattleCards } from '../../data/cards/index.ts'
import { ImageImportButton } from './ImageImportButton.tsx'
import { GameInclusionCheckbox } from './GameInclusionCheckbox.tsx'
import { TRIGGER } from '../../constants/cards/effects.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import { officialCatalogId, type CardSource } from '../../data/developmentCatalog.ts'
import { DEVELOPMENT_UPDATE, OFFICIAL_CARD_ID_PREFIX } from '../../constants/development.ts'
import { draftPreview } from '../../data/workshop/effects/effectCopy.ts'
import { STAT } from '../../constants/battle/stats.ts'
import { statLabel } from '../../locales/battleText.ts'
import { WORKSHOP_STATS, availableTriggers } from '../../data/workshop/effects/effectRules.ts'
import { ConditionFields, AbilityFields } from './effects/EffectFields.tsx'
import { WorkshopBattle } from './WorkshopBattle.tsx'
import { CARD_TYPES, CARD_TAG } from '../../constants/cards/definition.ts'
import { ABILITY_KIND, CARD_DRAFT_LIMITS } from '../../constants/workshop.ts'
import { workshopCardReferences, createCardDraft, draftCardDefinition, DRAFT_CARD_FACTIONS, DRAFT_CARD_TYPES, type CardDraft } from '../../data/workshop/cardDraft.ts'
import { readWorkshopCardImage, writeWorkshopCardImage } from '../../data/workshop/images/cardImage.ts'
import { addWorkshopCard, deleteWorkshopCard, loadWorkshopCards, saveWorkshopCard, setWorkshopCardIncluded } from '../../data/workshop/savedCards.ts'
import { downloadPreviewPng } from '../../images/downloadImage.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/cards/CardFrame.tsx'
import { CardHoverPreview } from '../shared/cards/CardHoverPreview.tsx'
import type { CardHoverTarget } from '../shared/cards/cardHoverTarget.ts'
import { CardList } from '../shared/cards/CardList.tsx'
import { CardTagFields } from './CardTagFields.tsx'
import { CardArtworkField } from './CardArtworkField.tsx'
import { CardWorkshopDialog } from './CardWorkshopDialog.tsx'
import { OfficialIdField } from './OfficialIdField.tsx'
import { useWorkshopDraft } from './useWorkshopDraft.ts'
import './card-workshop.css'

interface CardWorkshopProps {
  text: GameText
  onBack: () => void
  onBackToTitle: () => void
  publish?: (source: CardSource, id: string) => Promise<void>
}

const CARD_NAME_PLACEHOLDER = '{name}'
const STORAGE_QUOTA_ERROR = 'QuotaExceededError'

export function CardWorkshop({ text: baseText, onBack, onBackToTitle, publish }: CardWorkshopProps) {
  const labels = baseText.workshop
  const [storage, setStorage] = useState(() => {
    if (publish) return { cards: [], message: '', loadFailed: false }

    try {
      const { entries, loadFailed } = loadWorkshopCards()

      return { cards: entries, message: '', loadFailed }
    } catch (error) {
      console.error('Could not load workshop cards', error)

      return { cards: [], message: '', loadFailed: true }
    }
  })
  const { draft: selected, open, edit, navigate, pendingNavigation, cancelNavigation, confirmNavigation } = useWorkshopDraft(createCardDraft)
  const [deleting, setDeleting] = useState(false)
  const [transferringImage, setTransferringImage] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [officialSuffix, setOfficialSuffix] = useState('')
  const [hovered, setHovered] = useState<(CardHoverTarget & { text: GameText }) | null>(null)
  const dismissCardPreview = useCallback(() => setHovered(null), [])
  const artworkFrame = useRef<HTMLSpanElement>(null)
  const cardPreview = useRef<HTMLDivElement>(null)
  const [battleTest, setBattleTest] = useState<{ card: CardDefinition; text: GameText }>()
  const unregisterTest = useRef<() => void>(null)
  const referenceDrafts = useMemo(() => selected ? [...storage.cards.filter(card => card.id !== selected.id), selected] : storage.cards, [selected, storage.cards])
  const text = useMemo(() => workshopReferenceText(baseText, referenceDrafts), [baseText, referenceDrafts])
  const catalog = useMemo(() => [...officialCards, ...referenceDrafts.map(draftCardDefinition)], [referenceDrafts])
  const references = useMemo(() => workshopCardReferences(referenceDrafts), [referenceDrafts])
  const preview = useMemo(() => selected && draftPreview(selected, text, references), [selected, text, references])
  const savedCard = storage.cards.find(card => card.id === selected?.id)
  const prefix = publish && selected ? OFFICIAL_CARD_ID_PREFIX[selected.faction] : undefined
  const officialId = prefix && officialCatalogId(prefix, officialSuffix)
  const canSave = preview?.valid && (!publish || Boolean(officialId))
  const saveLabel = publish ? text.development.save : labels.saveCard
  const busy = publishing || transferringImage

  useEffect(() => () => unregisterTest.current?.(), [])

  function draftName(draft: CardDraft) {
    return draft.name.trim() || labels.newCard
  }

  function storageErrorMessage(error: unknown, fallback: string) {
    return error instanceof DOMException && error.name === STORAGE_QUOTA_ERROR ? labels.artSaveQuota : fallback
  }

  function clearMessage() {
    setStorage(previous => previous.message && previous.message !== labels.readError ? { ...previous, message: '' } : previous)
  }

  function openDraft(draft: CardDraft | null) {
    open(draft)
    setOfficialSuffix('')
    clearMessage()
  }

  function guardNavigation(proceed: () => void) {
    navigate(proceed, clearMessage)
  }

  function update(changes: Partial<CardDraft>) {
    edit(changes)
    clearMessage()
  }

  function changeType(event: ChangeEvent<HTMLSelectElement>) {
    const type = DRAFT_CARD_TYPES.find(value => value === event.currentTarget.value)

    if (!type || !selected) return

    const triggers = availableTriggers(type)
    const abilities = selected.abilities.map(row => row.kind !== ABILITY_KIND.TRIGGERED || triggers.includes(row.rule.trigger!)
      ? row : { ...row, rule: { ...row.rule, trigger: TRIGGER.PLAY } })

    const tags = type === CARD_TYPES.UNIT ? selected.tags : selected.tags.filter(tag => tag !== CARD_TAG.UNIDENTIFIED)

    update({ type, abilities, tags })
  }

  async function save() {
    if (!selected || !preview?.valid || !canSave) return false

    const card = { ...selected, name: draftName(selected) }

    try {
      if (publish) {
        if (!officialId) return false

        setPublishing(true)
        await publish({ type: DEVELOPMENT_UPDATE.CARD, definition: draftCardDefinition(card), copy: { ...preview.source, name: card.name } }, officialId)
        setStorage(previous => ({ ...previous, message: text.development.saved }))
      } else {
        setStorage({ ...storage, cards: saveWorkshopCard(card), message: labels.saved })
      }
      open(card)

      return true
    } catch (error) {
      console.error('Could not save workshop card', card.id, error)

      setStorage({ ...storage, message: publish && error instanceof Error ? error.message : storageErrorMessage(error, labels.saveError) })

      return false
    } finally {
      if (publish) setPublishing(false)
    }
  }

  async function exportImage() {
    const frame = cardPreview.current?.firstElementChild

    if (!(frame instanceof HTMLElement) || !selected || !preview?.valid) return

    const card = { ...selected, name: draftName(selected) }

    clearMessage()
    setTransferringImage(true)

    try {
      await downloadPreviewPng(frame, card.name, image => writeWorkshopCardImage(image, card))
    } catch (error) {
      console.error('Could not export workshop card image', card.id, error)
      setStorage(previous => ({ ...previous, message: labels.exportCardImageError }))
    } finally {
      setTransferringImage(false)
    }
  }

  async function importImage(file: File) {
    clearMessage()
    setTransferringImage(true)

    try {
      const card = await readWorkshopCardImage(file)

      if (!draftPreview(card, text, null).valid) throw new Error(`Invalid imported card description: ${card.id}`)
      if (publish) {
        openDraft(card)
        return
      }

      const { cards, added } = addWorkshopCard(card)

      setStorage(previous => ({ ...previous, cards, message: added ? labels.cardImageImported : labels.cardImageDuplicate }))
      if (added) open(card)
    } catch (error) {
      console.error('Could not import workshop card image', error)
      setStorage(previous => ({ ...previous, message: storageErrorMessage(error, labels.importCardImageError) }))
    } finally {
      setTransferringImage(false)
    }
  }

  function remove() {
    if (!savedCard) {
      openDraft(null)

      return true
    }

    try {
      setStorage({ ...storage, cards: deleteWorkshopCard(savedCard.id), message: labels.deleted })
      open(null)

      return true
    } catch (error) {
      console.error('Could not delete workshop card', savedCard.id, error)
      setStorage({ ...storage, message: labels.deleteError })

      return false
    }
  }

  function setIncluded(cardId: string, included: boolean) {
    try {
      setStorage({ ...storage, cards: setWorkshopCardIncluded(cardId, included), message: '' })
    } catch (error) {
      console.error('Could not update workshop card availability', cardId, error)
      setStorage(previous => ({ ...previous, message: storageErrorMessage(error, labels.saveError) }))
    }
  }

  function showCardPreview(card: CardDefinition, anchor: HTMLElement) {
    const draft = storage.cards.find(entry => entry.id === card.id)

    if (!draft) return

    const { copy } = draftPreview(draft, text, references)

    setHovered({ card, anchor, text: { ...text, cards: { ...text.cards, [card.id]: copy } } })
  }

  function testBattle() {
    if (!selected || !preview?.valid || unregisterTest.current) return

    const library = workshopBattleLibrary(baseText, referenceDrafts)
    const card = library.customCards.find(entry => entry.id === selected.id)

    if (!card) {
      setStorage(previous => ({ ...previous, message: text.workshopEffects.invalid }))
      return
    }

    unregisterTest.current = registerBattleCards(library.customCards)
    setBattleTest({ card, text: library.text })
  }

  function leaveTest() {
    unregisterTest.current?.()
    unregisterTest.current = null
    setBattleTest(undefined)
  }

  if (battleTest) return <WorkshopBattle {...battleTest} onBack={leaveTest} />

  const cancelDelete = () => setDeleting(false)

  return <WorkshopCardReferences value={catalog}><main className="card-workshop">
    <header className="card-workshop__header">
      <h1>{labels.createCard}</h1>
      <div className="card-workshop__navigation" inert={busy}>
        <button type="button" className="menu-button" onClick={() => guardNavigation(onBack)}>{text.title.previous}</button>
        <button type="button" className="menu-button" onClick={() => guardNavigation(onBackToTitle)}>{text.title.back}</button>
      </div>
    </header>
    <div className="card-workshop__layout" inert={busy}>
      <div className="card-workshop__rail">
        <button type="button" className="menu-button" onClick={() => guardNavigation(() => openDraft(createCardDraft()))}>{labels.addCard}</button>
        <ImageImportButton label={labels.importCardImage} onPick={file => guardNavigation(() => { void importImage(file) })} />
        {!publish && <aside className="card-workshop__sidebar" aria-labelledby="workshop-card-list">
          <h2 id="workshop-card-list">{labels.cardList}</h2>
          <div className="card-workshop__card-list">
            <CardList rows={storage.cards.map(card => ({
              item: draftCardDefinition(card), name: card.name,
              control: <GameInclusionCheckbox checked={card.includedInGame !== false}
                label={labels.includeInGame.replace(CARD_NAME_PLACEHOLDER, () => card.name)}
                hint={labels.includeCardInGameHint} onChange={checked => setIncluded(card.id, checked)} />,
            }))}
              label={labels.cardList} text={text} selectedId={selected?.id}
              onHover={showCardPreview} onLeave={dismissCardPreview}
              onSelect={id => {
                dismissCardPreview()
                if (selected?.id !== id) guardNavigation(() => openDraft(storage.cards.find(card => card.id === id) ?? null))
              }} />
          </div>
        </aside>}
        {storage.message && <p className="card-workshop__status" role="status">{storage.message}</p>}
        {storage.loadFailed && <p className="card-workshop__status" role="alert">{labels.readError}</p>}
      </div>
      {selected ? <section key={selected.id} className="card-workshop__editor" aria-label={labels.editCard}>
        <div className="card-workshop__preview" ref={cardPreview}>
          <CardFrame card={draftCardDefinition(selected)} text={text} copy={preview?.copy ?? { name: draftName(selected), text: selected.effectText }}
            artworkRef={artworkFrame} />
          <button type="button" className="menu-button" disabled={!preview?.valid} onClick={exportImage}>{labels.exportImage}</button>
        </div>
        <div className="card-workshop__fields">
          <CardArtworkField artwork={selected.artwork} frame={artworkFrame}
            name={draftName(selected)} text={text} onChange={artwork => update({ artwork })} />
          <label className="workshop-effects__optional card-workshop__generated-only">
            <input type="checkbox" checked={selected.collectible === false}
              onChange={event => update({ collectible: event.currentTarget.checked ? false : undefined })} />
            {labels.generatedOnlyCard}
          </label>
          <label>{labels.cardName}
            <input value={selected.name} onChange={event => update({ name: event.currentTarget.value })} />
          </label>
          {prefix && <OfficialIdField prefix={prefix} suffix={officialSuffix} id={officialId} text={text} onChange={setOfficialSuffix} />}
          <label>{labels.mana}
            <input type="number" min={CARD_DRAFT_LIMITS.MIN_COST} value={selected.cost}
              onChange={event => update({ cost: readCardNumber(event.currentTarget, CARD_DRAFT_LIMITS.MIN_COST) })} />
          </label>
          <label>{text.catalog.faction}
            <select value={selected.faction} onChange={event => update({ faction: event.currentTarget.value })}>
              {DRAFT_CARD_FACTIONS.map(faction => <option value={faction} key={faction}>{text.catalog.factions[faction]}</option>)}
            </select>
          </label>
          <label>{labels.cardType}
            <select value={selected.type} onChange={changeType}>
              {DRAFT_CARD_TYPES.map(type => <option value={type} key={type}>{text.cardFrame.types[type]}</option>)}
            </select>
          </label>
          <CardTagFields unit={selected.type === CARD_TYPES.UNIT} tags={selected.tags} text={text} onChange={tags => update({ tags })} />
          <div className="card-workshop__wide">
            <ConditionFields label={text.workshopEffects.useCondition} conditions={selected.conditions}
              previews={preview?.conditions ?? []} text={text} onChange={conditions => update({ conditions })} />
          </div>
          <AbilityFields rows={selected.abilities} previews={preview?.rows ?? []} cardType={selected.type}
            text={text} onChange={abilities => update({ abilities })} />
          {selected.type === CARD_TYPES.PROJECT && <label>{text.workshopEffects.stat}
            <select value={selected.projectStat ?? STAT.SPELLS} onChange={event => update({ projectStat: event.currentTarget.value })}>
              {WORKSHOP_STATS.map(stat => <option key={stat} value={stat}>{statLabel(text, stat)}</option>)}
            </select>
          </label>}
          {selected.type === CARD_TYPES.PROJECT && <label>{text.workshopEffects.projectGoal}
            <input type="number" min={1} value={selected.projectGoal ?? 1}
              onChange={event => update({ projectGoal: readCardNumber(event.currentTarget, 1) })} />
          </label>}
          {selected.type === CARD_TYPES.UNIT && <>
            <label>{text.cardFrame.attack}
              <input type="number" min={CARD_DRAFT_LIMITS.MIN_ATTACK} value={selected.attack}
                onChange={event => update({ attack: readCardNumber(event.currentTarget, CARD_DRAFT_LIMITS.MIN_ATTACK) })} />
            </label>
            <label>{text.cardFrame.health}
              <input type="number" min={CARD_DRAFT_LIMITS.MIN_HEALTH} value={selected.health}
                onChange={event => update({ health: readCardNumber(event.currentTarget, CARD_DRAFT_LIMITS.MIN_HEALTH) })} />
            </label>
          </>}
          {preview && !preview.valid && <p role="alert">{text.workshopEffects.invalid}</p>}
          <div className="card-workshop__wide card-workshop__actions">
            <button type="button" className="menu-button card-workshop__wide" disabled={!preview?.valid} onClick={testBattle}>{text.workshopEffects.test}</button>
            <button type="button" className="menu-button" disabled={!canSave} onClick={save}>{saveLabel}</button>
            <button type="button" className="menu-button" onClick={() => {
              clearMessage()
              setDeleting(true)
            }}>{labels.deleteCard}</button>
          </div>
        </div>
      </section> : <p className="card-workshop__empty">{labels.selectCard}</p>}
    </div>
    {hovered && <CardHoverPreview {...hovered} onDismiss={dismissCardPreview} />}
    {selected && pendingNavigation && <CardWorkshopDialog
      title={labels.confirmSave.replace(CARD_NAME_PLACEHOLDER, () => draftName(selected))}
      message={!preview?.valid ? text.workshopEffects.invalid : storage.message} onCancel={() => { if (!publishing) cancelNavigation() }}>
      <button type="button" className="menu-button" disabled={publishing || !canSave} onClick={() => confirmNavigation(save)}>{saveLabel}</button>
      <button type="button" className="menu-button" disabled={publishing} onClick={() => confirmNavigation()}>{labels.discard}</button>
      <button type="button" className="menu-button" disabled={publishing} onClick={cancelNavigation}>{labels.cancel}</button>
    </CardWorkshopDialog>}
    {selected && deleting && <CardWorkshopDialog
      title={labels.confirmDelete.replace(CARD_NAME_PLACEHOLDER, () => savedCard?.name ?? draftName(selected))}
      message={storage.message} onCancel={cancelDelete}>
      <button type="button" className="menu-button" onClick={() => { if (remove()) cancelDelete() }}>{labels.deleteCard}</button>
      <button type="button" className="menu-button" onClick={cancelDelete}>{labels.cancel}</button>
    </CardWorkshopDialog>}
  </main></WorkshopCardReferences>
}

function readCardNumber(input: HTMLInputElement, minimum: number) {
  const value = input.valueAsNumber

  return Number.isFinite(value) ? Math.max(minimum, Math.trunc(value)) : minimum
}
