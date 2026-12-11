import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { FACTION_ORDER, OFFICIAL_CARD_FACTIONS } from '../../../constants/factions.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import { canBuildWith } from '../../../game/decks/rules.ts'

export const LAST_MANA_BUCKET = 10
export const STAT_TYPES = Object.values(CARD_TYPES)
type CardType = CardDefinition['type']

export function cardStatistics(cards: readonly CardDefinition[], allOfficial: boolean, tag: string | null,
  faction: string | null, type: CardType | null, mana: number | null) {
  const pool = cards.filter(card => (!tag || card.tags.includes(tag))
    && (allOfficial || FACTION_ORDER.some(side => canBuildWith(card, side))))
  const factions = allOfficial ? OFFICIAL_CARD_FACTIONS : FACTION_ORDER
  const matrix = [...factions, null].map(side => {
    const members = side === null ? pool : pool.filter(card => card.faction === side)
    const counts = STAT_TYPES.map(kind => members.filter(card => card.type === kind).length)

    return { faction: side, counts, total: members.length }
  })
  const selection = pool.filter(card => (!faction || card.faction === faction) && (!type || card.type === type))
  const costs = Array<number>(LAST_MANA_BUCKET + 1).fill(0)
  for (const card of selection) costs[Math.min(card.cost, LAST_MANA_BUCKET)]++
  const matching = mana === null ? selection : selection.filter(card => Math.min(card.cost, LAST_MANA_BUCKET) === mana)

  return { matrix, costs, matching }
}
