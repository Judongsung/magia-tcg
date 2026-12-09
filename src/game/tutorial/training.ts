import { PRESET_DECK_ID } from '../../constants/decks.ts'
import { BATTLE_ACTION, BATTLE_PHASE, HERO_TARGET, BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { TUTORIAL_WIN_ACTION } from '../../constants/tutorial.ts'
import { decks } from '../../data/decks/index.ts'
import type { TutorialChapter, TutorialStep } from '../../data/tutorial/chapters.ts'
import { placeUnit } from '../battle/board/board.ts'
import { createBattle } from '../battle/setup/setup.ts'
import { battleActionGroups, type BattleActionGroup } from '../battle/actions.ts'
import { requireChoiceValue } from '../battle/resolution/choicePlan.ts'
import type { BattleAction, BattleState } from '../battle/types.ts'
import type { BattleDecks } from '../decks/definition.ts'

const SEED_BASE = 61000
export const TRAINING_DECKS: BattleDecks = [decks.find(deck => deck.id === PRESET_DECK_ID.TOWER)!, decks.find(deck => deck.id === PRESET_DECK_ID.EMPIRE)!]

export function createTrainingBattle(chapter: TutorialChapter) {
  const state = createBattle(TRAINING_DECKS, { seed: SEED_BASE + chapter.number, startingPlayer: 1 })
  const [player, enemy] = state.players

  state.phase = BATTLE_PHASE.PLAYING
  state.active = 0
  state.turn = chapter.number
  for (const side of state.players) {
    side.deck = []
    side.hand = []
    side.mulliganDone = true
  }
  player.mana = player.maxMana = chapter.mana
  enemy.health = chapter.enemyHealth ?? enemy.maxHealth
  player.hand = chapter.hand.map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))

  for (const { owner, slot, cardId, health } of chapter.units) {
    placeUnit(state, owner, slot, { cardId, instanceId: state.nextInstanceId++ }, undefined, false)

    const unit = state.players[owner].board[slot]!

    if (owner === 0) unit.summonedTurn = state.turn - 1
    if (health !== undefined) unit.health = unit.maxHealth = health
  }

  return state
}

function matchesTrainingSource(state: BattleState, step: TutorialStep, action: BattleAction) {
  if (step.action === TUTORIAL_WIN_ACTION || step.action === BATTLE_ACTION.ATTACK) {
    return action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET
  }
  if (action.type !== step.action) return false
  if (!(BATTLE_FIELD.CARD_ID in step)) return true
  if (!(BATTLE_FIELD.INSTANCE_ID in action)) return false

  const card = state.players[0].hand.find(entry => entry.instanceId === action.instanceId)

  return card?.cardId === step.cardId
}

export function matchesTrainingStep(state: BattleState, step: TutorialStep, action: BattleAction) {
  if (!matchesTrainingSource(state, step, action)) return false
  if (!(BATTLE_FIELD.CARD_ID in step) || step.targetOwner === undefined) return true

  const board = state.players[step.targetOwner].board
  const targets = BATTLE_FIELD.CHOICES in action ? Object.values(action.choices ?? {}) : []

  return targets.some(id => board.some(unit => unit?.instanceId === id))
}

export function* trainingActionGroups(state: BattleState, step: TutorialStep): Generator<BattleActionGroup> {
  const targets = BATTLE_FIELD.CARD_ID in step && step.targetOwner !== undefined
    ? new Set(state.players[step.targetOwner].board.flatMap(unit => unit ? [unit.instanceId] : [])) : undefined

  for (const group of battleActionGroups(state, 0, action => matchesTrainingSource(state, step, action))) {
    const choices = targets ? requireChoiceValue(group.choices, targets) : group.choices

    if (choices && group.actions.length) yield { ...group, choices }
  }
}
