import { BATTLE_ACTION } from '../../constants/battle/rules.ts'
import { CARD_TYPES, CARD_TAG } from '../../constants/cards/definition.ts'
import { MULLIGAN_SCORE as SCORE, MULLIGAN_ENGINE_TAGS, MULLIGAN_FINISHER_TAGS } from '../../constants/battle/ai.ts'
import { officialCardsById } from '../../catalog/cards/index.ts'
import type { CardDefinition } from '../cards/definition.ts'
import type { BattleAction, BattlePlayer } from '../battle/types.ts'
import { strategyFor } from './strategy.ts'

export function chooseMulligan(player: BattlePlayer, cards: ReadonlyMap<string, CardDefinition> = officialCardsById):
  Extract<BattleAction, { type: typeof BATTLE_ACTION.MULLIGAN }> {
  const profile = strategyFor(player.strategyId ?? player.deckId)
  const rules = profile.mulligan
  const hand = player.hand.map(entry => cards.get(entry.cardId)!)
  const ids = hand.map(card => card.id)
  const earlyPlay = hand.some(card => card.cost <= SCORE.EARLY_PLAY_MAX_COST)
  const hasEarlyHost = hand.some(card => card.type === CARD_TYPES.UNIT && card.cost <= SCORE.HOST_MAX_COST)
  const replace: number[] = []

  for (const [index, card] of hand.entries()) {
    const core = rules.coreIds.includes(card.id)
    let score: number = SCORE.CURVE[card.cost] ?? SCORE.EXPENSIVE

    if (card.type === CARD_TYPES.UNIT && card.cost <= SCORE.EARLY_UNIT_MAX_COST) score += SCORE.EARLY_UNIT
    if (card.type === CARD_TYPES.PROJECT) score += SCORE.PROJECT * profile.engine
    if (rules.keepIds.includes(card.id)) score += SCORE.KEEP
    if (rules.softKeepIds.includes(card.id)) score += SCORE.SOFT_KEEP
    if (core && rules.keepCore) score += SCORE.CORE
    else if (core && card.cost <= SCORE.CHEAP_CORE_MAX_COST) score += SCORE.CHEAP_CORE
    if (card.cost > rules.maxKeepCost && !core) score -= SCORE.OVER_CURVE
    if (card.tags.some(tag => MULLIGAN_ENGINE_TAGS.includes(tag))) score += SCORE.ENGINE_TAG * profile.engine
    if (card.tags.some(tag => MULLIGAN_FINISHER_TAGS.includes(tag))) {
      score -= card.cost >= SCORE.EXPENSIVE_FINISHER_MIN_COST ? SCORE.EXPENSIVE_FINISHER : SCORE.FINISHER
    }
    if (!earlyPlay && card.cost === SCORE.FALLBACK_PLAY_COST) score += SCORE.MISSING_EARLY_PLAY
    if (card.type === CARD_TYPES.EQUIPMENT && rules.equipmentNeedsHost) {
      score += hasEarlyHost ? SCORE.HOST : -SCORE.MISSING_HOST
    }
    for (const group of rules.comboGroups ?? []) {
      if (group.payoffs.includes(card.id)) score += group.enablers.some(id => ids.includes(id)) ? SCORE.COMBO : -SCORE.MISSING_PARTNER
      else if (group.enablers.includes(card.id) && group.payoffs.some(id => ids.includes(id))) score += SCORE.COMBO
    }
    if (ids.indexOf(card.id) < index && (card.tags.includes(CARD_TAG.SEARCH) || card.type === CARD_TYPES.EQUIPMENT)) score -= SCORE.DUPLICATE
    if (score < SCORE.THRESHOLD) replace.push(player.hand[index].instanceId)
  }

  return { type: BATTLE_ACTION.MULLIGAN, replace }
}
