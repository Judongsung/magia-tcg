import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { installTurnBoundary } from '../reinforcement/turnDifference/boundary.ts'

// Attach the listener before Node loads any battle modules. It must see only
// the actual trajectory, never the teacher's hypothetical immediate-loss probes.
installTurnBoundary()
const { encoder, schema } = await import('./encode.mjs')
const { replayEpisode } = await import('../reinforcement/fullGames/episode.ts')
const { restorePosition } = await import('../reinforcement/preference/dataset/position.ts')
const { immediateLosses } = await import('../policy/immediateLoss.ts')
const { family } = await import('../reinforcement/league/schedule.ts')
const { turnStage } = await import('../reinforcement/preference/dataset/classify.ts')
const { START } = await import('../reinforcement/preference/balance/strata.ts')
const { TRAINING_SPLIT } = await import('../../../src/constants/ai/learning.ts')

function compare({ position, decks, direction, weight }, encode) {
  assert.equal(position.split, TRAINING_SPLIT.TRAIN)
  assert.ok([1, -1].includes(direction) && weight > 0 && weight <= 1)
  const roster = new Map(decks.map(deck => [deck.id, deck]))
  const { state, candidates } = restorePosition(position, roster, schema.catalog)
  const { owner, original, alternative, startingPlayer, turn } = position
  const cell = [family(decks[owner]), turnStage(turn), startingPlayer === owner ? START.FIRST : START.SECOND]
  const preferred = direction === 1 ? [alternative, original] : [original, alternative]

  const rankGroup = JSON.stringify([position.seed, position.deckIds, startingPlayer, owner, cell])
  return { cell: cell.join('/'), owner, preferred, confidence: weight, rankGroup,
    count: candidates.length, packet: encode(state, owner, candidates) }
}

function batch({ summary, games }) {
  const { encode, finish } = encoder(summary)
  const records = []
  const counters = {}
  let fields
  for (const [index, game] of games.entries()) {
    if (game.position) {
      records.push({ index, ...compare(game, encode) })
      continue
    }
    const { decks, match, actions, teachers, allowedSteps } = game
    assert.deepEqual(decks.map(d => d.id), match.deckIds)
    const data = replayEpisode(decks, match, actions, (s, owner, choices) => ({
      input: encode(s, owner, choices),
      probe: teachers[owner] && !summary ? () => immediateLosses(s, owner, choices) : null,
    }), allowedSteps && new Set(allowedSteps))
    counters.excluded = (counters.excluded ?? 0) + data.excluded
    for (const [key, n] of Object.entries(data.counts)) counters[key] = (counters[key] ?? 0) + n
    if (!data.rows.length) continue
    fields ??= data.schema.fields
    assert.deepEqual(fields, data.schema.fields)
    for (const { packet, step, owner, selected, count, cell, target } of data.rows) {
      const row = { index, owner, count, selected, step, cell, target, teacher: teachers[owner],
        packet: packet.input }
      if (packet.probe) {
        const { defeated, alternatives } = packet.probe()
        if (defeated.length && alternatives.length) row.danger = { defeated, alternatives }
      }
      records.push(row)
    }
  }
  return { ...finish(records), fields, counters }
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
for await (const line of lines) {
  const request = JSON.parse(line)
  const answer = request.schema ? schema : batch(request)
  if (!process.stdout.write(JSON.stringify(answer) + '\n')) await once(process.stdout, 'drain')
}
