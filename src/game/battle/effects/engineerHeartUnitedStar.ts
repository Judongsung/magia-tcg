import { COMBAT_TAGS } from '../../../constants/battle.ts'
import { HEART, MECHANICS } from '../../../constants/battleMechanics.ts'
import { TRIGGER } from '../../../constants/effects.ts'
import { buffUnit, designatedSlot, grantTag } from '../auras.ts'
import { emptySlots, placeUnit } from '../board.ts'
import { dealDamage, healHero } from '../damage.ts'
import { queueTrigger } from '../events.ts'
import { randomIndex } from '../random.ts'
import { drawCards, opponent } from '../setup.ts'
import { effectDecision } from './decision.ts'
import type { EffectHandler } from './types.ts'

export const engineerHeartUnitedStar: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, source } = context
    const player = state.players[owner]
    const slot = player.board.findIndex(unit => unit?.instanceId === source.instanceId)
    const enemies = state.players[opponent(owner)].board.filter(unit => unit !== null)

    if (slot < 0) return

    const position = owner === 0 ? slot + 1 : player.board.length - slot

    switch (position) {
      case 1: {
        const placed: number[] = []

        for (let i = 0; i < MECHANICS.starSummons; i++) {
          const slots = emptySlots(player)
          const candidates = player.deck.filter(card => slots.includes(designatedSlot(state, owner, card.cardId) ?? -1))

          if (!candidates.length) break

          const entry = candidates[randomIndex(state, candidates.length)]
          const target = designatedSlot(state, owner, entry.cardId)!

          player.deck.splice(player.deck.indexOf(entry), 1)
          placeUnit(state, owner, target, { cardId: entry.cardId, instanceId: entry.instanceId })
          placed.push(target)
        }
        for (const target of placed.sort((a, b) => a - b)) queueTrigger(state, owner, player.board[target]!, TRIGGER.ENTER)
        break
      }
      case 2: {
        const id = effectDecision(context, context.path + '/enemy', enemies.map(unit => unit.instanceId))

        if (id !== undefined) dealDamage(state, owner, source.instanceId, id, MECHANICS.starDamage)
        break
      }
      case 3:
        for (const unit of player.board) if (unit) grantTag(unit, COMBAT_TAGS.SHIELD)
        healHero(state, owner, MECHANICS.starHealing)
        break
      case 4:
        for (const enemy of enemies) dealDamage(state, owner, source.instanceId, enemy.instanceId, MECHANICS.starAreaDamage, 'effect', false)
        break
      case 5:
        drawCards(state, owner, MECHANICS.starDraw)
        break
      case 6:
        for (const unit of player.board) {
          if (!unit?.tags.includes(HEART.TAG)) continue

          buffUnit(unit, MECHANICS.heartBuff, MECHANICS.heartBuff)
          if (unit.attacked) {
            unit.attacked = false
            unit.attackReady = true
          }
        }
        grantTag(player.board[slot]!, COMBAT_TAGS.CHARGE)
        break
    }
  },
}
