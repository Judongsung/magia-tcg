import { HERO_TARGET } from '../../constants/battle.ts'
import { EFFECT_TARGET } from '../../constants/effects.ts'
import type { BattleCard, BattleLogDetails, BattleLogEvent, BattleLogSubject, BattleState, PlayerIndex, ResolutionStep } from './types.ts'

export function cardSubject(owner: PlayerIndex, card: BattleCard): BattleLogSubject {
  return { type: card.instanceId < 0 ? 'power' : 'card', id: card.cardId, owner }
}

export function heroSubject(state: BattleState, owner: PlayerIndex): BattleLogSubject {
  return { type: 'hero', id: state.players[owner].heroId, owner }
}

export function historySubject(state: BattleState, owner: PlayerIndex, id: string | number) {
  if (id === HERO_TARGET) return heroSubject(state, owner === 0 ? 1 : 0)
  if (id === EFFECT_TARGET.FRIENDLY_HERO) return heroSubject(state, owner)

  for (const side of [0, 1] as const) {
    const player = state.players[side]

    if (id === -1 - side) return { ...heroSubject(state, side), type: 'power' as const }
    if (player.project?.instanceId === id) return cardSubject(side, player.project)

    for (const unit of player.board) {
      if (unit?.instanceId === id) return cardSubject(side, unit)

      const equipment = unit?.equipment?.find(card => card.instanceId === id)

      if (equipment) return cardSubject(side, equipment)
    }
    for (const pile of [player.graveyard, player.exile, player.hand, player.deck]) {
      const card = pile.find(entry => entry.instanceId === id)

      if (card) return cardSubject(side, card)
    }
  }
}

export function plannedTargets(state: BattleState, owner: PlayerIndex, steps: ResolutionStep[], extra?: number | string): BattleLogDetails {
  const ids = steps.flatMap(step => step.kind === 'effect' ? [...step.targetIds ?? [], ...step.secondaryIds ?? []] : [])

  if (extra !== undefined) ids.push(extra)

  const targets = [...new Set(ids)].map(id => historySubject(state, owner, id)).filter(subject => subject !== undefined)

  return targets.length ? { targets } : {}
}

export function recordBattleEvent(state: BattleState, owner: PlayerIndex, event: BattleLogEvent, details: BattleLogDetails = {}) {
  state.history.push({ ...event, ...details, turn: state.turn, owner })
}
