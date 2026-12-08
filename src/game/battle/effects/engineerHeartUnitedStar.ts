import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import { designatedSlot, boardPosition } from '../board/positions.ts'
import { opponent } from '../players.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { HEART, MECHANICS } from '../../../constants/battle/mechanics.ts'
import { TRIGGER, CHOICE_SUFFIX } from '../../../constants/cards/effects.ts'
import { applyStatBuff, grantTag } from '../board/auras.ts'
import { emptySlots, placeUnit } from '../board/board.ts'
import { dealAreaDamage, dealDamage, healHero } from '../combat/damage.ts'
import { queueTrigger } from '../resolution/events.ts'
import { randomIndex } from '../random.ts'
import { drawCards } from '../turn/drawCards.ts'
import { effectDecision } from './decision.ts'
import type { EffectContext, EffectHandler } from './types.ts'

type SlotEffect = (context: EffectContext, slot: number) => void

const SLOT_EFFECTS: Partial<Record<number, SlotEffect>> = {
  [MECHANICS.STAR_SLOTS.SUMMON]({ state, owner }) {
    const player = state.players[owner]
    const placed: number[] = []

    for (let i = 0; i < MECHANICS.STAR_SUMMONS; i++) {
      const slots = emptySlots(state, player)
      const candidates = player.deck.filter(card => slots.includes(designatedSlot(state, owner, card.cardId) ?? -1))

      if (!candidates.length) break

      const entry = candidates[randomIndex(state, candidates.length)]
      const target = designatedSlot(state, owner, entry.cardId)!

      player.deck.splice(player.deck.indexOf(entry), 1)
      placeUnit(state, owner, target, { cardId: entry.cardId, instanceId: entry.instanceId })
      placed.push(target)
    }
    for (const target of placed.sort((a, b) => a - b)) queueTrigger(state, owner, player.board[target]!, TRIGGER.ENTER)
  },
  [MECHANICS.STAR_SLOTS.DAMAGE](context) {
    const { state, owner, source } = context
    const enemies = state.players[opponent(owner)].board.filter(unit => unit !== null)

    const id = effectDecision(context, context.path + CHOICE_SUFFIX.ENEMY, enemies.map(unit => unit.instanceId), CHOICE_KIND.TARGET)

    if (id !== undefined) dealDamage(state, owner, source.instanceId, id, MECHANICS.STAR_DAMAGE)
  },
  [MECHANICS.STAR_SLOTS.PROTECT]({ state, owner }) {
    const player = state.players[owner]

    for (const unit of player.board) if (unit) grantTag(unit, COMBAT_TAGS.SHIELD)
    healHero(state, owner, MECHANICS.STAR_HEALING)
  },
  [MECHANICS.STAR_SLOTS.AREA_DAMAGE]({ state, owner, source }) {
    const enemies = state.players[opponent(owner)].board.filter(unit => unit !== null)

    for (const enemy of enemies) dealAreaDamage(state, owner, source.instanceId, enemy.instanceId, MECHANICS.STAR_AREA_DAMAGE)
  },
  [MECHANICS.STAR_SLOTS.DRAW]({ state, owner }) {
    drawCards(state, owner, MECHANICS.STAR_DRAW)
  },
  [MECHANICS.STAR_SLOTS.RALLY]({ state, owner }, slot) {
    const player = state.players[owner]

    for (const unit of player.board) {
      if (!unit?.tags.includes(HEART.TAG)) continue

      applyStatBuff(state, owner, unit, MECHANICS.HEART_BUFF, MECHANICS.HEART_BUFF)
      if (unit.attacked) {
        unit.attacked = false
        unit.attackReady = true
      }
    }
    grantTag(player.board[slot]!, COMBAT_TAGS.CHARGE)
  },
}

export const engineerHeartUnitedStar: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, source } = context
    const board = state.players[owner].board
    const slot = board.findIndex(unit => unit?.instanceId === source.instanceId)

    if (slot < 0) return

    const position = boardPosition(owner, slot, board.length)

    SLOT_EFFECTS[position]?.(context, slot)
  },
}
