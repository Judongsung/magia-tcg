import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards as cards } from '../../src/catalog/index.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { supportsCard } from '../../src/game/battle/resolution/effectPlan.ts'
import { usesWholeBoard } from '../../src/game/battle/board/board.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { STAT } from '../../src/constants/battle/stats.ts'
import { getGameText } from '../../src/locales/index.ts'
import { optionText } from '../../src/locales/battleText.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import { setCardCost } from '../../src/game/battle/effects/resources/setCardCost.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { plays } from '../helpers/actions.mjs'

test('영웅이 받은 피해 통계에 탈진의 실제 피해가 기록된다', () => {
  const state = scenario('bloodline-succession-rite')
  const [player] = state.players

  player.deck = []
  player.health = 2
  drawCards(state, 0, 2)

  assert.equal(player.stats[STAT.HERO_DAMAGE_TAKEN], 2)
})

test('대전 동안 비용을 올리는 보정은 기존 비용 고정 효과와 합산된다', () => {
  const state = scenario('bloodline-reinvitation')
  const [entry] = state.players[0].hand
  const card = cardsById.get(entry.cardId)

  setCardCost.apply({ state, owner: 0, effect: { cardId: card.id, operation: 'add', amount: 2 } })
  assert.equal(effectiveCardCost(entry, card, state, 0), card.cost + 2)

  setCardCost.apply({ state, owner: 0, effect: { cardId: card.id, amount: 1 } })
  assert.equal(effectiveCardCost(entry, card, state, 0), 3)
})

test('공수 전환의 번역 선택지 ID와 실제 효과 및 대상 ID가 일치한다', () => {
  const state = scenario('emp-stance-transition')
  const ally = addUnit(state, 0, 'emp-recruit')
  const card = cards.find(c => c.id === 'emp-stance-transition')
  const effect = card.effects[0]
  const copy = getGameText().cards[card.id]
  const actions = plays(state)

  assert.equal(actions.length, 2)

  for (const action of actions) {
    const mode = action.choices[effect.choiceId]
    const option = optionText(copy, effect, mode)
    const after = applyBattleAction(state, 0, action)
    const unit = after.players[0].board[0]

    assert.equal(action.choices.stanceTarget, ally.instanceId)
    assert.equal(option.name, mode === 'attack' ? '공격 태세' : '방어 태세')
    assert.deepEqual([unit.attack, unit.health], mode === 'attack' ? [3, 2] : [1, 5])
    assert.equal(after.players[0].graveyard.at(-1).cardId, card.id)
  }

  const forged = { ...actions[0], choices: { ...actions[0].choices, stanceTarget: -1 } }

  assert.throws(() => applyBattleAction(state, 0, forged), /Illegal battle action/)
  assert.equal(state.players[0].mana, 10)
})

test('필수 대상이 없는 주문과 대상을 생략할 수 있는 하수인 출전', () => {
  const spell = scenario('neutral-missile')
  const minion = scenario('emp-general')

  addUnit(spell, 1, 'emp-guard', ['stealth'])
  addUnit(spell, 1, 'emp-guard', ['immune'])
  assert.deepEqual(plays(spell), [])
  assert.ok(applyBattleAction(minion, 0, plays(minion)[0]).players[0].board[0])

  const victim = addUnit(spell, 1, 'emp-recruit')
  const [action] = plays(spell)
  const after = applyBattleAction(spell, 0, action)

  assert.equal(after.players[1].graveyard.at(-1).instanceId, victim.instanceId)
})

test('효과 배열 순서와 중간 승패 판정으로 후속 드로우가 결정된다', () => {
  const state = scenario('bloodline-blood-oath')
  const [action] = plays(state)
  const after = applyBattleAction(state, 0, action)

  assert.equal(after.players[0].health, 27)
  assert.equal(after.players[0].hand.length, 2)
  state.players[0].health = 3

  const lethal = applyBattleAction(state, 0, action)

  assert.equal(lethal.result.winner, 1)
  assert.equal(lethal.players[0].deck.length, state.players[0].deck.length)
})

test('등장 피해와 전투 사망으로 유발된 드로우 및 탈진', () => {
  const state = scenario('emp-emperor-arcane')
  const defender = addUnit(state, 1, 'tower-archive-golem')

  defender.health = 2
  state.players[1].deck = []

  const summoned = applyBattleAction(state, 0, plays(state)[0])
  const attack = legalBattleActions(summoned, 0).find(a => a.type === 'attack' && a.target === defender.instanceId)
  const after = applyBattleAction(summoned, 0, attack)

  assert.equal(summoned.players[1].board[0].health, 1)
  assert.equal(after.players[1].fatigue, 1)
  assert.equal(after.players[1].health, 29)
})

test('모든 카드의 합법 행동을 끝까지 적용하며, 입장 조건과 대상 조건을 검사한다', () => {
  for (const card of cards) {
    assert.ok(getGameText().cards[card.id]?.name)
    assert.ok(supportsCard(card), card.id)

    const state = scenario(card.id)
    const player = state.players[0]
    const source = player.hand[0]
    const entry = cardId => ({ cardId, instanceId: state.nextInstanceId++ })

    Object.assign(player.stats, { heroPowerUses: 1, spellsPlayed: 6, unitsDestroyed: 3, associationCardsPlayed: 5, heroHealingDone: 16 })
    player.summonedByCard['krapadila-dragon-god'] = 1
    player.statuses.technologyProgress = { stacks: 3, duration: null, applier: 0, sourceId: source.instanceId }
    player.graveyard.push(...[
      'emp-recruit', 'emp-haran', 'bloodline-natalia', 'bloodline-rose-familiar',
      'principia-engineer-heart-rose', 'principia-mana-absorber',
    ].map(entry))
    player.exile.push(entry('emp-recruit'))
    player.deck.push(entry('principia-engineer-heart-code'))
    player.hand.push(entry('krapadila-undying-ember'), entry('krapadila-undying-ember'), entry('krapadila-undying-ember'))
    player.hand.push(entry('krapadila-open-brazier'))

    const needsBloodlineOffering = card.effects.some(effect => effect.type === 'sacrificeUnit'
      && effect.target === 'chosenFriendlyUnit' && effect.filter?.tag === 'bloodline')
    const hostId = card.equip?.filter?.cardId ?? (needsBloodlineOffering ? 'bloodline-rose-familiar' : 'principia-engineer-heart-code')
    const host = addUnit(state, 0, hostId, cards.find(c => c.id === hostId).tags)
    const enemy = addUnit(state, 1, 'emp-guard')

    host.health = Math.max(1, host.health - 1)
    host.equipment = [entry('neutral-kingless-crown')]
    enemy.equipment = [entry('neutral-kingless-crown')]
    if (card.id === 'seria-unravel') {
      host.links = [enemy.instanceId]
      enemy.links = [host.instanceId]
    }
    for (const unit of [host, enemy]) unit.statuses = { poison: { stacks: 1, duration: 2, applier: 0, sourceId: source.instanceId } }
    if (card.id === 'emp-moonlit-final-duel') player.project = { ...entry('emp-haran-hellscape'), progress: 0, baseline: 0, completed: false }
    if (usesWholeBoard(card)) player.board.fill(null)
    if (card.cost > player.mana) source.costAdjustment = player.mana - card.cost

    const actions = legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)

    assert.ok(actions.length, card.id)
    for (const action of actions) {
      let next = applyBattleAction(state, 0, action)
      let decisions = 0

      while (next.pendingChoice || next.pendingSummon) {
        assert.ok(++decisions <= 20, card.id)

        const [choice] = legalBattleActions(next, 0)

        assert.ok(choice, card.id)
        next = applyBattleAction(next, 0, choice)
      }
      assert.ok(next.result || next.players.every(side => side.board.every(unit => !unit || unit.health > 0)), card.id)
    }
  }

  const state = scenario('association-enforcement-officer')

  assert.deepEqual(plays(state), [])
  state.players[0].stats.unitsDestroyed = 1
  assert.ok(plays(state).length)
})
