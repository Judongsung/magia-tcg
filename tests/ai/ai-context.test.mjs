import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { groupIndices, policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { DYNAMIC_VERSION, encodeCandidates, MANA_VERSION, POLICY_COLUMNS, POLICY_VERSION, STATIC_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { compileDecision, compilePolicy } from '../../scripts/ai-training/policy/strategy.ts'
import { pool, POOL } from '../../scripts/ai-training/policy/pool.ts'
import { valueEncoder } from '../../scripts/ai-training/selfplay/turn.ts'
import { LEAGUE, leagueOptions, pairingSeeds } from '../../scripts/ai-training/policy/league.ts'
import { selfAura } from '../../scripts/ai-training/policy/selfAura.ts'
import { battleCards } from '../../src/game/battle/cards/cardCatalog.ts'

test('정책 비교는 기존 기본값을 유지하고 대진마다 겹치지 않는 시드를 배정한다', () => {
  const model = 'test=package.json'
  const defaults = leagueOptions([model])
  assert.equal(defaults.firstSeed, LEAGUE.FIRST_SEED)
  assert.equal(defaults.seedsPerPair, 1)
  assert.equal(defaults.hellfire, false)
  assert.equal(leagueOptions(['--pilot', '--hellfire', model]).hellfire, true)
  assert.deepEqual(leagueOptions(['--analyze', 'baseline,test', model]).analyze, ['baseline', 'test'])
  for (const names of ['test,test', 'baseline,missing', 'test', '']) {
    assert.throws(() => leagueOptions(['--analyze', names, model]), /--analyze/)
  }
  const settings = leagueOptions(['--first-seed', '45001', '--seeds-per-pair', '3', model])
  assert.deepEqual(settings.models, defaults.models)
  const seeds = Array.from({ length: 60 }, (_, i) => pairingSeeds(settings.firstSeed, settings.seedsPerPair, i)).flat()
  assert.equal(seeds[0], 45001)
  assert.equal(new Set(seeds).size, 180)
  assert.throws(() => leagueOptions(['--seeds-per-pair', '0', model]), /Invalid seeds/)
  assert.throws(() => leagueOptions(['--first-seed', '0', model]), /Invalid first/)
  assert.throws(() => pairingSeeds(2 ** 32 - 1, 3, 1), /seed range/)
})

function fields(state, candidate, version = POLICY_VERSION) {
  const row = encodeCandidates(state, 0, [candidate], version)
  return Object.fromEntries(POLICY_COLUMNS.map((key, i) => [key, row[i]]))
}

test('선택한 대상에 따라 실행되는 효과만 읽고 이전 모델의 입력을 보존한다', () => {
  const state = scenario('krapadila-undying-ember')
  state.players[0].health -= 5
  const target = addUnit(state, 1, 'emp-guard')
  target.health = 2
  state.valueModifiers = [{ owner: 0, modifier: { side: 'friendly', value: 'effectDamage', amount: 1 } }]
  const before = structuredClone(state)
  const casts = policyActions(state, 0).candidates.filter(c => c.action.type === 'cast')
  assert.equal(casts.length, 2)
  const hit = casts.find(c => Object.values(c.action.choices).includes(target.instanceId))
  const heal = casts.find(c => c !== hit)
  const damage = fields(state, hit)
  const recovery = fields(state, heal)
  assert.deepEqual([damage.targetDamage, damage.unitKill, damage['active.createCard'], damage.chosenHeal], [2, 1, 1, 0])
  assert.deepEqual([recovery.targetDamage, recovery.unitKill, recovery['active.createCard'], recovery.chosenHeal], [0, 0, 0, 3])
  assert.equal(recovery.targetsOwnHero, 1)
  assert.equal(fields(state, hit, MANA_VERSION).targetDamage, 0)
  assert.equal(fields(state, heal, MANA_VERSION).chosenHeal, 0)
  assert.deepEqual(state, before)

  const afterHit = applyBattleAction(state, 0, hit.action)
  assert.equal(afterHit.players[1].board.filter(Boolean).length, 0)
  assert.equal(afterHit.players[0].hand.length, 1)
  const afterHeal = applyBattleAction(state, 0, heal.action)
  assert.equal(afterHeal.players[0].health, state.players[0].health + recovery.chosenHeal)
  assert.equal(afterHeal.players[0].hand.length, 0)
  target.tags.push('shield')
  assert.equal(fields(state, hit).unitKill, 0)
  assert.equal(fields(state, hit).targetDamage, 0)
})

test('대상별 피해를 읽어도 연결로 분산되는 피해를 확정 처치로 간주하지 않는다', () => {
  const state = scenario('krapadila-undying-ember')
  const target = addUnit(state, 1, 'emp-guard')
  const partner = addUnit(state, 1, 'emp-guard')
  target.health = 1
  target.links = [partner.instanceId]
  partner.links = [target.instanceId]
  const hit = policyActions(state, 0).candidates.find(c => c.action.type === 'cast'
    && Object.values(c.action.choices).includes(target.instanceId))
  const damage = fields(state, hit)
  assert.deepEqual([damage.targetDamage, damage.unitKill], [1, 0])

  const after = applyBattleAction(state, 0, hit.action)
  assert.equal(after.players[1].board[0].health, 1)
  assert.equal(after.players[1].board[1].health, partner.health - 1)
})

test('사용자 정의 카드의 대상 키와 분기 안의 조건을 읽으며 미결정 분기는 추정하지 않는다', () => {
  const spell = { id: 'test-branches', type: 'spell', tags: [], cost: 0,
    effects: [{ trigger: 'onPlay', type: 'branchByTargetKind', target: 'chosenEnemyUnitOrDamagedFriendlyHero', targetKey: 'recipient',
      branches: [
        { kind: 'unit', side: 'enemy', effects: [{ type: 'damage', target: 'branchTarget', amount: 4 }] },
        { kind: 'hero', side: 'friendly', effects: [{ type: 'heal', target: 'branchTarget', amount: 2 },
          { type: 'draw', amount: 2, conditions: [{ type: 'gameStat', stat: 'repairs', side: 'friendly', min: 1 }] }] },
      ] }] }
  const state = scenario(spell.id, undefined, [spell])
  const foe = addUnit(state, 1, 'emp-guard')
  state.players[0].health -= 3
  const cast = choices => fields(state, { action: { type: 'cast', instanceId: state.players[0].hand[0].instanceId, choices } })
  const face = policyActions(state, 0).candidates.find(c => c.action.choices?.recipient === 'friendlyHero')
  const hero = fields(state, face)
  assert.deepEqual([hero.chosenHeal, hero.targetsOwnHero, hero.chosenDraw, hero.targetDamage], [2, 1, 0, 0])
  const after = applyBattleAction(state, 0, face.action)
  assert.equal(after.players[0].health, state.players[0].health + 2)
  assert.equal(after.players[0].hand.length, 0)
  assert.equal(cast({ recipient: foe.instanceId }).targetDamage, 4)
  assert.equal(cast({})['active.damage'], 0)
})

test('소환할 하수인 자신이 포함되는 오라와 상대 단독 하수인 조건을 공개 정보로 읽는다', () => {
  for (const friendly of [0, 1]) for (const enemy of [0, 1, 2]) {
    const state = scenario('emp-haran')
    for (let i = 0; i < friendly; i++) addUnit(state, 0, 'emp-haran-page')
    for (let i = 0; i < enemy; i++) addUnit(state, 1, 'emp-haran-page')
    const before = structuredClone(state)
    const plays = policyActions(state, 0).candidates.filter(c => c.action.type === 'summon')
    assert.equal(plays.length, 6 - friendly)
    assert.equal(fields(state, plays[0], DYNAMIC_VERSION).attack, 1)
    for (const play of plays) {
      const row = fields(state, play)
      const unit = applyBattleAction(state, 0, play.action).players[0].board[play.action.slot]
      assert.equal(row.attack, unit.attack)
      assert.equal(row.health, unit.health)
      assert.equal(row['tag.taunt'], Number(unit.tags.includes('taunt')))
    }
    assert.deepEqual(state, before)
  }
})

test('소환 시 손패 조건에 본인을 세지 않고 다른 사본은 센다', () => {
  const state = scenario('emp-haran-page')
  const card = battleCards(state).get(state.players[0].hand[0].cardId)
  const bonus = filter => selfAura(state, 0, { ...card, auras: [{
    type: 'stat', target: 'self', attack: 2, conditions: [{ type: 'handCard', filter }],
  }] }).attack
  assert.equal(bonus({ cardId: card.id }), 0)
  state.players[0].hand.push({ cardId: card.id, instanceId: state.nextInstanceId++ })
  assert.equal(bonus({ cardId: card.id }), 2)
  state.players[0].hand.push({ cardId: 'emp-blade', instanceId: state.nextInstanceId++ })
  assert.equal(bonus({ cardId: 'emp-blade' }), 2)
})

test('장비 자체 강화와 장착 시 조건부 효과를 함께 읽고 기존 입력은 유지한다', () => {
  for (const id of ['emp-blade', 'emp-sheathed-momentum']) for (const count of [1, 2]) {
    const state = scenario(id)
    for (let i = 0; i < count; i++) addUnit(state, 0, 'emp-haran-page')
    const play = policyActions(state, 0).candidates.find(c => c.action.type === 'equip')
    const original = state.players[0].board[0]
    const row = fields(state, play)
    const unit = applyBattleAction(state, 0, play.action).players[0].board[0]
    assert.equal(fields(state, play, DYNAMIC_VERSION).chosenAttackBuff, 0)
    assert.equal(row.chosenAttackBuff, unit.attack - original.attack)
    assert.equal(row.chosenHealthBuff, unit.health - original.health)
    assert.equal(row['grant.rush'], Number(id === 'emp-blade'))
  }
})

test('장비의 사용 효과에서 선택한 기능을 장착 효과와 구분한다', () => {
  const state = scenario('principia-modular-frame')
  addUnit(state, 0, 'emp-haran-page')
  const plays = policyActions(state, 0).candidates.filter(c => c.action.type === 'equip')
  assert.equal(plays.length, 3)
  for (const play of plays) {
    const row = fields(state, play)
    const before = state.players[0].board[0]
    const after = applyBattleAction(state, 0, play.action).players[0].board[0]
    assert.equal(row.chosenAttackBuff, after.attack - before.attack)
    assert.equal(row.chosenHealthBuff, after.maxHealth - before.maxHealth)
  }
})

test('생명력 설정으로 잃은 양과 참조 대상 한 장을 광역 강화와 구분한다', () => {
  const state = scenario('emp-bone-shattering')
  addUnit(state, 0, 'emp-haran-retainer')
  addUnit(state, 0, 'emp-haran-page')
  const plays = policyActions(state, 0).candidates.filter(c => c.action.type === 'cast')
  assert.equal(plays.length, 2)
  for (const play of plays) {
    const row = fields(state, play)
    const next = applyBattleAction(state, 0, play.action)
    const attack = s => s.players[0].board.reduce((n, u) => n + (u?.attack ?? 0), 0)
    assert.equal(row.chosenAttackBuff, attack(next) - attack(state))
    assert.equal(row.area, 0)
  }
})

test('패 수를 참조하는 출전 피해를 식별하고 원본과 비공개 정보를 보존한다', () => {
  const state = scenario('krapadila-scale-priest')
  state.players[1].health = 3
  for (let i = 0; i < 4; i++) {
    state.players[0].hand.push({ cardId: 'krapadila-undying-ember', instanceId: state.nextInstanceId++ })
  }
  const original = structuredClone(state)
  const play = policyActions(state, 0).candidates.find(c => c.action.type === 'summon' && c.action.choices['effects/1'] === 'hero')
  assert.equal(fields(state, play, STATIC_VERSION).heroDamage, 0)
  const f = fields(state, play)
  assert.equal(f.heroDamage, 4)
  assert.equal(f.heroKill, 1)
  assert.deepEqual(state, original)
  assert.equal(applyBattleAction(state, 0, play.action).result.winner, 0)
})

test('선택한 손패 카드 수에 비례하는 주문은 실제로 선택한 카드의 수를 반영한다', () => {
  const state = scenario('krapadila-open-brazier')
  state.players[0].hand.push({ cardId: 'krapadila-undying-ember', instanceId: state.nextInstanceId++ })
  const casts = policyActions(state, 0).candidates.filter(c => c.action.type === 'cast' && Object.values(c.action.choices).includes('hero'))
  assert.equal(casts.length, 2)
  for (const c of casts) {
    const next = applyBattleAction(state, 0, c.action)
    assert.equal(fields(state, c).heroDamage, state.players[1].health - next.players[1].health)
  }
})

test('출처별 요약은 배치 수를 분리하고 순서를 바꿔도 같은 값을 유지한다', () => {
  const rows = [[1, 4], [3, 4], [5, 2]].map(row => Float32Array.from(row))
  const groups = groupIndices([1, 1, 2].map(instanceId => ({ action: { type: 'summon', instanceId } })))
  assert.deepEqual([...pool(rows, groups, POOL.SOURCE_MEAN)], [3.5, 3])
  assert.deepEqual([...pool(rows, groups, POOL.SOURCE_MAX)], [4, 3, 5, 4])
  assert.deepEqual(pool(rows.toReversed(), groups.toReversed(), POOL.SOURCE_MAX), pool(rows, groups, POOL.SOURCE_MAX))
})

function contextFixture() {
  const n = POLICY_COLUMNS.length

  return {
    columns: POLICY_COLUMNS, featureVersion: POLICY_VERSION, modelVersion: 1, clip: 8,
    mean: Array(n).fill(0), inverseStd: Array(n).fill(1),
    context: { method: POOL.MEAN, weights: [1, 0] },
    layers: [
      { inputs: n, outputs: 1, weights: POLICY_COLUMNS.map((_, i) => Number(i === 0)), bias: [0], activation: 'relu' },
      { inputs: 1, outputs: 2, weights: [1, 1], bias: [-5, 0], activation: 'relu' },
      { inputs: 2, outputs: 1, weights: [3, -1], bias: [0], activation: 'linear' },
    ],
  }
}

test('가치망은 상대 비공개 손패와 양쪽의 실제 덱 순서에 접근하지 않는다', () => {
  const state = scenario('emp-recruit')
  const encoder = valueEncoder(contextFixture())
  const original = encoder.features(state)
  assert.equal(original.length, encoder.columns.length)
  assert.ok(state.players[1].hand.length)

  for (const player of state.players) player.deck.reverse()
  for (const card of state.players[1].hand) card.cardId = 'emp-guard'
  assert.deepEqual(encoder.features(state), original)
  state.players[0].health--
  assert.notDeepEqual(encoder.features(state), original)
})

test('전체 후보 문맥이 순위를 바꾸며 다른 결정의 입력을 섞지 않는다', () => {
  const n = POLICY_COLUMNS.length
  const model = contextFixture()
  const score = compileDecision(model)
  const decide = values => {
    const rows = new Int8Array(n * values.length)
    values.forEach((v, i) => { rows[i * n] = v })

    return score(rows, values.map((_, i) => i))
  }
  const a = decide([1, 3, 0])
  const b = decide([1, 3, 8])
  assert.ok(a[0] > a[1] && b[0] < b[1])
  assert.deepEqual(a, decide([0, 3, 1]).reverse())
  assert.throws(() => compilePolicy(model), /all candidates/)
  assert.throws(() => compileDecision({ ...model, context: { ...model.context, weights: [0] } }), /vector/)
})
