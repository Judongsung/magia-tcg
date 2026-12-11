import { PLAYER_INDEX, PLAYER_INDICES } from '../constants/battle/rules.ts'
import { PRESET_DECK_ID } from '../constants/decks.ts'
import { decks } from '../catalog/decks/index.ts'
import { placeUnit } from '../game/battle/board/board.ts'
import { finishTestBattle, openTestBattle, TEST_BATTLE_DECKS } from '../game/battle/setup/testBattle.ts'
import type { BattleDecks } from '../game/decks/definition.ts'

const TOME_SAMPLE_OPPONENT_HERO_ID = 'hero-joshua'
const TOME_SAMPLE_BOARD = [
  ['emp-bishin-master', 'emp-recruit'],
  ['principia-infi-forbidden-tome', 'principia-utility-drone'],
] as const
const TOME_SAMPLE_FIRST_SLOT = 2

const principiaSampleDeck = decks.find(deck => deck.id === PRESET_DECK_ID.PRINCIPIA_AUTOMATA)!

export const TOME_SAMPLE_DECKS: BattleDecks = [
  TEST_BATTLE_DECKS[PLAYER_INDEX.PLAYER],
  { ...principiaSampleDeck, heroId: TOME_SAMPLE_OPPONENT_HERO_ID },
]

export function createTomeBattleSample(pair: BattleDecks) {
  const state = openTestBattle(pair)

  for (const owner of PLAYER_INDICES) {
    TOME_SAMPLE_BOARD[owner].forEach((cardId, offset) => {
      const slot = TOME_SAMPLE_FIRST_SLOT + offset
      const entry = { cardId, instanceId: state.nextInstanceId++ }

      placeUnit(state, owner, slot, entry)
      state.players[owner].board[slot]!.summonedTurn = state.turn - 1
    })
  }

  return finishTestBattle(state)
}
