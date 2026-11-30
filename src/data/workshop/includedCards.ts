import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { cardsById } from '../cards/index.ts'
import { draftCardDefinition } from './cardDraft.ts'
import { draftPreview } from './effects/effectCopy.ts'
import { loadWorkshopCards } from './savedCards.ts'

export interface IncludedWorkshopCards {
  customCards: CardDefinition[]
  text: GameText
  loadFailed: boolean
}

export function loadIncludedWorkshopCards(baseText: GameText): IncludedWorkshopCards {
  try {
    const library = loadWorkshopCards()
    const drafts = library.entries.filter(draft => draft.includedInGame !== false)
    const customCards: CardDefinition[] = []
    const copies = new Map<string, GameText['cards'][string]>()
    let loadFailed = library.loadFailed

    for (const draft of drafts) {
      try {
        if (cardsById.has(draft.id)) throw new Error(`Workshop card ID already exists: ${draft.id}`)

        const preview = draftPreview(draft, baseText)

        if (!preview.valid) throw new Error(`Invalid workshop card description: ${draft.id}`)

        customCards.push(draftCardDefinition(draft))
        copies.set(draft.id, preview.copy)
      } catch (error) {
        loadFailed = true
        console.error('Could not include workshop card', draft.id, error)
      }
    }

    const text = copies.size ? { ...baseText, cards: { ...baseText.cards, ...Object.fromEntries(copies) } } : baseText

    return { customCards, text, loadFailed }
  } catch (error) {
    console.error('Could not load included workshop cards', error)

    return { customCards: [], text: baseText, loadFailed: true }
  }
}
