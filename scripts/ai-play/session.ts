import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { decks } from '../../src/catalog/decks/index.ts'
import { BATTLE_PHASE, PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { DECK_DIFFICULTY, DECK_MODE } from '../../src/constants/decks.ts'
import { chooseDefaultAction, decisionBudget } from '../../src/game/ai/gameplay.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { applyBattleAction, type BattleAction, type BattleState } from '../../src/game/battle/index.ts'
import type { PlayerIndex } from '../../src/game/battle/types.ts'
import { randomSeed } from '../../src/game/battle/random.ts'
import { createSimulationBattle } from '../../src/game/battle/setup/setup.ts'
import { catalogHash, humanRecorder, type RecordedInput } from '../../src/storage/battle/human.ts'
import { MAX_ACTIONS } from '../ai-simulation/matches/match.ts'
import { extractHumanBattles, replayHumanBattle } from '../ai-training/human.ts'
import { storeHumanBattle } from '../development/humanBattles.node.ts'
import { replaceFile } from '../development/localApi.node.ts'
import { decide, legalCommands, type Draft } from './actions.ts'
import { inspect, OPPONENT, pile, PLAYER, visibleRows } from './view.ts'

const ROOT = 'temp/ai-llm-battles'
const SOURCE = 'llm'
const LOCALIZED = 'ko'
const DIFFICULTY = DECK_DIFFICULTY.HELLFIRE
const COMMAND = {
  START: 'start', RESUME: 'resume', STATE: 'state', INSPECT: 'inspect', DECKS: 'decks', DECK: 'deck',
  GRAVE: 'grave', EXILE: 'exile', EXTRACT: 'extract', HELP: 'help', ARCHIVE: 'archive',
} as const
const HELP = [
  'decks | start <deck> <foe> | state | resume | deck | grave | exile | inspect H1/A1/E1/A/E [ko]',
  'mulligan [H1 ...] | play H1 [slot] | attack 1 hero/2 | power | place 3 | end',
  'choose <index/ref ...> | choose done | cancel | extract | quit (autosaves) | archive',
].join('\n')

interface Session {
  initial: BattleState
  catalog: string
  inputs: RecordedInput[]
  draft?: Draft | null
}

function deckFor(key: string) {
  const deck = decks.find(d => d.id === key)
  if (!deck) throw new Error('Unknown deck. Use decks to list IDs.')

  return deck
}

function nextPlayer(state: BattleState) {
  if (state.phase === BATTLE_PHASE.MULLIGAN) return state.players[PLAYER].mulliganDone ? OPPONENT : PLAYER

  return decisionOwner(state)
}

export function advance(state: BattleState, first: BattleAction, inputs: RecordedInput[], turnOwner?: PlayerIndex) {
  const turn = state.turn
  const viewer = turnOwner ?? PLAYER
  let action: BattleAction | undefined = first

  while (action) {
    if (inputs.length >= MAX_ACTIONS) throw new Error('Action limit reached.')
    const owner = nextPlayer(state)
    inputs.push({ owner, turn: state.turn, action })
    state = applyBattleAction(state, owner, action)
    if (state.result || (turnOwner !== undefined && state.turn !== turn) || nextPlayer(state) === viewer) return state
    action = chooseDefaultAction(state, nextPlayer(state), undefined, decisionBudget(DIFFICULTY))
  }

  throw new Error('Opponent has no move.')
}

export function details(state: BattleState, cmd: string, args: string[], viewer: PlayerIndex) {
  if (cmd === COMMAND.INSPECT) return inspect(state, args[0] ?? '', args[1] === LOCALIZED, viewer)
  if (cmd === COMMAND.DECK) return pile(state, 'deck', viewer)
  if (cmd === COMMAND.GRAVE) return pile(state, 'graveyard', viewer)
  if (cmd === COMMAND.EXILE) return pile(state, 'exile', viewer)
}

export function show(state: BattleState, draft?: Draft | null, before?: BattleState, viewer: PlayerIndex = PLAYER) {
  const rows = visibleRows(state, viewer)
  if (state.result) {
    const winner = state.result.winner
    const outcome = winner === null ? 'Draw' : winner === viewer ? 'Win' : 'Loss'

    return [outcome + ' T' + state.turn + ' ' + state.result.reason, ...rows].join('\n')
  }

  const sameTurn = before?.turn === state.turn
  const old = sameTurn ? visibleRows(before, viewer) : []
  const heading = state.phase === BATTLE_PHASE.MULLIGAN
    ? 'Mulligan · ' + (state.startingPlayer === PLAYER ? 'first' : 'second')
    : 'T' + state.turn + (state.active === viewer ? '' : ' opponent turn')

  return [heading, ...rows.filter((line, i) => line !== old[i]), legalCommands(state, draft, viewer)].join('\n')
}

// Persist initial state and committed inputs only. Runtime choice plans contain bigint and shared branches.
export function playSession(root = ROOT) {
  const file = join(root, 'active.json')
  const records = join(root, 'records')
  let session: Session | undefined
  let position: BattleState | undefined

  async function save(next: Session, state: BattleState) {
    mkdirSync(root, { recursive: true })
    if (state.result) {
      const record = await humanRecorder(next.initial, { mode: DECK_MODE.STANDARD }, DIFFICULTY)(next.inputs, state)
      if (!record) throw new Error('No completed game to save.')
      await replayHumanBattle(record, next.catalog)
      const labeled = { ...record, source: SOURCE }
      storeHumanBattle(records, labeled)
    }
    replaceFile(file, JSON.stringify(next))
    session = next
    position = state
  }

  async function resume() {
    if (!existsSync(file)) return
    const saved: Session = JSON.parse(readFileSync(file, 'utf8'))
    if (saved.catalog !== await catalogHash()) throw new Error('Catalog changed. Use archive before starting a new game.')
    let state = saved.initial
    for (const { action, owner, turn } of saved.inputs) {
      if (state.turn !== turn || owner !== nextPlayer(state)) throw new Error('Replay mismatch.')
      state = applyBattleAction(state, owner, action)
    }
    session = saved
    position = state
  }

  return async (input: string) => {
    const [cmd, ...args] = input.trim().split(/\s+/)
    if (cmd === COMMAND.HELP) return HELP
    if (cmd === COMMAND.DECKS) return decks.map(d => d.id + ' ' + d.heroId).join('\n')
    if (cmd === COMMAND.ARCHIVE) {
      if (!existsSync(file)) throw new Error('No active save.')
      renameSync(file, join(root, 'archive-' + crypto.randomUUID() + '.json'))
      session = undefined
      position = undefined

      return 'Save archived.'
    }
    if (cmd === COMMAND.EXTRACT) {
      if (!existsSync(records)) throw new Error('No finished games.')
      const { directory, manifest } = await extractHumanBattles(records, join(root, 'datasets'))

      return [directory, 'accepted=' + manifest.games, 'skipped=' + manifest.skipped.length,
        ...Object.entries(manifest.splits).map(([k, stats]) => k + '=' + stats.decisions)].join(' ')
    }
    if (!position || cmd === COMMAND.RESUME) await resume()
    if (cmd === COMMAND.START) {
      if (position && !position.result) throw new Error('Game in progress. Use resume.')
      if (args.length !== 2) throw new Error('start <deck> <foe>')
      const seed = randomSeed()
      const initial = createSimulationBattle([deckFor(args[0]), deckFor(args[1])], seed, PLAYER_INDICES[seed % PLAYER_INDICES.length])
      await save({ initial, catalog: await catalogHash(), inputs: [] }, initial)

      return show(initial)
    }

    if (!position || !session) throw new Error('No active game. Use start <deck> <foe>.')
    const state = position
    if (cmd === COMMAND.RESUME || cmd === COMMAND.STATE) return show(state, session.draft)
    const detail = details(state, cmd, args, PLAYER)
    if (detail !== undefined) return detail
    if (state.result) throw new Error('Game finished.')

    const selection = decide(state, input, session.draft)
    const next = { ...session, inputs: [...session.inputs], draft: selection.draft }
    const after = selection.action ? advance(state, selection.action, next.inputs) : state
    const output = show(after, next.draft, state)
    await save(next, after)

    return output
  }
}
