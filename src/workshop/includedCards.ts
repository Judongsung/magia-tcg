import type { CardDefinition } from '../game/cards/definition.ts'
import type { GameText } from '../locales/types.ts'
import { officialCardsById } from '../catalog/cards/index.ts'
import { workshopCardReferences, draftCardDefinition, type CardDraft } from './cardDraft.ts'
import { draftPreview } from './effects/effectCopy.ts'
import { loadWorkshopCards } from '../storage/workshop/savedCards.ts'

export interface IncludedWorkshopCards {
  customCards: CardDefinition[]
  text: GameText
  loadFailed: boolean
}

export function workshopReferenceText(baseText: GameText, drafts: CardDraft[]): GameText {
  const names = drafts.map(draft => [draft.id, { name: draft.name || baseText.workshop.newCard, text: '' }])

  return { ...baseText, cards: { ...baseText.cards, ...Object.fromEntries(names) } }
}

export function workshopBattleLibrary(baseText: GameText, entries: CardDraft[]): IncludedWorkshopCards {
  let drafts = entries.filter(draft => !officialCardsById.has(draft.id))
  const names = workshopReferenceText(baseText, drafts)
  let loadFailed = drafts.length !== entries.length

  // Removing an invalid dependency can invalidate its dependants, regardless of save order.
  while (drafts.length) {
    const references = workshopCardReferences(drafts)

    const usable = drafts.filter(draft => {
      try {
        if (draftPreview(draft, names, references).valid) return true
        throw new Error('Unavailable card reference or invalid ability')
      } catch (error) {
        console.error('Could not include workshop card', draft.id, error)
        return false
      }
    })

    if (usable.length === drafts.length) break
    loadFailed = true
    drafts = usable
  }

  const customCards: CardDefinition[] = []
  const copies = new Map<string, GameText['cards'][string]>()

  const templates = { ...baseText.cardTemplates }

  for (const draft of drafts) {
    const preview = draftPreview(draft, names, null)

    templates[draft.id] = preview.source
    customCards.push(draftCardDefinition(draft))
    copies.set(draft.id, preview.copy)
  }

  const text = copies.size ? { ...baseText, cardTemplates: templates, cards: { ...baseText.cards, ...Object.fromEntries(copies) } } : baseText

  return { customCards, text, loadFailed }
}

export function loadIncludedWorkshopCards(baseText: GameText): IncludedWorkshopCards {
  try {
    const library = loadWorkshopCards()
    const result = workshopBattleLibrary(baseText, library.entries.filter(draft => draft.includedInGame !== false))

    return { ...result, loadFailed: result.loadFailed || library.loadFailed }
  } catch (error) {
    console.error('Could not load included workshop cards', error)

    return { customCards: [], text: baseText, loadFailed: true }
  }
}
