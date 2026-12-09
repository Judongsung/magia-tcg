import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_ACTION, BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { CARD_TYPES } from '../../src/constants/cards/definition.ts'
import { EFFECT, EFFECT_TARGET, TRIGGER } from '../../src/constants/cards/effects.ts'
import { createHeroDraft, heroDefinition } from '../../src/data/workshop/heroDraft.ts'
import { createAbility } from '../../src/data/workshop/effects/abilities.ts'
import { cardsById } from '../../src/data/cards/index.ts'
import { registerTestHero } from '../../src/data/heroes/index.ts'
import { createBattle, applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { TEST_BATTLE_DECKS } from '../../src/game/battle/setup/testBattle.ts'

test('양쪽 제작 영웅의 지속 효과는 소유자의 턴에만 발동하며 사용 능력과 비용을 공유하지 않는다', () => {
  const active = { ...createAbility.triggered('active'), rule: { trigger: TRIGGER.PLAY, type: EFFECT.DAMAGE, target: EFFECT_TARGET.ENEMY_HERO, amount: 3 } }
  const passive = { id: 'end', kind: 'continuous', rule: { trigger: TRIGGER.TURN_END, type: EFFECT.DAMAGE, target: EFFECT_TARGET.ENEMY_HERO, amount: 2 } }
  const discount = createAbility.continuous('discount')
  const units = TEST_BATTLE_DECKS.map((deck, index) => heroDefinition({ ...createHeroDraft(), faction: deck.faction, cost: 1,
    abilities: index ? [passive] : [active, passive, discount] }))
  const cleanup = units.map(registerTestHero)

  try {
    const decks = TEST_BATTLE_DECKS.map((deck, index) => ({ ...deck, heroId: units[index].id }))
    let state = createBattle(decks, { seed: 44, startingPlayer: 0 })

    for (const owner of [0, 1]) state = applyBattleAction(state, owner, { type: BATTLE_ACTION.MULLIGAN, replace: [] })

    const spell = [...cardsById.values()].find(card => card.type === CARD_TYPES.SPELL && card.cost > 0)
    const entry = { cardId: spell.id, instanceId: 10000 }

    assert.equal(effectiveCardCost(entry, spell, state, 0), spell.cost - 1)
    assert.equal(effectiveCardCost(entry, spell, state, 1), spell.cost)
    const use = legalBattleActions(state, 0).find(action => action.type === BATTLE_ACTION.POWER)

    assert.ok(use)
    state = applyBattleAction(state, 0, use)
    assert.equal(state.players[1].health, BATTLE_RULES.HERO_HEALTH - 3)
    assert.equal(state.players[0].mana, 0)
    state = applyBattleAction(state, 0, { type: BATTLE_ACTION.END_TURN })
    assert.equal(state.players[1].health, BATTLE_RULES.HERO_HEALTH - 5)
    assert.ok(!legalBattleActions(state, 1).some(action => action.type === BATTLE_ACTION.POWER))
    state = applyBattleAction(state, 1, { type: BATTLE_ACTION.END_TURN })
    assert.equal(state.players[0].health, BATTLE_RULES.HERO_HEALTH - 2)
  } finally {
    cleanup.forEach(release => release())
  }
})
