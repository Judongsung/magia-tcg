import assert from 'node:assert/strict'
import test from 'node:test'
import { soundForEvent } from '../../src/audio/battleSounds.ts'
import { renderCue } from '../../src/audio/soundCues.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { battleCards } from '../../src/game/battle/cards/cardCatalog.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

test('공격은 실제 공격력의 소리로 시작하고 보호막은 일반 피격음을 대체한다', () => {
  const state = scenario('emp-recruit')
  const attacker = addUnit(state, 0, 'emp-recruit')
  const defender = addUnit(state, 1, 'emp-recruit', ['shield'])

  attacker.attack = 8

  const next = applyBattleAction(state, 0, { type: 'attack', attackerId: attacker.instanceId, target: defender.instanceId })
  const cues = next.history.slice(state.history.length).map(event => soundForEvent(event)).filter(Boolean)

  assert.deepEqual(cues.slice(0, 2), [{ name: 'attack', amount: 8 }, { name: 'shield', amount: 8 }])
  assert.equal(cues.filter(cue => cue.name === 'damage').length, 1)
})

test('중독 피해와 금단마도는 각각의 전용 효과음으로 한 번 재생한다', () => {
  assert.deepEqual(soundForEvent({ kind: 'heroDamage', amount: 1, poison: true }), { name: 'poison' })
  assert.deepEqual(soundForEvent({ kind: 'play', cardId: 'tower-forbidden-black-flame' }), { name: 'forbidden' })
})

test('제작 카드 사용음은 같은 ID여도 현재 전투의 카드 종류를 따른다', () => {
  const id = 'test-workshop-sound'
  const card = { id, cost: 0, faction: 'neutral', tags: [], effects: [] }
  const unit = scenario(id, undefined, [{ ...card, type: 'unit', attack: 1, health: 1 }])
  const spell = scenario(id, undefined, [{ ...card, type: 'spell' }])
  const event = { kind: 'play', cardId: id }

  assert.equal(soundForEvent(event, battleCards(unit)), undefined)
  assert.deepEqual(soundForEvent(event, battleCards(spell)), { name: 'spell' })
})

test('공격과 피격의 다섯 강도는 서로 다른 음높이로 합성된다', () => {
  for (const [name, expected] of [['attack', [240, 180, 150, 122, 105]], ['damage', [230, 190, 150, 118, 96]]]) {
    const frequencies = [2, 4, 6, 9, 10].map(amount => {
      const tones = []

      renderCue({ tone: layer => tones.push(layer), noise() {}, chord() {} }, { name, amount })

      return tones[0].frequency
    })

    assert.deepEqual(frequencies, expected)
  }
})
