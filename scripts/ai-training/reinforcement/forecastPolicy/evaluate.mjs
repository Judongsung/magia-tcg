import assert from 'node:assert/strict'
import { isMainThread } from 'node:worker_threads'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLE_PHASE } from '../../../../src/constants/battle/rules.ts'
import { policyActions } from '../../policy/actions.ts'
import { family } from '../league/schedule.ts'
import { fingerprint } from '../preference/dataset/format.ts'
import { turnStage } from '../preference/dataset/classify.ts'
import { currentState, frozen } from './frozen.mjs'
import { launch, play } from './games.mjs'
import { BASE, CONTROL, FORECAST, VARIANTS, best, load, parity } from './policy.mjs'

function options(state, owner, seat, base, policy) {
  if (owner !== seat || state.phase !== BATTLE_PHASE.PLAYING || state.active !== owner) {
    return { actions: [base.choose(state, owner)] }
  }
  const { candidates } = policyActions(state, owner)
  const actions = candidates.map(c => c.action)
  if (actions.length <= 1) return { actions }
  const raw = base.features(state, owner, candidates)
  const scores = policy.scores(raw, currentState(state, owner), true)
  const top = Object.fromEntries(Object.entries(scores).map(([name, values]) => [name, best(values)]))

  return { actions, top }
}

function createGame(root, base, plan) {
  const policy = load(root, base)
  assert.equal(plan.split, 'test')

  return (decks, setup) => {
    // Pair first/second on identical decks. All three policies control the
    // same seat against the same E33 opponent. Cache only identical prefixes.
    const seat = Math.floor((setup.matchId-1)/2) % 2
    const tree = {}
    const cases = []
    const matches = {}
    for (const name of VARIANTS) {
      let node = tree
      const game = play(decks, setup, ({ state, owner, step }) => {
        const id = fingerprint(state)
        if (node.choice) assert.deepEqual([node.id, node.owner], [id, owner])
        else {
          node.id = id
          node.owner = owner
          node.choice = options(state, owner, seat, base, policy)
          node.next = new Map()
        }
        const { actions, top } = node.choice
        if (name === BASE && top) cases.push({ step, stage: turnStage(state.turn), top })
        const index = top ? top[name] : 0
        if (!node.next.has(index)) node.next.set(index, {})
        node = node.next.get(index)

        return actions[index]
      })
      matches[name] = game
    }
    for (const name of [CONTROL, FORECAST]) {
      if (cases.every(c => c.top[name] === c.top[BASE])) {
        assert.equal(matches[name].match.stateHash, matches[BASE].match.stateHash)
      }
    }

    return { checkpoint: policy.checkpoint, matches, seat, family: family(decks[seat]), cases }
  }
}

if (isMainThread) {
  const root = process.argv[2]
  const check = parity(root, load(root, await frozen(root)))
  const prior = join(root, 'parity.json')
  if (existsSync(prior)) assert.deepEqual(JSON.parse(readFileSync(prior)), check)
  else {
    assert.ok(!existsSync(join(root, 'test')), 'Unbound prior evaluation data')
    writeFileSync(prior, JSON.stringify(check), { flag: 'wx' })
  }
  console.log('Python / JavaScript', check)
}
await launch(import.meta.url, 'test', createGame)
