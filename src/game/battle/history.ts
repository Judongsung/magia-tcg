import { heroPowerInstanceId, opponent } from './players.ts'
import { RESOLUTION_STEP, LOG_SUBJECT } from '../../constants/battle/events.ts'
import { HERO_TARGET, PLAYER_INDICES } from '../../constants/battle/rules.ts'
import { EFFECT_TARGET } from '../../constants/cards/effects.ts'
import type { BattleCard, BattleLogDetails, BattleLogEvent, BattleLogSubject, BattleState, PlayerIndex, ResolutionStep } from './types.ts'

export function cardSubject(owner: PlayerIndex, card: BattleCard): BattleLogSubject {
  return { type: card.instanceId < 0 ? LOG_SUBJECT.POWER : LOG_SUBJECT.CARD, id: card.cardId, owner,
    ...(card.concealedCost !== undefined && { concealedCost: card.concealedCost }) }
}

export function heroSubject(state: BattleState, owner: PlayerIndex): BattleLogSubject {
  return { type: LOG_SUBJECT.HERO, id: state.players[owner].heroId, owner }
}

export function historySubject(state: BattleState, owner: PlayerIndex, id: string | number) {
  if (id === HERO_TARGET) return heroSubject(state, opponent(owner))
  if (id === EFFECT_TARGET.FRIENDLY_HERO) return heroSubject(state, owner)

  for (const side of PLAYER_INDICES) {
    const player = state.players[side]

    if (id === heroPowerInstanceId(side)) return { ...heroSubject(state, side), type: LOG_SUBJECT.POWER }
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
  const ids = steps.flatMap(step => step.kind === RESOLUTION_STEP.EFFECT ? [...step.targetIds ?? [], ...step.secondaryIds ?? []] : [])

  if (extra !== undefined) ids.push(extra)

  const targets = [...new Set(ids)].map(id => historySubject(state, owner, id)).filter(subject => subject !== undefined)

  return targets.length ? { targets } : {}
}

export function recordBattleEvent(state: BattleState, owner: PlayerIndex, event: BattleLogEvent, details: BattleLogDetails = {}) {
  state.history.push({ ...event, ...details, turn: state.turn, owner })
}
