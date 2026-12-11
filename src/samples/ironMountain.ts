import { SAMPLE_SCENE } from '../constants/battle/samples.ts'
import { BATTLE_ACTION, PLAYER_INDEX } from '../constants/battle/rules.ts'
import { getChallenge } from '../catalog/challenges/index.ts'
import { applyBattleAction } from '../game/battle/index.ts'
import { placeUnit } from '../game/battle/board/board.ts'
import { prepareChallenge } from '../game/challenges/battle.ts'
import { finishTestBattle, finishTestMulligan, TEST_BATTLE_SEED, TEST_BATTLE_DECKS } from '../game/battle/setup/testBattle.ts'

export const ironMountainPreview = prepareChallenge(getChallenge(SAMPLE_SCENE.IRON_MOUNTAIN), TEST_BATTLE_DECKS[PLAYER_INDEX.PLAYER])

const SAMPLE_ATTACKERS = [
  { cardId: 'emp-bishin-master', slot: 1 },
  { cardId: 'emp-recruit', slot: 2 },
] as const
const SAMPLE_SPELL_ID = 'emp-volley'
const SAMPLE_MANA = 6

export function createIronMountainSample() {
  const initial = ironMountainPreview.createInitial({ seed: TEST_BATTLE_SEED })
  const opening = finishTestMulligan(initial)
  const state = opening.active === PLAYER_INDEX.OPPONENT
    ? applyBattleAction(opening, PLAYER_INDEX.OPPONENT, { type: BATTLE_ACTION.END_TURN }) : opening
  const player = state.players[PLAYER_INDEX.PLAYER]

  for (const { cardId, slot } of SAMPLE_ATTACKERS) {
    placeUnit(state, PLAYER_INDEX.PLAYER, slot, { cardId, instanceId: state.nextInstanceId++ })
    player.board[slot]!.summonedTurn = state.turn - 1
  }
  player.mana = player.maxMana = SAMPLE_MANA
  player.hand.push({ cardId: SAMPLE_SPELL_ID, instanceId: state.nextInstanceId++ })

  return finishTestBattle(state)
}
