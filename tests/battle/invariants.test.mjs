import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import test from 'node:test'
import { decks } from '../../src/catalog/decks/index.ts'
import { checkPosition, runInvariantBattle } from '../helpers/battleInvariants.mjs'

const root = resolve(import.meta.dirname, '../..')
const cases = [
  ['deck-empire', 'deck-principia-engineer-heart', 44, 0],
  ['deck-hanna-exile', 'deck-bloodline', 71, 1],
  ['deck-suwume', 'deck-niels-detective', 135, 0],
]

test('영역 중복과 배치 불가능한 교체 소환을 각각 검출한다', () => {
  const pair = cases[0].slice(0, 2).map(id => decks.find(deck => deck.id === id))
  const state = runInvariantBattle({ decks: pair, seed: 44, startingPlayer: 0, actions: [] }, 0)
  const card = state.players[0].hand[0]
  state.players[1].exile.push({ ...card })
  assert.throws(() => checkPosition(state), /Instance .*hand.*exile/)
  state.players[1].exile.pop()

  state.pendingSummon = { cardId: 'emp-recruit', boardOwner: 1, controller: 0, replace: true, remaining: 1, placedSlots: [] }
  assert.throws(() => checkPosition(state), /Pending summon has no legal placement/)
})

function saveFailure(trace, error) {
  const parent = join(root, 'temp', 'battle-invariants')
  mkdirSync(parent, { recursive: true })
  const file = join(mkdtempSync(join(parent, 'failure-')), 'replay.json')
  const git = args => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? null
  writeFileSync(file, JSON.stringify({ ...trace, commit: git(['rev-parse', 'HEAD']),
    changes: git(['status', '--porcelain']), error: String(error) }, null, 2) + '\n')

  return relative(root, file)
}

for (const [left, right, seed, startingPlayer] of cases) {
  test(`전투 불변 조건 · ${left} / ${right} · 시드 ${seed}`, () => {
    const pair = [left, right].map(id => {
      const deck = decks.find(candidate => candidate.id === id)
      assert.ok(deck, id)
      return deck
    })
    const trace = { decks: pair, seed, startingPlayer, step: 0, actions: [] }
    try {
      runInvariantBattle(trace)
    } catch (cause) {
      const file = saveFailure(trace, cause)
      throw new Error(`${left} / ${right}, seed ${seed}, step ${trace.step}: ${cause.message}\nnode tests/helpers/battleInvariants.mjs "${file}"`, { cause })
    }
  })
}
