import { BATTLE_ACTION } from '../../src/constants/battle/rules.ts'
import { average, byStart, groupBy, interval, SCREEN, screenCandidate, statistics, sum } from './paired.ts'
import { BOARD } from './position.ts'
import type { MatchAnalysis } from './compare.ts'
import type { createCritic } from './critic.ts'
import type { loadPolicy } from './policy.ts'
import type { counterfactual } from './rollouts.ts'

type Distribution = ReturnType<ReturnType<typeof loadPolicy>['evaluate']>
export type Detail = MatchAnalysis & {
  policy?: { before?: Distribution; after?: Distribution }
  value?: ReturnType<ReturnType<typeof createCritic>['branchValues']>
  tactic?: { turn: number; step: number; retained: boolean }
  rollout?: ReturnType<typeof counterfactual>
}

function behavior(rows: Detail[], side: 'a' | 'b') {
  const count = (type: string) => sum(rows.map(r => r[side].types[type] ?? 0))
  const face = sum(rows.map(r => r[side].face))
  const ends = sum(rows.map(r => r[side].ends))
  const attacks = count(BATTLE_ACTION.ATTACK)

  return { actions: Object.fromEntries(Object.values(BATTLE_ACTION).map(type => [type, count(type)])),
    face, attacks, heroShare: attacks ? face / attacks : null, ends,
    mana: ends ? sum(rows.map(r => r[side].mana)) / ends : null,
    hand: ends ? sum(rows.map(r => r[side].hand)) / ends : null }
}

function splitByBoard(rows: Detail[]) {
  return Object.values(BOARD).flatMap(board => {
    const atSplit = rows.filter(r => r.branch?.context.board === board)
    const first = atSplit.filter(r => r.owner === r.startingPlayer)
    const second = atSplit.filter(r => r.owner !== r.startingPlayer)
    const count = (games: Detail[]) => games.length ? statistics(games) : null

    return atSplit.length ? [{ board, first: count(first), second: count(second) }] : []
  })
}

export function summarize(rows: Detail[]) {
  if (!rows.length) throw new Error('No games to analyze')
  const starts = byStart(rows)
  const groups = groupBy(rows, r => r.opponent)
  const opponents = Object.entries(groups).map(([opponent, games]) =>
    ({ opponent, ...statistics(games), interval: interval(games) }))
  const tactics = rows.filter(r => r.tactic)
  const missed = tactics.filter(r => !r.tactic!.retained).length
  const sampled = rows.filter(r => r.rollout)
  const evaluated = rows.flatMap(r => r.value ? [r.value] : [])
  const boundaries = evaluated.flatMap(v => [v.a, v.b])
  const values = rows.flatMap(({ value }) => value && value.a.probability !== null && value.b.probability !== null
    ? [value.b.probability - value.a.probability] : [])
  const moves = groupBy(rows.filter(r => r.branch), ({ branch }) => branch!.a.type + ' → ' + branch!.b.type)
  const transitions = Object.entries(moves).map(([name, group]) => ({ name, ...statistics(group) }))
    .sort((a, b) => b.games - a.games)
  const probabilities = rows.flatMap(({ policy }) => {
    const a = policy?.before?.b, b = policy?.after?.b

    return a != null && b != null ? [b - a] : []
  })

  return { total: statistics(rows), opponents, starts, screen: screenCandidate(starts, missed),
    behavior: { before: behavior(rows, 'a'), after: behavior(rows, 'b') },
    transitions, boardAtSplit: splitByBoard(rows), rejoined: rows.filter(r => r.branch?.rejoined).length,
    tactics: { checked: tactics.length, missed },
    probability: { checked: probabilities.length, meanNewMoveShift: average(probabilities) },
    critic: { checked: values.length, skipped: rows.filter(r => r.value !== undefined).length - values.length,
      meanDelta: average(values), positive: values.filter(x => x > 0).length,
      forced: boundaries.filter(x => x.forcedSteps > 0).length, terminal: boundaries.filter(x => x.terminal).length,
      inverted: boundaries.filter(x => x.perspectiveChanged).length },
    rollouts: { checked: sampled.length, better: sampled.filter(r => r.rollout!.b > r.rollout!.a).length,
      worse: sampled.filter(r => r.rollout!.b < r.rollout!.a).length,
      meanDelta: average(sampled.map(r => r.rollout!.b - r.rollout!.a)) } }
}

const SCREEN_TEXT = {
  [SCREEN.UNPAIRED]: '선후공 쌍이 완전하지 않아 판정을 보류한다.',
  [SCREEN.SECOND_DROP]: '후공 승점률이 하락해 보류한다.',
  [SCREEN.TACTIC_LOSS]: '기존 승리 턴을 놓쳐 보류한다.',
  [SCREEN.NO_GAIN]: '전체 승점률이 오르지 않아 보류한다.',
  [SCREEN.CANDIDATE]: '다음 검증 후보로 분류한다. 채택 전 별도 시드와 전술 검사가 필요하다.',
}

const BOARD_TEXT = { [BOARD.BEHIND]: '열세', [BOARD.EVEN]: '경합', [BOARD.AHEAD]: '우위' }

function describeBoard(groups: ReturnType<typeof splitByBoard>) {
  if (!groups.length) return []
  const counts = (group: ReturnType<typeof statistics> | null) =>
    group ? `${group.games} / ${group.gain} / ${group.drop}` : '—'

  return ['## 첫 선택이 갈리기 직전의 전장', '',
    '| 판단자 기준 | 선공 판수 / 상승 / 하락 | 후공 판수 / 상승 / 하락 |',
    '|---|---:|---:|',
    ...groups.map(g => `| ${BOARD_TEXT[g.board]} | ${counts(g.first)} | ${counts(g.second)} |`),
    '', '하수인 수와 총공격력, 총생명력 중 두 항목이 앞서는 쪽을 우위로 분류했다. 수순이 같았던 경기는 제외했다.', '']
}

function describeStarts({ starts, screen }: ReturnType<typeof summarize>) {
  const lines = ['## 선후공별 비교', '', SCREEN_TEXT[screen], '']
  if (!starts) return lines
  const pct = (x: number) => (x * 100).toFixed(2)
  const { first, second, gap } = starts
  const row = (name: string, side: typeof first) =>
    `| ${name} | ${side.games} | ${pct(side.before / side.games)}% | ${pct(side.after / side.games)}% | ${pct(side.delta)} | ${side.interval.map(pct).join(' ~ ')} | ${side.gain} / ${side.drop} |`

  return [...lines,
    '| 차례 | 판수 | 기존 | 신규 | 차이 (%p) | 95% 구간 (%p) | 상승 / 하락 |',
    '|---|---:|---:|---:|---:|---:|---:|',
    row('선공', first), row('후공', second), '',
    `선공과 후공의 승점률 격차는 ${pct(gap.before)}%p에서 ${pct(gap.after)}%p로 바뀌었다. 격차 변화는 ${pct(gap.delta)}%p이고 95% 구간은 ${gap.interval.map(pct).join(' ~ ')}%p다.`,
    '후공 하락 판정은 관측 승점률을 기준으로 한다. 통과해도 후공 실력이 유지됐다고 확정할 수 없다.', '']
}

export function markdown(report: ReturnType<typeof summarize>) {
  const { total, opponents, behavior: { before, after }, tactics, probability, critic, rollouts } = report
  const pct = (x: number | null) => x === null ? '—' : (100 * x).toFixed(2)
  const n = (x: number | null) => x?.toFixed(2) ?? '—'
  const lines = [
    '# 대전 수순 비교', '',
    `기존 A와 신규 B의 같은 조건 ${total.games}판 중 ${total.changed}판에서 수순이 달라졌다. 승점 상승 ${total.gain}판, 하락 ${total.drop}판, 수순만 바뀐 경기는 ${total.sameScoreChanged}판이다.`,
    '', '| 상대 | 경기 | A 승점률 | B 승점률 | 차이 (%p) | 95% 구간 (%p) | 상승 | 하락 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    ...opponents.map(r => `| ${r.opponent} | ${r.games} | ${pct(r.before / r.games)}% | ${pct(r.after / r.games)}% | ${pct(r.delta)} | ${r.interval.map(pct).join(' ~ ')} | ${r.gain} | ${r.drop} |`),
    '', '무승부는 0.5점이다. 같은 덱과 시드를 묶어 구간별로 복원 추출했다. 학습 시드 간 편차는 포함하지 않는다.',
    '', ...describeStarts(report), ...describeBoard(report.boardAtSplit),
    '## 플레이 성향', '', '| 지표 | A | B |', '|---|---:|---:|',
    `| 공격 중 영웅 공격 비율 | ${pct(before.heroShare)}% | ${pct(after.heroShare)}% |`,
    `| 턴 종료 시 남은 마나 | ${n(before.mana)} | ${n(after.mana)} |`,
    `| 턴 종료 시 손패 수 | ${n(before.hand)} | ${n(after.hand)} |`,
    ...Object.keys(before.actions).map(key => `| ${key} | ${before.actions[key]} | ${after.actions[key]} |`),
    '', '## 자주 나온 첫 분기', '', '| A → B | 횟수 | 승점 상승 | 승점 하락 |', '|---|---:|---:|---:|',
    ...report.transitions.slice(0, 10).map(r => `| ${r.name} | ${r.games} | ${r.gain} | ${r.drop} |`),
    '', `첫 분기가 있던 경기 중 ${report.rejoined}판은 해당 턴을 마칠 때 같은 상태에 도달했다. 후속 선택도 달라질 수 있어 첫 행동이 승패를 결정했다고 해석할 수 없다.`, '',
  ]
  if (probability.checked) lines.push(`- 두 모델에서 모두 채점한 ${probability.checked}개 분기에서 B 행동의 평균 확률 변화는 ${pct(probability.meanNewMoveShift)}%p다. 점수로 환산한 분포이며 실전은 최고점 행동을 사용한다.`)
  if (tactics.checked) lines.push(`- A가 같은 조건에서 재현한 승리 턴 ${tactics.checked}개 중 B가 놓친 턴은 ${tactics.missed}개다.`)
  if (critic.checked || critic.skipped) lines.push(
    `- 다음 선택 시점까지 비교한 ${critic.checked}개 분기에서 B의 평균 예상 승점률 차이는 ${pct(critic.meanDelta)}%p다. 제외된 분기는 ${critic.skipped}개다.`,
    `- 양쪽 행동 이후 강제 수순 진행 ${critic.forced}건, 종료 결과 사용 ${critic.terminal}건, 상대 관점 환산 ${critic.inverted}건이다. 항목은 겹칠 수 있다. 실제 학습 보상과 구분한다.`)
  if (rollouts.checked) lines.push(`- 승점이 바뀐 분기 ${rollouts.checked}개에서 첫 행동을 달리하고 같은 정책으로 재대전했다. B 우세 ${rollouts.better}개, A 우세 ${rollouts.worse}개, 동률 ${rollouts.checked - rollouts.better - rollouts.worse}개다. 선택된 표본이라 전체 승률로 일반화할 수 없다.`)
  lines.push('', '[실행 조건과 통계](summary.json) · [경기별 분기](games.jsonl)', '')

  return lines.join('\n')
}
