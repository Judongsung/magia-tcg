import { isDeepStrictEqual } from 'node:util'
import { CHOICE_KIND } from '../../../../../src/constants/battle/input.ts'
import { BATTLE_ACTION as A, BATTLE_FIELD, HERO_TARGET } from '../../../../../src/constants/battle/rules.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../../../src/game/battle/types.ts'
import { sourceKey, type Candidate } from '../../../policy/actions.ts'

export const KIND = {
  PLACEMENT: 'placement', ATTACK_TARGET: 'attack-target', ATTACKER: 'attacker',
  EFFECT_TARGET: 'effect-target', OPTION: 'effect-option', MULTIPLE: 'multiple-choice',
  COMBINED: 'combined-choice', END: A.END_TURN, ATTACK_TIMING: 'attack-timing',
  MANA: A.MANA_TOKEN, POWER: A.POWER, CARD: 'card-selection',
} as const
export type Kind = typeof KIND[keyof typeof KIND]
const TAG = {
  SAME: 'same-source', OTHER: 'different-source', FACE: 'hero-attack', UNIT: 'unit-attack',
  FACE_OR_UNIT: 'hero-vs-unit', EMPTY: 'empty-deck',
} as const
export const STAGE = { EARLY: 'early', MIDDLE: 'middle', LATE: 'late' } as const
const EARLY_END = 4
const MIDDLE_END = 10

export function turnStage(turn: number) {
  return turn <= EARLY_END ? STAGE.EARLY : turn <= MIDDLE_END ? STAGE.MIDDLE : STAGE.LATE
}

function changesSlot(a: BattleAction, b: BattleAction) {
  return BATTLE_FIELD.SLOT in a && BATTLE_FIELD.SLOT in b && a.slot !== b.slot
}

function choices(action: BattleAction) {
  return BATTLE_FIELD.CHOICES in action ? action.choices ?? {} : {}
}

// Compare the two legal moves, never which one won or how the policy ranked them.
export function classify(left: Candidate, right: Candidate) {
  const a = left.action, b = right.action
  const same = sourceKey(a) === sourceKey(b)
  const tags = new Set<string>([a.type, b.type, same ? TAG.SAME : TAG.OTHER])
  const differences = new Set<Kind>()
  if (same && changesSlot(a, b)) differences.add(KIND.PLACEMENT)
  for (const { action, displays } of [left, right]) {
    if (action.type === A.ATTACK) tags.add(action.target === HERO_TARGET ? TAG.FACE : TAG.UNIT)
    for (const [key, display] of displays ?? []) {
      if (!display) continue
      tags.add(display.kind)
      if (display.multiple) tags.add(KIND.MULTIPLE)
      if (!same || choices(a)[key] === choices(b)[key]) continue
      if (display.multiple) differences.add(KIND.MULTIPLE)
      else if (display.kind === CHOICE_KIND.OPTION) differences.add(KIND.OPTION)
      else differences.add(KIND.EFFECT_TARGET)
    }
  }
  if (tags.has(TAG.FACE) && tags.has(TAG.UNIT)) tags.add(TAG.FACE_OR_UNIT)
  if (same && !isDeepStrictEqual(choices(a), choices(b)) && ![...differences].some(k => k !== KIND.PLACEMENT)) {
    differences.add(KIND.EFFECT_TARGET)
  }
  for (const key of differences) tags.add(key)

  function primary(): Kind {
    if (a.type === A.ATTACK && b.type === A.ATTACK) return same ? KIND.ATTACK_TARGET : KIND.ATTACKER
    if (same) {
      if (!differences.size) throw new Error('No distinguishable input within source')
      return differences.size === 1 ? [...differences][0] : KIND.COMBINED
    }
    if (tags.has(A.END_TURN)) return KIND.END
    if (tags.has(A.ATTACK)) return KIND.ATTACK_TIMING
    if (tags.has(A.MANA_TOKEN)) return KIND.MANA
    if (tags.has(A.POWER)) return KIND.POWER

    return KIND.CARD
  }

  return { kind: primary(), tags: [...tags].sort() }
}

export function describe(state: BattleState, owner: PlayerIndex, left: Candidate, right: Candidate) {
  const { kind, tags } = classify(left, right)
  const player = state.players[owner]
  const cards = new Set<string>()
  for (const { action } of [left, right]) {
    const card = action.type === A.ATTACK
      ? player.board.find(unit => unit?.instanceId === action.attackerId)
      : BATTLE_FIELD.INSTANCE_ID in action && player.hand.find(entry => entry.instanceId === action.instanceId)
    if (card) cards.add(card.cardId)
  }
  if (!player.deck.length) tags.push(TAG.EMPTY)
  tags.push(turnStage(state.turn))

  return { kind, tags: tags.sort(), cards: [...cards].sort(), hero: player.heroId, deck: player.deckId,
    strategy: player.strategyId ?? player.deckId }
}
