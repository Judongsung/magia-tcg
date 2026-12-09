import { heroPowerInstanceId, opponent } from './players.ts'
import { BATTLE_EVENT, LOG_SUBJECT } from '../../constants/battle/events.ts'
import { HERO_TARGET, PLAYER_INDICES } from '../../constants/battle/rules.ts'
import { EFFECT_TARGET } from '../../constants/cards/effects.ts'
import type { BattleCard, BattleLogDetails, BattleLogEvent, BattleLogSubject, BattleState, PlayerIndex } from './types.ts'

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

export function recordEffectTargets(state: BattleState, historyIndex: number, ids: (number | string)[]) {
  const entry = state.history[historyIndex]

  // AI previews omit the history preceding a pending choice or placement.
  if (!entry || (entry.kind !== BATTLE_EVENT.PLAY && entry.kind !== BATTLE_EVENT.POWER)) return

  for (const id of ids) {
    if (entry.targetIds?.includes(id)) continue

    const subject = historySubject(state, entry.owner, id)
    if (!subject) continue

    entry.targetIds ??= []
    entry.targets ??= []
    entry.targetIds.push(id)
    entry.targets.push(subject)
  }
}

export function recordBattleEvent(state: BattleState, owner: PlayerIndex, event: BattleLogEvent, details: BattleLogDetails = {}) {
  state.history.push({ ...event, ...details, turn: state.turn, owner })
}
