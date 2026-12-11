import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BATTLE_ACTION, BATTLE_PHASE, PLAYER_INDEX } from '../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { actionAt, actionGroupSize, battleActionGroups } from '../../src/game/battle/actions.ts'
import { PILES } from '../../src/game/battle/board/zones.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { randomChoiceIndex, randomIndex } from '../../src/game/battle/random.ts'
import { createSimulationBattle } from '../../src/game/battle/setup/setup.ts'

export function checkPosition(state) {
  const locations = new Map()
  function record(card, location) {
    if (locations.has(card.instanceId)) {
      assert.fail(`Instance ${card.instanceId} occupies both ${locations.get(card.instanceId)} and ${location}`)
    }
    locations.set(card.instanceId, location)
  }

  for (const [owner, player] of state.players.entries()) {
    for (const zone of PILES) {
      player[zone].forEach((card, i) => record(card, `${owner}.${zone}[${i}]`))
    }
    if (player.project) record(player.project, `${owner}.project`)
    player.board.forEach((unit, slot) => {
      if (!unit) return
      const location = `${owner}.board[${slot}]`
      record(unit, location)
      unit.equipment?.forEach((card, i) => record(card, `${location}.equipment[${i}]`))
    })
  }

  // A pending entry still belongs to its source pile until placement.
  const pending = state.pendingSummon
  if (pending && !state.result) {
    const placements = legalBattleActions(state, pending.controller)
    assert.ok(placements.some(action => action.type === BATTLE_ACTION.PLACE_SUMMON), 'Pending summon has no legal placement')
  }
}

function pickAction(state, owner) {
  const groups = [...battleActionGroups(state, owner, action => action.type !== BATTLE_ACTION.SURRENDER)]
    .filter(group => actionGroupSize(group) > 0n)
  assert.ok(groups.length, 'No legal action for the decision owner')
  // Sample the group first so many legal placements for one card do not crowd out other cards.
  const roll = { randomState: state.randomState }
  const group = groups[randomIndex(roll, groups.length)]

  return actionAt(group, randomChoiceIndex(roll, actionGroupSize(group)))
}

const MAX_STEPS = 1500

// Replays include the attempted action, even when applying or previewing it failed.
export function runInvariantBattle(trace, replayThrough) {
  trace.step = 0
  trace.stage = 'setup'
  let state = createSimulationBattle(trace.decks, trace.seed, trace.startingPlayer, [])
  checkPosition(state)

  for (let step = 1; !state.result && (replayThrough === undefined || step <= replayThrough); step++) {
    trace.step = step
    trace.stage = 'select'
    assert.ok(step <= MAX_STEPS, 'Battle exceeded the action limit')
    const owner = state.phase === BATTLE_PHASE.MULLIGAN
      ? (state.players[PLAYER_INDEX.PLAYER].mulliganDone ? PLAYER_INDEX.OPPONENT : PLAYER_INDEX.PLAYER)
      : decisionOwner(state)
    const entry = trace.actions[step - 1] ?? { turn: state.turn, owner, action: pickAction(state, owner) }
    if (replayThrough === undefined) trace.actions.push(entry)
    assert.equal(entry.turn, state.turn)
    assert.equal(entry.owner, owner)

    trace.stage = 'preview'
    const before = structuredClone(state)
    const preview = previewBattleAction(state, owner, state.randomState, entry.action)
    assert.deepEqual(state, before, 'Preview mutated its source state')
    assert.ok(preview, 'No preview for a legal action')
    trace.stage = 'apply'
    state = applyBattleAction(state, owner, entry.action)
    assert.deepEqual(preview, state, 'Preview and actual resolution differ for the same seed')
    trace.stage = 'position'
    checkPosition(state)
  }

  return state
}

if (import.meta.main) {
  const trace = JSON.parse(readFileSync(process.argv[2], 'utf8'))
  const through = trace.step
  assert.ok(Number.isSafeInteger(through) && through >= 0, 'Invalid failure step')
  assert.ok(trace.actions.length === through || (trace.stage === 'select' && trace.actions.length === through - 1),
    'Incomplete recorded action sequence')
  console.log(`Recorded at ${trace.commit ?? 'unknown revision'}, step ${through} (${trace.stage}): ${trace.error}`)
  try {
    runInvariantBattle(trace, through)
    assert.equal(trace.step, through, 'Battle ended before the recorded step')
    console.log(`Checked through step ${through}. The recorded failure did not recur.`)
  } catch (error) {
    console.error(`Seed ${trace.seed}, step ${trace.step} (${trace.stage}), action ${JSON.stringify(trace.actions[trace.step - 1])}`)
    throw error
  }
}
