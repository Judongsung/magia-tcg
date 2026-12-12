import { CardPicker } from '../../collection/CardPicker.tsx'
import { copyOfficialCard } from '../../../workshop/catalogAbilities.ts'
import { useCallback, useMemo, useRef, useState } from 'react'
import { WorkshopCardReferences } from '../effects/cardReferences.ts'
import { workshopBattleLibrary, workshopReferenceText } from '../../../workshop/includedCards.ts'
import { officialCards, officialCardsById } from '../../../catalog/cards/index.ts'
import { ImageImportButton } from '../shared/ImageImportButton.tsx'
import { WorkshopActionButton } from '../shared/WorkshopActionButton.tsx'
import { GameInclusionCheckbox } from '../shared/GameInclusionCheckbox.tsx'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import { officialCatalogId, type CardSource } from '../../../workshop/developmentCatalog.ts'
import { DEVELOPMENT_UPDATE, OFFICIAL_CARD_ID_PREFIX } from '../../../constants/development.ts'
import { draftPreview } from '../../../workshop/effects/effectCopy.ts'
import { useWorkshopBattle } from '../battle/useWorkshopBattle.tsx'
import { workshopCardReferences, createCardDraft, draftCardDefinition, DRAFT_CARD_FACTIONS, type CardDraft } from '../../../workshop/cardDraft.ts'
import { readWorkshopCardImage, writeWorkshopCardImage } from '../../../workshop/images/cardImage.ts'
import { addWorkshopCard, deleteWorkshopCard, loadWorkshopCards, saveWorkshopCard, setWorkshopCardIncluded } from '../../../storage/workshop/savedCards.ts'
import { downloadPreviewPng } from '../../../images/downloadImage.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardHoverPreview } from '../../shared/cards/hover/CardHoverPreview.tsx'
import type { CardHoverTarget } from '../../shared/cards/hover/cardHoverTarget.ts'
import { CardList } from '../../shared/cards/list/CardList.tsx'
import { CardEditor } from './CardEditor.tsx'
import { CardWorkshopDialog } from '../shared/CardWorkshopDialog.tsx'
import { OfficialIdField } from '../shared/OfficialIdField.tsx'
import { useWorkshopDraft } from '../shared/useWorkshopDraft.ts'
import { useWorkshopSave, workshopSaveError, type WorkshopPublisher } from '../shared/useWorkshopSave.ts'
import { WorkshopLayout } from '../shared/WorkshopLayout.tsx'

interface CardWorkshopProps {
  text: GameText
  onBack: () => void
  onBackToTitle: () => void
  publish?: WorkshopPublisher<CardSource>
}

const CARD_NAME_PLACEHOLDER = '{name}'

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
  const [pickingCard, setPickingCard] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [transferringImage, setTransferringImage] = useState(false)
  const { persist, publishing } = useWorkshopSave(publish)
  const [officialSuffix, setOfficialSuffix] = useState('')
  const [hovered, setHovered] = useState<(CardHoverTarget & { text: GameText }) | null>(null)
  const dismissCardPreview = useCallback(() => setHovered(null), [])
  const cardPreview = useRef<HTMLDivElement>(null)
  const { battle, testCard } = useWorkshopBattle(baseText)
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

  function draftName(draft: CardDraft) {
    return draft.name.trim() || labels.newCard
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

  async function save() {
    if (!selected || !preview?.valid || !canSave) return false

    const card = { ...selected, name: draftName(selected) }

    try {
      const cards = await persist(() => saveWorkshopCard(card), officialId, () => ({
        type: DEVELOPMENT_UPDATE.CARD, definition: draftCardDefinition(card), copy: { ...preview.source, name: card.name },
      }))

      setStorage(previous => ({ ...previous, cards: cards ?? previous.cards, message: publish ? text.development.saved : labels.saved }))
      open(card)

      return true
    } catch (error) {
      console.error('Could not save workshop card', card.id, error)

      setStorage(previous => ({ ...previous, message: workshopSaveError(error, labels.saveError, labels.artSaveQuota, Boolean(publish)) }))

      return false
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
      setStorage(previous => ({ ...previous, message: workshopSaveError(error, labels.importCardImageError, labels.artSaveQuota) }))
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
      setStorage(previous => ({ ...previous, message: workshopSaveError(error, labels.deleteError, labels.artSaveQuota) }))

      return false
    }
  }

  function setIncluded(cardId: string, included: boolean) {
    try {
      setStorage({ ...storage, cards: setWorkshopCardIncluded(cardId, included), message: '' })
    } catch (error) {
      console.error('Could not update workshop card availability', cardId, error)
      setStorage(previous => ({ ...previous, message: workshopSaveError(error, labels.saveError, labels.artSaveQuota) }))
    }
  }

  function showCardPreview(card: CardDefinition, anchor: HTMLElement) {
    const draft = storage.cards.find(entry => entry.id === card.id)

    if (!draft) return

    const { copy } = draftPreview(draft, text, references)

    setHovered({ card, anchor, text: { ...text, cards: { ...text.cards, [card.id]: copy } } })
  }

  function testBattle() {
    if (!selected || !preview?.valid) return

    const library = workshopBattleLibrary(baseText, referenceDrafts)
    const card = library.customCards.find(entry => entry.id === selected.id)

    if (!card) {
      setStorage(previous => ({ ...previous, message: text.workshopEffects.invalid }))
      return
    }

    testCard(card, library)
  }

  if (battle) return battle

  const cancelDelete = () => setDeleting(false)

  return <WorkshopCardReferences value={catalog}><main className="card-workshop">
    <header className="card-workshop__header">
      <h1>{labels.createCard}</h1>
      <div className="card-workshop__navigation" inert={busy}>
        <button type="button" className="menu-button" onClick={() => guardNavigation(onBack)}>{text.title.previous}</button>
        <button type="button" className="menu-button" onClick={() => guardNavigation(onBackToTitle)}>{text.title.back}</button>
      </div>
    </header>
    <WorkshopLayout inert={busy} rail={
      <>
        <div className="card-workshop__actions">
          <button type="button" className="menu-button" onClick={() => guardNavigation(() => openDraft(createCardDraft()))}>{labels.newCard}</button>
          {selected && <WorkshopActionButton hint={labels.exportCardImageHint}
            disabled={!preview?.valid} onClick={exportImage}>{labels.exportImage}</WorkshopActionButton>}
          {!publish && <WorkshopActionButton hint={labels.copyOfficialCardHint} aria-haspopup="dialog"
            onClick={() => setPickingCard(true)}>{labels.copyOfficialCard}</WorkshopActionButton>}
          <ImageImportButton label={labels.importCardImage} hint={labels.importCardImageHint}
            onPick={file => guardNavigation(() => { void importImage(file) })} />
        </div>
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
      </>
    }>
      {selected ? <section key={selected.id} className="card-workshop__editor" aria-label={labels.editCard}>
        <CardEditor draft={selected} definition={draftCardDefinition(selected)} text={text} preview={preview ?? undefined}
          copy={preview?.copy ?? { name: draftName(selected), text: selected.effectText }} update={update}
          factions={DRAFT_CARD_FACTIONS} previewRef={cardPreview}
          idField={prefix && <OfficialIdField prefix={prefix} suffix={officialSuffix} id={officialId} text={text} onChange={setOfficialSuffix} />}>
          {preview && !preview.valid && <p role="alert">{text.workshopEffects.invalid}</p>}
          <div className="card-workshop__wide card-workshop__actions">
            <button type="button" className="menu-button card-workshop__wide" disabled={!preview?.valid} onClick={testBattle}>{text.workshopEffects.test}</button>
            <button type="button" className="menu-button" disabled={!canSave} onClick={save}>{saveLabel}</button>
            <button type="button" className="menu-button" onClick={() => {
              clearMessage()
              setDeleting(true)
            }}>{labels.deleteCard}</button>
          </div>
        </CardEditor>
      </section> : <p className="card-workshop__empty">{labels.selectCard}</p>}
    </WorkshopLayout>
    {hovered && <CardHoverPreview findCard={id => catalog.find(card => card.id === id)} {...hovered} onDismiss={dismissCardPreview} />}
    {pickingCard && !publish && <CardPicker cards={officialCards} text={baseText} heading={labels.copyOfficialCard}
      onClose={() => setPickingCard(false)} onPick={id => {
        setPickingCard(false)
        guardNavigation(() => {
          clearMessage()
          open(copyOfficialCard(officialCardsById.get(id)!, baseText.cardTemplates?.[id] ?? baseText.cards[id]), true)
        })
      }} />}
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
