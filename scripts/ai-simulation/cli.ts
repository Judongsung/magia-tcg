import { SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { decks } from '../../src/data/decks/index.ts'
import { isValidSeed } from '../../src/game/battle/random.ts'
import type { PlayerIndex } from '../../src/game/battle/types.ts'
import { FIRST, targetSlot } from './seating.ts'
import { compareBeamExperiments, compareDeckSuite, compareSearch, compareWeights } from './compare.ts'
import { runPattern } from './pattern/run.ts'
import { compareTempo, compareTempoParts } from './tempo.ts'
import { diagnoseBeam } from './diagnoseBeam.ts'
import { reportDeckEstimates } from './observe.ts'
import { saveMatch, startLog, verifyLog } from './logs.ts'
import { simulateMatch } from './match.ts'

const COMMAND = { LIST: 'list', RUN: 'run', REPLAY: 'replay', REMATCH: 'rematch', COMPARE: 'compare', OBSERVE: 'observe', STRATEGIES: 'strategies', SUITE: 'suite', BEAM_STUDY: 'beam-study', DIAGNOSE: 'diagnose-beam', TEMPO: 'tempo', TEMPO_PARTS: 'tempo-parts', PATTERN: 'pattern' } as const
const ALL_OPPONENTS = 'all'
const DEFAULT_SEEDS = Array.from({ length: 10 }, (_, index) => 44 + 9973 * index)
const USAGE = [
  'npm run ai:simulate -- list',
  'npm run ai:simulate -- run <대상 덱> <상대 덱 ID 목록 또는 all> [시드 목록] [both|target|opponent]',
  'npm run ai:simulate -- replay <실행 디렉토리> <경기 번호>',
  'npm run ai:simulate -- rematch <실행 디렉토리> <경기 번호>',
  'npm run ai:simulate -- observe <실행 디렉토리> <경기 번호> <관찰자 0|1>',
  'observe는 공개된 사용·정체 공개 기록을 현재 프리셋과 비교합니다. other는 목록 밖 덱의 상대 가중치입니다.',
  'npm run ai:simulate -- tempo-parts [시드 목록]  (좌석·선후공 교차, 아군 공격력과 교환 손실 항 분리 검증)',
  'npm run ai:simulate -- tempo [시드 목록]  (기존 성향 조정과 tempo를 비교한 뒤 별도 덱과 시드로 검증)',
  'npm run ai:simulate -- pattern [설정 JSON 파일]',
  '기본 method는 coordinate입니다. 두 축 동시 탐색은 method: "pairwise", 기존 방식과의 독립 시드 비교는 compareMethods: true로 설정합니다.',
  '탐색 예: {"strategy":"beam-combined","weights":["FACE_DAMAGE"],"rounds":3}. 기본 탐색 시드는 6개입니다.',
  '고정 후보 검증 예: {"strategy":"beam-combined","fixedCandidate":{"FACE_DAMAGE":0.35},"seeds":[172931,284093]}. 지정한 시드를 바로 검증에 씁니다.',
  '양측의 기본 탐색 방식과 예산은 같습니다. 상대 방식만 바꾸려면 opponentStrategy를 지정합니다. 쌍별 결과는 pattern.json에 기록합니다.',
  'npm run ai:simulate -- diagnose-beam <덱별 실행 디렉토리>',
  'npm run ai:simulate -- beam-study <시드 목록>',
  'npm run ai:simulate -- suite [시드 목록]  (네 덱의 단일 행동·빔·후속 선택·후보 추출·결합 전략 비교)',
  'npm run ai:simulate -- suite <시드 목록> standard-attack-threat  (단일 행동 AI의 영웅 피격 위험 추정 비교)',
  'npm run ai:simulate -- strategies <기준 실행 디렉토리>',
  'strategies는 단일 행동 AI와 기본형 빔 탐색의 승점, 판단 시간, 탐색 횟수를 comparison.json에 기록합니다.',
  'npm run ai:simulate -- compare <기준 실행 디렉토리> [가중치 후보 JSON 파일]',
  'compare는 기준 실행의 덱과 시드로 선후공을 비교하고, 1위 후보를 별도 시드에서 검증해 comparison.json에 기록합니다.',
  '후보 JSON 예: [{"name":"more-pressure","weights":{"FACE_DAMAGE":0.6}}]. 생략하면 기본 후보 3개를 비교합니다.',
  '예: npm run ai:simulate -- run hellfire-joshua "deck-empire,hellfire-hanna" "44,10017" both',
  '기본값: 기존 밸런스 측정용 시드 10개, 각 시드에서 선공·후공 한 번씩. 게임 번호는 1부터 시작합니다.',
].join('\n')

function findDeck(id: string) {
  const deck = decks.find(entry => entry.id === id)

  if (!deck) throw new Error(`Unknown preset: ${id}. Use the list command to see available decks.`)

  return deck
}

function formatResults(results: { wins: number; losses: number; draws: number; failures: number }) {
  const { wins, losses, draws, failures } = results
  const completed = wins + losses + draws
  const rate = completed ? `${(100 * wins / completed).toFixed(1)}%` : '—'

  return `${wins}승 ${losses}패 ${draws}무 · 승률 ${rate} · 실패 ${failures}`
}

function run(args: string[]) {
  const [targetId, opponentIds, seedList, first = FIRST.BOTH] = args

  if (!targetId || !opponentIds || args.length > 4) throw new Error(USAGE)
  if (!Object.values<string>(FIRST).includes(first)) throw new Error(USAGE)

  const target = findDeck(targetId)
  const opponents = opponentIds === ALL_OPPONENTS ? decks.filter(deck => deck.id !== targetId)
    : [...new Set(opponentIds.split(/,|\s+/))].map(findDeck)
  const seeds = seedList === undefined ? DEFAULT_SEEDS : [...new Set(seedList.split(/,|\s+/).map(value => {
    if (!/^\d+$/.test(value) || !isValidSeed(Number(value))) throw new Error(`Invalid seed: ${value}`)

    return Number(value)
  }))]
  const directory = startLog([...new Set([target, ...opponents])], { target: target.id, opponents: opponents.map(deck => deck.id), seeds, first })
  const total = { wins: 0, losses: 0, draws: 0, failures: 0 }
  let matchId = 0

  console.log(`로그: ${directory}`)
  for (const opponent of opponents) {
    const slot = targetSlot(target, opponent)
    const pair = slot === 0 ? [target, opponent] as const : [opponent, target] as const
    const otherSlot = slot === 0 ? 1 : 0
    const starters: PlayerIndex[] = first === FIRST.BOTH ? [slot, otherSlot] : [first === FIRST.TARGET ? slot : otherSlot]
    const counts = { wins: 0, losses: 0, draws: 0, failures: 0 }

    for (const seed of seeds) {
      for (const startingPlayer of starters) {
        const { match, actions } = simulateMatch(pair, { matchId: ++matchId, deckIds: [pair[0].id, pair[1].id], seed, startingPlayer })

        saveMatch(directory, match, actions)
        if (!match.result) {
          counts.failures++
          process.exitCode = 1
          console.error(`경기 ${matchId} 실패: ${match.error}`)
        } else if (match.result.winner === null) counts.draws++
        else if (match.result.winner === slot) counts.wins++
        else counts.losses++
      }
    }
    total.wins += counts.wins
    total.losses += counts.losses
    total.draws += counts.draws
    total.failures += counts.failures
    console.log(`${target.id} vs ${opponent.id} · ${formatResults(counts)}`)
  }
  console.log(`전체 ${matchId}경기 · ${formatResults(total)}`)
}

async function verify(args: string[], compareAi: boolean) {
  const [directory, number] = args
  const id = Number(number)

  if (args.length !== 2 || !Number.isSafeInteger(id) || id <= 0) throw new Error(USAGE)

  const match = await verifyLog(directory, id, compareAi)

  console.log(`경기 ${id} · ${match.actionCount}개 행동 · ${match.turns}턴 · ${match.error ? '실패 전까지 재현' : '최종 상태 일치'}`)
  if (match.error) console.error(match.error)
}

const commands: Record<string, (args: string[]) => void | Promise<void>> = {
  [COMMAND.LIST]: () => console.log(decks.map(deck => deck.id).join('\n')),
  [COMMAND.RUN]: run,
  async [COMMAND.OBSERVE](args) {
    const [directory, number, side] = args
    const id = Number(number)

    if (args.length !== 3 || !Number.isSafeInteger(id) || id <= 0 || !/^[01]$/.test(side)) throw new Error(USAGE)

    await reportDeckEstimates(directory, id, Number(side) as PlayerIndex)
  },
  [COMMAND.PATTERN](args) {
    if (args.length > 1) throw new Error(USAGE)

    const report = runPattern(args[0])

    if (!report.passedTactics) process.exitCode = 1
  },
  [COMMAND.TEMPO](args) {
    if (args.length > 1 || (args.length && !/^\d+(?:[,\s]+\d+)*$/.test(args[0]))) throw new Error(USAGE)

    compareTempo(args[0]?.split(/[,\s]+/).map(Number))
  },
  [COMMAND.TEMPO_PARTS](args) {
    if (args.length > 1 || (args.length && !/^\d+(?:[,\s]+\d+)*$/.test(args[0]))) throw new Error(USAGE)

    compareTempoParts(args[0]?.split(/[,\s]+/).map(Number))
  },
  async [COMMAND.DIAGNOSE](args) {
    if (args.length !== 1) throw new Error(USAGE)

    await diagnoseBeam(args[0])
  },
  [COMMAND.BEAM_STUDY](args) {
    if (args.length !== 1 || !/^\d+(?:[,\s]+\d+)*$/.test(args[0])) throw new Error(USAGE)

    compareBeamExperiments(args[0].split(/[,\s]+/).map(Number))
  },
  [COMMAND.SUITE](args) {
    const candidate = Object.values(SEARCH_POLICY).find(policy => policy === args[1])

    if (args.length > 2 || (args.length === 2 && !candidate)) throw new Error(USAGE)
    if (args.length && !/^\d+(?:[,\s]+\d+)*$/.test(args[0])) throw new Error(USAGE)

    compareDeckSuite(args[0]?.split(/[,\s]+/).map(Number), candidate)
  },
  [COMMAND.STRATEGIES](args) {
    if (args.length !== 1) throw new Error(USAGE)

    compareSearch(args[0])
  },
  [COMMAND.COMPARE](args) {
    if (!args.length || args.length > 2) throw new Error(USAGE)

    compareWeights(args[0], args[1])
  },
  [COMMAND.REPLAY]: args => verify(args, false),
  [COMMAND.REMATCH]: args => verify(args, true),
}

const [command, ...args] = process.argv.slice(2)

try {
  if (!command) console.log(USAGE)
  else if (Object.hasOwn(commands, command)) await commands[command](args)
  else throw new Error(USAGE)
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
