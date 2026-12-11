import assert from 'node:assert/strict'
import test from 'node:test'
import { ADVENTURE_STEP, ENCOUNTER_STAGE, REST_OFFER_COUNT, REST_REWARDS } from '../../src/constants/adventure.ts'
import { BATTLE_END_REASON } from '../../src/constants/battle/rules.ts'
import { DECK_MODE } from '../../src/constants/decks.ts'
import { ACT_ONE_ENCOUNTERS } from '../../src/game/adventure/encounters.ts'
import { loadAdventureSave, writeAdventureSave } from '../../src/storage/adventure/save.ts'
import { opponentDecks } from '../../src/catalog/decks/opponents.ts'
import { encounterDeck } from '../../src/game/adventure/encounter.ts'
import { chooseAdventureReward, finishAdventureBattle, startAdventureRewards } from '../../src/game/adventure/rewards.ts'
import { createBattle } from '../../src/game/battle/index.ts'

function useTestStorage(context) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const entries = new Map()

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, value),
      removeItem: key => entries.delete(key),
    },
  })
  context.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
}

test('모험 저장본이 시드, 난수 상태와 선택 대기 중인 보상을 같은 순서로 복원한다', context => {
  useTestStorage(context)
  const lead = startAdventureRewards('hero-pyeonggang', 44)
  const run = chooseAdventureReward(lead, [lead.step.options[0]])
  const token = writeAdventureSave({ run }, null)

  assert.equal(run.seed, 44)
  assert.deepEqual(loadAdventureSave(), { token, checkpoint: { run }, loadFailed: false })
})

test('전투 체크포인트에서 같은 멀리건을 복원하고 다른 저장본을 덮어쓰지 않는다', context => {
  useTestStorage(context)
  const lead = startAdventureRewards('hero-virgil', 44)
  const run = chooseAdventureReward(chooseAdventureReward(lead, []), [])
  const checkpoint = { run, battle: { seed: 1234, opponent: encounterDeck(ACT_ONE_ENCOUNTERS[0]) } }
  const token = writeAdventureSave(checkpoint, null)
  const saved = loadAdventureSave().checkpoint
  const player = { mode: DECK_MODE.ADVENTURE, id: 'test-adventure', heroId: run.heroId, faction: run.faction,
    maxHealth: run.maxHealth, openingHandBonus: run.openingHandBonus, cards: run.cards }
  const before = createBattle([player, checkpoint.battle.opponent], { seed: checkpoint.battle.seed })
  const after = createBattle([player, saved.battle.opponent], { seed: saved.battle.seed })

  assert.deepEqual(after, before)
  assert.throws(() => writeAdventureSave(null, null), /save changed/i)
  assert.deepEqual(loadAdventureSave().checkpoint, checkpoint)
  assert.equal(writeAdventureSave(null, token), null)
  assert.equal(loadAdventureSave().checkpoint, null)
})

test('기존 아브라함 보스전 저장본은 덱과 시드를 보존하며 NPC 영웅으로 복원한다', context => {
  useTestStorage(context)
  const lead = startAdventureRewards('hero-virgil', 44)
  const source = opponentDecks.find(deck => deck.id === 'hellfire-abraham')
  const { id, heroId, faction, cards } = source
  const opponent = { id, heroId, faction, cards, mode: DECK_MODE.ADVENTURE, maxHealth: 30 }
  const run = { ...chooseAdventureReward(chooseAdventureReward(lead, []), []), battlesWonThisAct: ACT_ONE_ENCOUNTERS.length - 1 }
  const battle = { seed: 1234, opponent: { ...opponent, heroId: 'hero-seria-weaver' } }
  const token = writeAdventureSave({ run, battle }, null)
  const restored = loadAdventureSave()

  assert.equal(restored.token, token)
  assert.equal(restored.loadFailed, false)
  assert.deepEqual(restored.checkpoint, { run, battle: { seed: 1234, opponent } })
})

test('전투 체크포인트 복원과 전투 시작은 양쪽 덱에 같은 멀리건 여유분을 요구한다', context => {
  useTestStorage(context)
  const lead = startAdventureRewards('hero-virgil', 44)
  const run = chooseAdventureReward(chooseAdventureReward(lead, []), [])
  const opponent = encounterDeck(ACT_ONE_ENCOUNTERS[0])
  const diagnostic = context.mock.method(console, 'error', () => {})
  let token = null

  for (const [side, count, openingHandBonus, valid] of [
    ['player', 7, 0, false], ['player', 8, 0, true],
    ['player', 9, 1, false], ['player', 10, 1, true],
    ['opponent', 7, 0, false], ['opponent', 8, 0, true],
  ]) {
    const player = { ...run, id: 'test-adventure', mode: DECK_MODE.ADVENTURE }
    const decks = [player, { ...opponent }]
    const deck = decks[side === 'player' ? 0 : 1]

    deck.cards = [{ cardId: deck.cards[0].cardId, count }]
    deck.openingHandBonus = openingHandBonus
    token = writeAdventureSave({ run: player, battle: { seed: 44, opponent: decks[1] } }, token)

    const previousDiagnostics = diagnostic.mock.callCount()
    const saved = loadAdventureSave()

    assert.equal(saved.token, token)
    assert.equal(saved.loadFailed, !valid, side + ' ' + count)
    assert.equal(diagnostic.mock.callCount() - previousDiagnostics, Number(!valid))
    if (!valid) assert.match(diagnostic.mock.calls.at(-1).arguments[1].message, /Invalid adventure checkpoint/)
    if (valid) assert.doesNotThrow(() => createBattle(decks, { seed: 44 }))
    else assert.throws(() => createBattle(decks, { seed: 44 }), /Invalid battle deck/)
  }
})

test('기존 정비 저장본에서도 같은 보상 3개를 복원한다', context => {
  useTestStorage(context)
  const lead = startAdventureRewards('hero-virgil', 44)
  const victory = { winner: 0, reason: BATTLE_END_REASON.HERO_DEFEATED }
  const firstBattle = chooseAdventureReward(chooseAdventureReward(lead, []), [])
  const secondBattle = chooseAdventureReward(finishAdventureBattle(firstBattle, victory, ENCOUNTER_STAGE.FIRST_BATTLE), [])
  const reward = finishAdventureBattle(secondBattle, victory, ENCOUNTER_STAGE.SECOND_BATTLE)
  const legacy = { ...reward, step: { kind: ADVENTURE_STEP.REST, options: REST_REWARDS } }
  const token = writeAdventureSave({ run: legacy }, null)
  const restored = loadAdventureSave()

  assert.equal(restored.token, token)
  assert.equal(restored.checkpoint.run.step.options.length, REST_OFFER_COUNT)
  assert.deepEqual(loadAdventureSave(), restored)

  writeAdventureSave(restored.checkpoint, restored.token)
  assert.deepEqual(loadAdventureSave().checkpoint, restored.checkpoint)
})
