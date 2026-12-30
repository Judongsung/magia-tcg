import assert from 'node:assert/strict'
import { findHero } from '../../../../src/game/heroes/registry.ts'
import { opponent } from '../../../../src/game/battle/players.ts'
import { entityInputs, entityOptions } from '../../policy/entities.ts'
import { OBJECT_VERSION } from '../../policy/definitions.ts'
import { EFFECT_EDGE, spatialEdges } from '../../policy/spatial.ts'

// Construct the same public packet as the E32 recorder without running its
// attention network for every logged move. Check against that recorder per job.
export function encoder(actor, stats, adapter, reference) {
  const spec = actor.model.context.entities
  const options = entityOptions(spec)
  const objects = spec.definitions.version === OBJECT_VERSION
  const structured = spec.relations.types.includes(EFFECT_EDGE.SOURCE)
  const hero = spec.columns.indexOf('hero')
  const health = spec.columns.indexOf('health')
  assert.ok(hero >= 0 && health >= 0 && structured && objects)
  let check = true

  return (state, owner, candidates) => {
    const { rows, entities: d } = entityInputs(state, owner, candidates, ...options)
    const i = d.zones[0][0]
    const j = d.zones[1][0]
    // The engine can finish a pending placement at zero health. The token's
    // positive-health flag is then off, but its zone slot and definition survive.
    for (const [index, side] of [[i, owner], [j, opponent(owner)]]) {
      const player = state.players[side]
      assert.equal(d.definitions[index], options[2].hero(findHero(player.heroId)))
      assert.equal(d.tokens[index][hero], Number(player.health > 0))
      assert.equal(Math.sign(d.tokens[index][health]), Math.sign(player.health))
    }
    const signal = adapter.columns(adapter.resources(state, owner), stats)[0] / 16
    const packet = {
      i, opp: [j], linear: d.tokens[i][health], signal,
      edges: spatialEdges(d.edges, d.lanes, objects, structured), zones: d.zones, refs: d.refs,
      tokens: d.tokens.map(row => row.flatMap((v, k) => v ? [k, Math.fround(v)] : [])),
      definitions: d.definitions,
      state: d.state.map(([id, fields]) => [id, fields.map((v, k) =>
        k % 2 ? Math.fround(Math.sign(v) * Math.log1p(Math.abs(v))) : v)]),
      rows: Buffer.from(rows).toString('base64'),
    }
    if (check && state.players.every(player => player.health > 0)) {
      const actual = reference(state, owner, candidates, stats)
      assert.deepEqual(packet, { ...actual.packet, rows: Buffer.from(actual.rows).toString('base64') })
      check = false
    }

    return packet
  }
}
