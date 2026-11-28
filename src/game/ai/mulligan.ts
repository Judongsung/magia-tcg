import { MULLIGAN_SCORE as SCORE } from '../../constants/battleAi.ts'
import { cardsById } from '../../data/cards/index.ts'
import type { BattleAction, BattlePlayer } from '../battle/types.ts'
import { strategyFor } from './strategy.ts'

export function chooseMulligan(player: BattlePlayer): Extract<BattleAction, { type: 'mulligan' }> {
  const profile = strategyFor(player.deckId)
  const rules = profile.mulligan
  const hand = player.hand.map(entry => cardsById.get(entry.cardId)!)
  const ids = hand.map(card => card.id)
  const earlyPlay = hand.some(card => card.cost <= 2)
  const replace: number[] = []

  for (const [index, card] of hand.entries()) {
    const core = rules.coreIds.includes(card.id)
    let score: number = SCORE.curve[card.cost] ?? SCORE.expensive

    if (card.type === 'unit' && card.cost <= 3) score++
    if (card.type === 'project') score += SCORE.project * profile.engine
    if (rules.keepIds.includes(card.id)) score += SCORE.keep
    if (rules.softKeepIds.includes(card.id)) score += SCORE.softKeep
    if (core) score += rules.keepCore ? SCORE.core : card.cost <= 4 ? SCORE.cheapCore : 0
    if (card.cost > rules.maxKeepCost && !core) score -= SCORE.overCurve
    if (card.tags.some(tag => ['search', 'progress', 'prototype'].includes(tag))) score += SCORE.engineTag * profile.engine
    if (card.tags.some(tag => ['high-value', 'finisher'].includes(tag))) score -= card.cost >= 7 ? SCORE.expensiveFinisher : SCORE.finisher
    if (!earlyPlay && card.cost === 3) score += SCORE.missingEarlyPlay
    if (card.type === 'equipment' && rules.equipmentNeedsHost) {
      score += hand.some(other => other.type === 'unit' && other.cost <= 3) ? SCORE.host : -SCORE.missingHost
    }
    for (const group of rules.comboGroups ?? []) {
      if (group.payoffs.includes(card.id)) score += group.enablers.some(id => ids.includes(id)) ? SCORE.combo : -SCORE.missingPartner
      else if (group.enablers.includes(card.id) && group.payoffs.some(id => ids.includes(id))) score += SCORE.combo
    }
    if (ids.indexOf(card.id) < index && (card.tags.includes('search') || card.type === 'equipment')) score -= SCORE.duplicate
    if (score < SCORE.threshold) replace.push(player.hand[index].instanceId)
  }

  return { type: 'mulligan', replace }
}
