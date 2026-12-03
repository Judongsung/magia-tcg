import { CARD_TYPES } from '../constants/cards/definition.ts'
import { PRESET_DECK_ID } from '../constants/decks.ts'
import { BATTLE_EVENT } from '../constants/battle/events.ts'
import { PLAYER_INDICES, BATTLE_ACTION } from '../constants/battle/rules.ts'
import { cardsById } from '../data/cards/index.ts'
import { decks } from '../data/decks/index.ts'
import { applyBattleAction, createBattle } from '../game/battle/index.ts'
import { placeUnit } from '../game/battle/board/board.ts'
import { refreshAuras } from '../game/battle/board/auras.ts'
import type { BattleState } from '../game/battle/types.ts'
import type { BattleDecks } from '../game/decks/definition.ts'

export const SAMPLE_DECKS: BattleDecks = [decks.find(deck => deck.id === PRESET_DECK_ID.EMPIRE)!, decks.find(deck => deck.id === PRESET_DECK_ID.SUWUME)!]

const TOME_SAMPLE_OPPONENT_HERO_ID = 'hero-joshua'
const principiaSampleDeck = decks.find(deck => deck.id === PRESET_DECK_ID.PRINCIPIA_AUTOMATA)!

export const TOME_SAMPLE_DECKS: BattleDecks = [
  SAMPLE_DECKS[0],
  { ...principiaSampleDeck, heroId: TOME_SAMPLE_OPPONENT_HERO_ID },
]

const TOME_SAMPLE_BOARD = [
  ['emp-bishin-master', 'emp-recruit'],
  ['principia-infi-forbidden-tome', 'principia-utility-drone'],
] as const
const TOME_SAMPLE_FIRST_SLOT = 2

export const SAMPLE_BATTLE_SEED = 44

export function openSampleBattle(pair: BattleDecks) {
  return finishSampleMulligan(createBattle(pair, { seed: SAMPLE_BATTLE_SEED, startingPlayer: 0, deferOpponentChoices: true }))
}

export function finishSampleMulligan(initial: BattleState) {
  let state = initial

  for (const owner of PLAYER_INDICES) state = applyBattleAction(state, owner, { type: BATTLE_ACTION.MULLIGAN, replace: [] })

  return state
}

export function createBattleSample(pair: BattleDecks) {
  const state = openSampleBattle(pair)

  state.turn = 9
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    const slots = owner === 0 ? [1, 2, 3] : [2, 3]
    const placed = new Set<string>()

    player.mana = player.maxMana = owner === 0 ? 5 : 4
    player.health = player.maxHealth - (owner === 0 ? 3 : 6)
    for (const slot of slots) {
      const index = player.deck.findIndex(entry => cardsById.get(entry.cardId)?.type === CARD_TYPES.UNIT && !placed.has(entry.cardId))

      if (index < 0) break

      const [entry] = player.deck.splice(index, 1)

      placeUnit(state, owner, slot, entry)
      player.board[slot]!.summonedTurn = state.turn - 2
      placed.add(entry.cardId)
    }
    player.graveyard.push(...player.deck.splice(0, owner === 0 ? 2 : 3))
    player.exile.push(...player.deck.splice(0, 1))
  }

  return finishBattleSample(state)
}

export function createTomeBattleSample(pair: BattleDecks) {
  const state = openSampleBattle(pair)

  for (const owner of PLAYER_INDICES) {
    TOME_SAMPLE_BOARD[owner].forEach((cardId, offset) => {
      const slot = TOME_SAMPLE_FIRST_SLOT + offset
      const entry = { cardId, instanceId: state.nextInstanceId++ }

      placeUnit(state, owner, slot, entry)
      state.players[owner].board[slot]!.summonedTurn = state.turn - 1
    })
  }

  return finishBattleSample(state)
}

export function finishBattleSample(state: BattleState) {
  refreshAuras(state)
  state.history = [{ kind: BATTLE_EVENT.SAMPLE, turn: state.turn, owner: state.active }]

  return state
}
