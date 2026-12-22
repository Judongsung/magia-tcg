import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLE_ACTION, BATTLE_PHASE, PLAYER_INDICES } from '../../../../src/constants/battle/rules.ts'
import { BATTLE_EVENT } from '../../../../src/constants/battle/events.ts'
import { shuffle } from '../../../../src/game/battle/random.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import type { BattleDecks, DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../../ai-simulation/matches/match.ts'
import { policyActions } from '../../policy/actions.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import { turnBoundary } from '../../selfplay/turn.ts'
import { hash } from '../planGeneration.ts'
import { MAX_PATHS } from './branches.ts'
import { COMPACT_FILE } from '../replay.ts'
import { assertSchedule, STRATEGY } from '../strategies/schedule.ts'

const EARLY = 3
const LATE = 8
const STAGE = { EARLY: 'early', MID: 'mid', LATE: 'late' } as const
const TARGET = [STAGE.EARLY, STAGE.MID, STAGE.LATE, STAGE.MID]
const SELECTION_SEED = 961712
type Logged = { match: MatchRecord; actions: ActionRecord[] }

export interface Position {
  generation: number
  matchId: number
  step: number
  stage: typeof STAGE[keyof typeof STAGE]
  state: BattleState
  exchangeable: number[]
}

// Only untouched original deck cards and ordinary private draws may change
// zones. Preserve opening hands, revealed hands, searches, buffs and tokens.
function trackHidden(before: BattleState, after: BattleState, side: PlayerIndex, pool: Map<number, string>) {
  const player = after.players[side]
  const previous = before.players[side]
  if (before.phase === BATTLE_PHASE.MULLIGAN && after.phase === BATTLE_PHASE.PLAYING) {
    for (const c of player.deck) pool.set(c.instanceId, c.cardId)
  }
  const draw = after.history.slice(before.history.length).filter(e => e.kind === BATTLE_EVENT.DRAW && e.owner === side)
  const ordinary = draw.length === 1 && before.turn !== after.turn && after.active === side
    ? previous.deck.at(-1)?.instanceId : undefined
  for (const [id, cardId] of pool) {
    const inHand = player.hand.find(c => c.instanceId === id)
    const c = inHand ?? player.deck.find(c => c.instanceId === id)
    if (!c || c.cardId !== cardId || Object.keys(c).length !== 2 ||
      (inHand && (after.players[1 - side].opponentHandRevealed ||
        (id !== ordinary && !previous.hand.some(h => h.instanceId === id))))) pool.delete(id)
  }
}

function positionOptions(game: Logged, pair: BattleDecks, generation: number) {
  const pool = [new Map<number, string>(), new Map<number, string>()]
  const options: Position[] = []
  const { match, actions } = game
  let lastTurn = 0

  replayMatch(pair, match, actions, false, (state, entry, after) => {
    const owner = state.active
    if (state.phase === BATTLE_PHASE.PLAYING && state.turn !== lastTurn && owner === entry.owner && turnBoundary(state)) {
      lastTurn = state.turn
      const { candidates } = policyActions(state, owner)
      if (candidates.length > 1 && candidates.some(c => c.action.type === BATTLE_ACTION.END_TURN)) {
        const mana = state.players[owner].maxMana
        const stage = mana <= EARLY ? STAGE.EARLY : mana >= LATE ? STAGE.LATE : STAGE.MID

        options.push({ generation, matchId: match.matchId, step: entry.step, stage,
          state: { ...state, history: [] }, exchangeable: [...pool[1 - owner].keys()] })
      }
    }
    for (const side of PLAYER_INDICES) trackHidden(state, after, side, pool[side])
  })

  return options
}

// Choose one representative per deal and starting side, never by result.
// Rotate the desired phase and prefer at least four legal actions within it.
export function positions(source: string, catalog: string, generations: number, count: number) {
  const groups: { game: Logged; pair: BattleDecks; generation: number }[] = []
  const used = new Set<string>()
  const rng = { randomState: SELECTION_SEED }
  for (let generation = 1; generation <= generations; generation++) {
    const folder = generation === 1 ? source : join(source, 'generation-' + generation)
    const raw = readFileSync(join(folder, 'schedule.json'))
    const plan = JSON.parse(raw.toString())
    const log = readFileSync(join(folder, COMPACT_FILE))
    const audit = JSON.parse(readFileSync(join(folder, 'audit.json'), 'utf8'))
    assert.equal(plan.catalog, catalog)
    assert.equal(plan.strategy, STRATEGY.GROUP)
    assert.equal(plan.generation, generation)
    assert.equal(audit.schedule, hash(raw))
    assert.equal(audit.sha256, hash(log))
    assertSchedule(plan)
    const roster: DeckDefinition[] = plan.roster
    const games: Logged[] = log.toString().trim().split(/\r?\n/).map(line => JSON.parse(line))
    assert.equal(games.length, plan.fixtures.length * plan.groupSize * PLAYER_INDICES.length)
    for (const [i, f] of plan.fixtures.entries()) {
      for (const side of PLAYER_INDICES) {
        const game = games[i * plan.groupSize * PLAYER_INDICES.length + side]
        const key = f.seed + '/' + side
        const pair: BattleDecks = [roster[f.a], roster[f.b]]
        assert.equal(game.match.seed, f.seed)
        assert.equal(game.match.startingPlayer, side)
        assert.deepEqual(game.match.deckIds, pair.map(d => d.id))
        assert(!used.has(key))
        used.add(key)
        groups.push({ game, pair, generation })
      }
    }
  }
  assert(count <= groups.length, 'Requested more positions than available training groups')
  shuffle(rng, groups)

  return groups.slice(0, count).map(({ game, pair, generation }, index) => {
    const choices = positionOptions(game, pair, generation)
    assert(choices.length, 'No eligible decisions in match ' + game.match.matchId)
    const desired = TARGET[index % TARGET.length]
    shuffle({ randomState: deriveSeed(SELECTION_SEED, index) }, choices)
    const phase = choices.filter(x => x.stage === desired)
    const available = phase.length ? phase : choices

    if (desired === STAGE.EARLY) return available[0]

    return available.find(x => policyActions(x.state, x.state.active).candidates.length >= MAX_PATHS) ?? available[0]
  })
}
