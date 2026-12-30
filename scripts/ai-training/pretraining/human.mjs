import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { DECK_ISSUES, DECK_LIMITS, DECK_MODE } from '../../../src/constants/decks.ts'
import { BATTLE_ACTION, BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import { setWorkshopHeroes, workshopHeroes } from '../../../src/game/heroes/registry.ts'
import { battleRulesHash, finalHash } from '../../../src/storage/battle/human.ts'
import { isHumanBattle } from '../../development/humanBattles.node.ts'
import { splitForSeed } from '../extract.ts'
import { policyActions } from '../policy/actions.ts'
import { hash } from '../reinforcement/planGeneration.ts'
import { START } from '../reinforcement/preference/balance/strata.ts'
import { turnStage } from '../reinforcement/preference/dataset/classify.ts'
import { encoder, schema } from './encode.mjs'

const FORMAT = 'player-only-v1'

export function belongsToPlayer(player, state, owner) {
  return owner === player && state.phase === BATTLE_PHASE.PLAYING && decisionOwner(state) === player
}

export async function playerDecisions(record, encode) {
  assert.ok(isHumanBattle(record))
  const { initial, player, inputs } = record
  const start = initial.startingPlayer === player ? START.FIRST : START.SECOND
  const previous = workshopHeroes()
  const rows = []
  let state = initial
  try {
    setWorkshopHeroes(record.customHeroes)
    for (const { turn, owner, action } of inputs) {
      assert.ok(!state.result && turn === state.turn)
      // Check the recorded controller, not the active turn. A prompt can
      // legitimately ask the player to respond during the opponent's turn.
      const surrender = action.type === BATTLE_ACTION.SURRENDER
      if (!surrender && state.phase === BATTLE_PHASE.PLAYING) assert.equal(owner, decisionOwner(state))
      if (!surrender && belongsToPlayer(player, state, owner)) {
        const { candidates, selected, restored } = policyActions(state, owner, action, true)
        assert.ok(selected >= 0 && selected < candidates.length)
        if (candidates.length > 1) {
          rows.push({ cell: [turnStage(turn), start].join('/'), selected, count: candidates.length,
            response: state.active !== player, restored, packet: encode(state, player, candidates) })
        }
      }
      state = applyBattleAction(state, owner, action)
    }
    assert.deepEqual(state.result, record.result)
    assert.equal(await battleRulesHash(initial, state), record.battleRulesHash)
    assert.equal(await finalHash(state), record.finalHash)
  } finally {
    setWorkshopHeroes(previous)
  }

  return rows
}

async function exportInputs(source, output) {
  const { encode, finish } = encoder()
  const decks = new Map()
  const seeds = new Set()
  const seen = new Set()
  const ignored = { invalid: 0, unsupported: 0, duplicate: 0, empty: 0, heldOut: 0 }
  const rows = []
  let games = 0
  for (const name of readdirSync(source).filter(x => x.endsWith('.json') && x !== 'human-holdouts.json').sort()) {
    let record
    try {
      record = JSON.parse(readFileSync(join(source, name), 'utf8'))
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      console.error('Malformed local input', name)
    }
    if (Number.isInteger(record?.initial?.seed)) seeds.add(hash(String(record.initial.seed)))
    if (!isHumanBattle(record)) { ignored.invalid++; continue }
    const { seed, players, customCards } = record.initial
    if (record.context.mode !== DECK_MODE.STANDARD || record.customHeroes.length || customCards?.length ||
        players.some(p => p.deck.length + p.hand.length !== DECK_LIMITS[DECK_ISSUES.SIZE])) {
      ignored.unsupported++
      continue
    }
    if (splitForSeed(seed) !== TRAINING_SPLIT.TRAIN) { ignored.heldOut++; continue }
    if (seen.has(record.finalHash)) { ignored.duplicate++; continue }
    seen.add(record.finalHash)
    const inputs = await playerDecisions(record, encode)
    if (!inputs.length) { ignored.empty++; continue }
    const own = players[record.player]
    const cards = [...own.deck, ...own.hand].map(c => c.cardId).sort()
    const key = JSON.stringify([own.heroId, cards])
    if (!decks.has(key)) decks.set(key, decks.size)
    for (const r of inputs) rows.push({ ...r, index: games, deck: decks.get(key) })
    games++
  }

  assert.ok(rows.length, 'No player decisions')
  const data = finish(rows)
  // Never transfer a recording, a choice of the other seat, or a personal
  // identifier. Opaque seed digests reserve even the held-out recordings.
  data.columns = data.columns.map(c => hash(c))
  const stats = { format: FORMAT, games, decisions: rows.length, decks: decks.size,
    responses: rows.filter(r => r.response).length, restored: rows.filter(r => r.restored).length }
  const body = { ...data, ...stats, catalog: schema.catalog, definitionHash: schema.definitionHash, reserved: [...seeds] }
  writeFileSync(output, gzipSync(JSON.stringify(body)), { flag: 'wx' })
  console.log(JSON.stringify({ ...stats, ignored }))
}

if (import.meta.main) await exportInputs(...process.argv.slice(2))
