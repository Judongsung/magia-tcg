import { RESOLUTION_STEP } from '../../../src/constants/battle/events.ts'
import { CARD_ZONE, EFFECT, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { unitPlacementSlots, usesWholeBoard } from '../../../src/game/battle/board/board.ts'
import { initialConcealment } from '../../../src/game/battle/board/concealment.ts'
import { boardUnit, designatedSlot } from '../../../src/game/battle/board/positions.ts'
import { cardStatBonus } from '../../../src/game/battle/board/statModifiers.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { targetCandidates } from '../../../src/game/battle/effects/targets.ts'
import { effectOwner, opponent } from '../../../src/game/battle/players.ts'
import { conditionsMet, matchesCard } from '../../../src/game/battle/resolution/conditions.ts'
import { effectSelections } from '../../../src/game/battle/resolution/effectPlan.ts'
import { prepareReaction } from '../../../src/game/battle/resolution/events.ts'
import { baseUnitStats, type CardDefinition, type CardEffect } from '../../../src/game/cards/definition.ts'
import { isChosenTarget, isChosenUnitTarget } from '../../../src/game/cards/effectSpecs.ts'
import type { BattleCard, BattlePlayer, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'

const TYPES = [EFFECT.EXILE, EFFECT.MOVE_CARD, EFFECT.BUFF, EFFECT.DAMAGE, EFFECT.SUMMON, EFFECT.DRAW, EFFECT.APPLY_STATUS]
export const ENTRY_COLUMNS = [
  ...TYPES.map(type => 'enter.' + type), 'enter.toHand', 'enter.toBoard', 'enter.enemies', 'enter.enemyAttack',
  'enter.enemyHealth', 'enter.allies', 'enter.cards', 'enter.cardCost',
]
export const NO_ENTRY = ENTRY_COLUMNS.map(() => 0)

function availableChoices(state: BattleState, owner: PlayerIndex, id: number, effect: CardEffect) {
  // A masked unit has a placeholder definition. Only its observed cost can filter this offer.
  const { minCost, maxCost } = effect.filter ?? {}
  const byCost = isChosenUnitTarget(effect.target) && (minCost !== undefined || maxCost !== undefined)
  const rule = byCost ? { ...effect, filter: { ...effect.filter, minCost: undefined, maxCost: undefined } } : effect
  const plan = effectSelections(state, owner, id, [rule], undefined, undefined, true)
  if (!plan) return

  return plan.branches.flatMap(({ choice }) => {
    if (!choice) return []
    const unit = byCost && boardUnit(state, choice[1])
    if (unit && !matchesCard(battleCards(state).get(unit.cardId)!, { minCost, maxCost }, unit.concealedCost)) return []

    return [choice[1]]
  })
}

function canSummon(state: BattleState, owner: PlayerIndex, effect: CardEffect) {
  if (!effect.cardId) return false
  const side = effectOwner(owner, effect.side)
  const card = battleCards(state).get(effect.cardId)!
  const slot = designatedSlot(state, side, card.id)
  const open = unitPlacementSlots(state, state.players[side], card)

  if (effect.oncePerGameKey && state.players[owner].usedSummonKeys.includes(effect.oncePerGameKey)) return false
  if (!effect.bypassAdmission && !conditionsMet(state, side, card.admissionConditions)) return false

  return slot === undefined ? open.length > 0 : open.includes(slot)
}

// Reserve the source's slot and remove it from hand for the engine's eligibility queries.
// This does not execute the play, trigger auras or select a future target.
export function entryOptions(view: BattleState, owner: PlayerIndex, source: BattleCard, card: CardDefinition,
  slot: number, cost: number) {
  if (!card.effects.some(effect => effect.trigger === TRIGGER.ENTER)) return NO_ENTRY

  const own = view.players[owner]
  const players: [BattlePlayer, BattlePlayer] = [...view.players]
  const board = own.board.slice()
  const hand = own.hand.filter(entry => entry.instanceId !== source.instanceId)
  const { attack, health } = baseUnitStats(card, undefined, cardStatBonus(source))
  const state = { ...view, players }

  board[slot] = {
    cardId: card.id, instanceId: source.instanceId, attack, health, maxHealth: health, tags: card.tags,
    summonedTurn: view.turn, attacked: false, ...initialConcealment(card),
    ...(usesWholeBoard(card) ? { occupiesWholeBoard: true } : {}),
  }
  players[owner] = { ...own, board, hand, mana: own.mana - cost }

  const step = prepareReaction(state, { kind: RESOLUTION_STEP.TRIGGER, owner, source, trigger: TRIGGER.ENTER })
  const active = new Set<string>()
  const ids = new Set<number>()
  let toHand = false, toBoard = false

  for (const effect of step?.effects ?? []) {
    // Do not assume dependent results or pick a combination of targets.
    if (effect.resultRefs || effect.requiresTargetKey || effect.secondaryTarget || effect.selection) continue
    if (effect.type === EFFECT.SUMMON) {
      if (canSummon(state, owner, effect)) active.add(effect.type)
      continue
    }

    const choices = availableChoices(state, owner, source.instanceId, effect)
    if (!choices) continue
    if (isChosenTarget(effect.target)) {
      if (!choices.length) continue
      for (const id of choices) if (typeof id === 'number') ids.add(id)
    } else if (effect.target && !targetCandidates(state, owner, source.instanceId, effect.target, effect).length) continue

    active.add(effect.type)
    toHand ||= effect.to === CARD_ZONE.HAND
    toBoard ||= effect.to === CARD_ZONE.BOARD
  }

  const enemies = players[opponent(owner)].board.filter(unit => unit && ids.has(unit.instanceId))
  const allies = board.filter(unit => unit && ids.has(unit.instanceId))
  const cards = battleCards(view)
  const offered = [...own.exile, ...own.graveyard, ...hand].filter(entry => ids.has(entry.instanceId))

  return [
    ...TYPES.map(type => Number(active.has(type))), Number(toHand), Number(toBoard), enemies.length,
    Math.max(0, ...enemies.map(unit => unit!.attack)), Math.max(0, ...enemies.map(unit => unit!.health)),
    allies.length, offered.length, Math.max(0, ...offered.map(entry => cards.get(entry.cardId)!.cost)),
  ]
}
