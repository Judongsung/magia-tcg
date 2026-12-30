import assert from 'node:assert/strict'
import { officialCards, officialHeroes } from '../../../src/catalog/index.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { definitionIndex } from '../policy/definitions.ts'
import { ATTACK_COLUMNS, entityInputs } from '../policy/entities.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from '../policy/features.ts'
import { objectTable } from '../policy/objects/templates.ts'
import { stateDictionary, STATE_VERSION } from '../policy/observation.ts'
import { E12_EDGE_TYPES } from '../policy/spatial.ts'
import { hash } from '../reinforcement/planGeneration.ts'

// A trainable vocabulary is built from public, pre-action observations. None
// of the E12/E33 policy parameters or their fitted normalization enter here.
const sorted = items => [...items].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const cards = sorted(officialCards)
const definitions = objectTable(cards, sorted(officialHeroes), false, cards)
const catalog = definitionIndex(definitions)
export const schema = {
  catalog: await catalogHash(), definitions, definitionHash: hash(JSON.stringify(definitions)),
  version: POLICY_VERSION, actions: POLICY_COLUMNS, columns: ATTACK_COLUMNS,
  edgeTypes: E12_EDGE_TYPES, stateVersion: STATE_VERSION,
}

export function encoder(summary = false) {
  const dictionary = stateDictionary(undefined, true, true, true)
  const sum = new Float64Array(POLICY_COLUMNS.length)
  const squares = new Float64Array(sum.length)
  const minimum = new Int16Array(sum.length).fill(128)
  const maximum = new Int16Array(sum.length).fill(-129)
  let decisions = 0
  let candidates = 0

  function encode(state, owner, choices) {
    const { rows, entities } = entityInputs(state, owner, choices, ATTACK_COLUMNS, true, catalog, dictionary)
    assert.ok(choices.length > 1 && rows.length === choices.length * sum.length)
    decisions++
    candidates += choices.length
    if (summary) {
      const w = 1 / choices.length
      for (let i = 0; i < rows.length; i++) {
        const k = i % sum.length
        minimum[k] = Math.min(minimum[k], rows[i])
        maximum[k] = Math.max(maximum[k], rows[i])
        sum[k] += rows[i] * w
        squares[k] += rows[i] * rows[i] * w
      }
      return
    }
    // Numeric inputs only. Keep the candidate order, even for identical cards.
    return { ...entities, rows: Buffer.from(rows).toString('base64') }
  }

  function finish(records) {
    assert.equal(decisions, records.length)
    return {
      columns: dictionary.columns, decisions, candidates, records,
      ...(summary ? { sum: [...sum], squares: [...squares], minimum: [...minimum], maximum: [...maximum] } : {}),
    }
  }

  return { encode, finish }
}
