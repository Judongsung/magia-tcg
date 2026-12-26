import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { entityOptions } from '../../policy/entities.ts'
import { hash } from '../planGeneration.ts'
import { encodedInputs, pilot, send } from './replay.ts'

// Advertise identity and targets first. Replay only the fixtures missing from the store.
const [root, base] = process.argv.slice(2)
const { games, model, plan } = await pilot(root, base, true)
const options = entityOptions(model.context!.entities)
const requests = createInterface({ input: process.stdin })
await send({ policy: plan.policy, catalog: plan.catalog, count: games.length })
for (const [i, { record, match, actions, decks }] of games.entries()) {
  const layout = record.labels.map(([count, , turn, step, owner, groups]) => [count, turn, step, owner, groups])
  const identity = hash(JSON.stringify([match, actions, decks, layout]))
  const labels = record.labels.map(([count, selected, , step]) => [step, count, selected])
  await send({ ...plan.games[i], identity, labels, comparisons: record.immediateLosses ?? {} })
}
for await (const line of requests) {
  const indices: number[] = JSON.parse(line)
  for (const index of indices) {
    assert.ok(Number.isInteger(index) && games[index])
    await send(encodedInputs(games[index], options))
  }
}
