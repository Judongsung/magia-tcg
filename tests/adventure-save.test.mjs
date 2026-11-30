import assert from 'node:assert/strict'
import test from 'node:test'
import { ACT_ONE_ENCOUNTERS } from '../src/data/adventure/encounters.ts'
import { DECK_MODE } from '../src/constants/decks.ts'
import { loadAdventureSave, writeAdventureSave } from '../src/data/adventure/save.ts'
import { encounterDeck } from '../src/game/adventure/encounter.ts'
import { chooseAdventureReward, startAdventureRewards } from '../src/game/adventure/rewards.ts'
import { createBattle } from '../src/game/battle/index.ts'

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
