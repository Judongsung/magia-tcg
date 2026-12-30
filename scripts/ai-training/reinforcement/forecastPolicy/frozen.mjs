import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { policyStrategy } from '../../policy/strategy.ts'
import { hash } from '../planGeneration.ts'
import { boardTargets } from '../turnDifference/targets.ts'

export const WIDTH = 32
const SCORE_COLUMNS = WIDTH + 1
const read = file => JSON.parse(readFileSync(file))

export function currentState(state, owner) {
  const me = state.players[owner]
  const them = state.players[1 - owner]
  const { values } = boardTargets(state, owner)

  return [...values.map(x => x ?? 0), ...values.map(x => Number(x !== null)),
    state.turn, me.mana, me.maxMana, me.deck.length, me.fatigue, me.hand.length, them.deck.length, them.hand.length]
}

// E33 is an immutable research checkpoint. Keep the previous input schema and
// the exact placement of its health signal between the two attention blocks.
export async function frozen(root, check = false) {
  const manifest = read(join(root, 'inputs.json'))
  const module = name => import(pathToFileURL(join(root, 'code', name)).href)
  for (const [file, sha] of Object.entries(manifest)) {
    if (file.startsWith('code/') || file.startsWith('models/') || file === 'forecast.json') {
      assert.equal(hash(readFileSync(join(root, file))), sha, file)
    }
  }
  const head = read(join(root, 'models/B.json'))
  const { frozenFeatures } = await module('features.ts')
  const { compileHead, columns, resources } = await module('adapter.ts')
  const spec = head.body.context.entities
  const entities = { ...spec, secondBlock: head.block }
  const body = { ...head.body, context: { ...head.body.context, entities } }
  const adjust = compileHead(head)
  const reference = check && (await module('policy.mjs')).policy({ model: head.body, hash: head.policy }, head)
  let signal
  const encoder = frozenFeatures(body, (tokens, _edges, data) => {
    // The public hero slot is also defined during placement at zero HP.
    const hero = tokens[data.zones[0][0]]
    assert.equal(hero.length, head.heroVector.length)
    for (let i = 0; i < hero.length; i++) hero[i] += head.heroVector[i] * signal
  })

  function features(state, owner, candidates) {
    const publicState = resources(state, owner)
    signal = columns(publicState, head.resource)[0] / head.resource.scale
    const x = encoder.extract(state, owner, candidates)
    const scores = adjust(x, publicState)
    if (reference && state.players.every(player => player.health > 0)) {
      assert.deepEqual(scores, reference.score(state, owner, candidates).scores)
    }
    const hidden = x.arms.map(row => row.slice(head.rawWidth))
    assert.equal(hidden[0].length, WIDTH)

    return { scores, hidden }
  }

  return { features, model: head.body, choose: policyStrategy(head.body, features), sha: manifest['models/B.json'] }
}

export function packet({ scores, hidden }) {
  const data = new Float32Array(scores.length * SCORE_COLUMNS)
  for (const [i, score] of scores.entries()) {
    data[i * SCORE_COLUMNS] = score
    data.set(hidden[i], i * SCORE_COLUMNS + 1)
  }

  return Buffer.from(data.buffer).toString('base64')
}
