import { BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { BATTLE_END_REASON, BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { TRIGGER } from '../../../constants/cards/effects.ts'
import { loseHeroHealth, preventHeroDamage } from '../combat/damage.ts'
import { cloneBattleState } from '../copyPreviewState.ts'
import { cardSubject, heroSubject, recordBattleEvent } from '../history.ts'
import { queueTrigger } from '../resolution/events.ts'
import { checkHeroDefeats } from '../result.ts'
import type { BattleState, CaptureBattleCheckpoint, EffectResult, PlayerIndex } from '../types.ts'

export function drawCards(state: BattleState, owner: PlayerIndex, count: number, result?: EffectResult, capture?: CaptureBattleCheckpoint) {
  const player = state.players[owner]
  const initialFatigue = player.fatigue

  for (let i = 0; i < count; i++) {
    const drawn = player.deck.at(-1)

    if (drawn) {
      const destination = player.hand.length < BATTLE_RULES.HAND_LIMIT ? player.hand : player.graveyard
      const kind = destination === player.hand ? BATTLE_EVENT.DRAW : BATTLE_EVENT.BURN

      // Present any preceding actions before showing a new card in the hand.
      if (capture && kind === BATTLE_EVENT.DRAW && state.history.at(-1)?.kind !== BATTLE_EVENT.DRAW) capture(cloneBattleState(state))

      player.deck.pop()
      destination.push(drawn)
      if (result) (result.draws ??= []).push({ kind, owner, instanceId: drawn.instanceId, cardId: drawn.cardId })

      const visible = owner === 0 || destination === player.graveyard || state.players[0].opponentHandRevealed

      recordBattleEvent(state, owner, { kind },
        visible ? { targets: [cardSubject(owner, drawn)] } : {})
      if (kind === BATTLE_EVENT.DRAW) {
        queueTrigger(state, owner, drawn, TRIGGER.DRAW)
        capture?.(cloneBattleState(state), drawn.instanceId)
      }
      continue
    }
    if (result) (result.draws ??= []).push({ kind: BATTLE_EVENT.FATIGUE, owner })
    player.fatigue += BATTLE_RULES.FATIGUE_GROWTH
    if (preventHeroDamage(state, owner, player.fatigue)) continue

    recordBattleEvent(state, owner, { kind: BATTLE_EVENT.FATIGUE, amount: player.fatigue }, { targets: [heroSubject(state, owner)] })
    loseHeroHealth(player, player.fatigue)
  }

  if (player.fatigue > initialFatigue) checkHeroDefeats(state, BATTLE_END_REASON.FATIGUE)
}
