import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import { catalogHash, type RecordedInput } from '../../../src/storage/battle/human.ts'
import { splitForSeed } from '../../ai-training/extract.ts'
import { replaceFile } from '../../development/localApi.node.ts'
import { decide, type Draft } from '../actions.ts'
import { advance, details, show } from '../session.ts'
import { CASE_FILE, type Puzzle } from './extract.ts'

const PROGRESS = 'answers.json'
const CMD = {
  NEXT: 'next', STATE: 'state', PROGRESS: 'progress', SUBMIT: 'submit', SKIP: 'skip', HELP: 'help',
} as const
export const CASE = 'case'

interface Answer {
  game: string
  step: number
  skipped: boolean
  inputs: RecordedInput[]
}
interface Progress {
  digest: string
  answers: Answer[]
  inputs: RecordedInput[]
  draft?: Draft | null
}

export async function loadCases(directory: string) {
  const raw = readFileSync(join(directory, CASE_FILE))
  const digest = createHash('sha256').update(raw).digest('hex')
  const batch: { catalog: string; cases: Puzzle[] } = JSON.parse(raw.toString())
  if (batch.catalog !== await catalogHash()) throw new Error('Catalog changed since extraction.')
  const path = join(directory, PROGRESS)
  const progress: Progress = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { digest, answers: [], inputs: [] }
  if (progress.digest !== digest || progress.answers.length > batch.cases.length) throw new Error('Case set mismatch.')
  const games = new Set<string>()
  for (const puzzle of batch.cases) {
    const s = puzzle.state
    if (games.has(puzzle.game) || splitForSeed(s.seed) !== TRAINING_SPLIT.TRAIN || s.phase !== BATTLE_PHASE.PLAYING ||
        s.pendingChoice || s.pendingSummon || s.result || s.players[s.active].deckId !== puzzle.deck) {
      throw new Error('Invalid or duplicate training position.')
    }
    games.add(puzzle.game)
  }
  for (const [index, answer] of progress.answers.entries()) {
    const puzzle = batch.cases[index]
    if (answer.game !== puzzle.game || answer.step !== puzzle.step) throw new Error('Answer order mismatch.')
  }

  return { cases: batch.cases, path, progress }
}

export function replayAnswer(start: BattleState, inputs: RecordedInput[], visit?: (state: BattleState, input: RecordedInput) => void) {
  let state = start
  for (const input of inputs) {
    if (state.result || state.turn !== start.turn || state.turn !== input.turn || decisionOwner(state) !== input.owner) {
      throw new Error('Answer left its decision turn.')
    }
    visit?.(state, input)
    state = applyBattleAction(state, input.owner, input.action)
  }

  return state
}

export async function caseSession(directory: string) {
  const batch = await loadCases(directory)
  let progress = batch.progress
  const current = () => batch.cases[progress.answers.length]
  let state = current() && replayAnswer(current().state, progress.inputs)

  function save(next: Progress) {
    replaceFile(batch.path, JSON.stringify(next))
    progress = next
  }

  return (input: string) => {
    const words = input.trim().split(/\s+/)
    if (words[0] === CASE) words.shift()
    const [cmd, ...args] = words
    if (cmd === CMD.HELP) return 'next | state | inspect | deck | grave | exile | submit | skip | progress | quit'
    const puzzle = current()
    if (cmd === CMD.PROGRESS || !puzzle) {
      const skipped = progress.answers.filter(a => a.skipped).length

      return 'Done ' + progress.answers.length + '/' + batch.cases.length + ', skipped ' + skipped
    }
    const start = puzzle.state
    const viewer = start.active
    const complete = state.result || state.turn !== start.turn
    const prompt = 'Turn complete. Submit or skip.'
    if (cmd === CMD.NEXT || cmd === CMD.STATE) {
      return 'Case ' + (progress.answers.length + 1) + '\n' + (complete ? prompt : show(state, progress.draft, undefined, viewer))
    }
    if (cmd === CMD.SUBMIT || cmd === CMD.SKIP) {
      const skipped = cmd === CMD.SKIP
      if (!skipped && (!progress.inputs.length || progress.draft || (!complete && (state.pendingChoice || state.pendingSummon)))) {
        throw new Error('Finish the action and its required choices first.')
      }
      const answer = { game: puzzle.game, step: puzzle.step, skipped, inputs: progress.inputs }
      save({ digest: progress.digest, inputs: [], answers: [...progress.answers, answer] })
      state = current()?.state

      return skipped ? 'Skipped' : 'Submitted'
    }
    if (complete) throw new Error(prompt)
    const detail = details(state, cmd, args, viewer)
    if (detail !== undefined) return detail

    const { action, draft } = decide(state, words.join(' '), progress.draft, viewer)
    const inputs = [...progress.inputs]
    const next = action ? advance(state, action, inputs, viewer) : state
    const output = next.result || next.turn !== start.turn ? prompt : show(next, draft, state, viewer)
    save({ ...progress, inputs, draft })
    state = next

    return output
  }
}
