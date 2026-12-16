import { BATTLE_ACTION, BATTLE_RULES } from '../../../src/constants/battle/rules.ts'
import { CARD_ZONE, EFFECT, EFFECT_TARGET, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { summonCapacity } from '../../../src/game/battle/board/board.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { effectOwner } from '../../../src/game/battle/players.ts'
import { conditionsMet } from '../../../src/game/battle/resolution/conditions.ts'
import { statBuffGain } from '../../../src/game/battle/values.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { CardDefinition, CardEffect } from '../../../src/game/cards/definition.ts'

const REWARDS = ['return', 'summon', 'create', 'buffAttack', 'buffHealth']
export const OUTCOME_COLUMNS = [
  'manaAfterEffects', 'spentMana', 'randomTags', 'tagPoolSize', 'discarded', 'temporaryGains',
  ...REWARDS.map(key => 'discard.' + key), ...REWARDS.map(key => 'expiry.' + key),
  'discard.totalAttack', 'discard.totalHealth',
]

function rewards() {
  return { returned: 0, summon: 0, create: 0, attack: 0, health: 0 }
}

function values(row: ReturnType<typeof rewards>) {
  return [row.returned, row.summon, row.create, row.attack, row.health]
}

// Static estimates for the chosen plan only. Scheduled discards are potential rewards
// if the cards remain in hand, not immediate summons or mana.
export function choiceOutcomes(state: BattleState, owner: PlayerIndex, action: BattleAction, cost: number, leavesHand: boolean) {
  const own = state.players[owner]
  const cards = battleCards(state)
  const summoned = Number(action.type === BATTLE_ACTION.SUMMON)
  const space = Math.max(0, summonCapacity(state, own) - summoned)
  const units = own.board.filter(Boolean).length + summoned
  const now = rewards()
  const later = rewards()
  let room = BATTLE_RULES.HAND_LIMIT - own.hand.length + Number(leavesHand)
  let mana = own.mana - cost
  let spent = 0, randomTags = 0, poolSize = 0, discarded = 0, temporary = 0

  function reward(card: CardDefinition, row: ReturnType<typeof rewards>, copies = 1) {
    for (const effect of card.effects) {
      if (effect.trigger !== TRIGGER.DISCARD || effectOwner(owner, effect.side) !== owner ||
          !conditionsMet(state, owner, effect.conditions) || effect.resultRefs) continue
      const amount = (effect.amount ?? 1) * copies
      if (effect.type === EFFECT.MOVE_CARD && effect.target === EFFECT_TARGET.SELF_CARD) {
        if (effect.to === CARD_ZONE.HAND) row.returned += copies
        if (effect.to === CARD_ZONE.BOARD) row.summon += copies
      }
      if (effect.type === EFFECT.SUMMON) row.summon += amount
      if (effect.type === EFFECT.CREATE_CARD && effect.zone === CARD_ZONE.HAND) row.create += amount
      if (effect.type === EFFECT.BUFF && effect.target === EFFECT_TARGET.FRIENDLY_UNITS) {
        const bonus = statBuffGain(state, owner, effect.attack ?? 0, effect.health ?? 0)
        row.attack += bonus.attack * copies
        row.health += bonus.health * copies
      }
    }
  }

  function observe(effect: CardEffect, selected: (number | string)[]) {
    const amount = effect.amount ?? 1
    if (effect.type === EFFECT.CHANGE_MANA) mana = Math.max(0, Math.min(BATTLE_RULES.MANA_LIMIT, mana + amount))
    if (effect.type === EFFECT.SPEND_ALL_MANA) {
      spent += mana
      mana = 0
    }
    if (effect.type === EFFECT.GRANT_RANDOM_TAGS) {
      const available = new Set(effect.tagPool).size
      poolSize += available
      randomTags += Math.min(available, amount)
    }
    if (effect.type === EFFECT.MOVE_CARD && effect.target === EFFECT_TARGET.CHOSEN_HAND_CARD && effect.to === CARD_ZONE.GRAVEYARD) {
      for (const entry of own.hand) {
        if (!selected.includes(entry.instanceId)) continue
        discarded++
        room++
        reward(cards.get(entry.cardId)!, now)
      }
    }
    if (effectOwner(owner, effect.side) !== owner) return
    if (effect.type === EFFECT.MOVE_CARD && effect.to === CARD_ZONE.HAND) {
      for (const id of selected) {
        const entry = own.graveyard.find(c => c.instanceId === id) ?? own.exile.find(c => c.instanceId === id)
        if (!entry || room <= 0) continue
        room--
        if (effect.discardAtTurnEnd) {
          temporary++
          reward(cards.get(entry.cardId)!, later)
        }
      }
    }
    if (effect.type === EFFECT.CREATE_CARD && effect.zone === CARD_ZONE.HAND) {
      const added = Math.min(room, amount)
      room -= added
      if (effect.discardAtTurnEnd && added > 0) {
        temporary += added
        reward(cards.get(effect.cardId!)!, later, added)
      }
    }
    if (effect.type === EFFECT.DRAW) room = Math.max(0, room - amount)
  }

  function signals() {
    now.summon = Math.min(now.summon, space)
    later.summon = Math.min(later.summon, space - now.summon)
    const targets = units + now.summon

    return [mana, spent, randomTags, poolSize, discarded, temporary, ...values(now), ...values(later),
      now.attack * targets, now.health * targets]
  }

  return { observe, signals, get mana() { return mana } }
}
