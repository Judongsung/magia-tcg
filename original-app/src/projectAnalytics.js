const safeRate = (numerator, denominator) => denominator > 0 ? numerator / denominator : null;
const round = (value, digits = 4) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

function emptyProjectRow(deck, projectCard = null) {
  return {
    deckId: deck.id,
    deckName: deck.name,
    faction: deck.faction || null,
    projectCardId: projectCard?.id || null,
    projectName: projectCard?.name || '프로젝트 없음',
    games: 0,
    wins: 0,
    startedGames: 0,
    startedWins: 0,
    completedGames: 0,
    completedWins: 0,
    startTurnTotal: 0,
    completionTurnTotal: 0,
    turnsToCompleteTotal: 0,
    progressTotal: 0,
    goalTotal: 0,
    completedAsFirst: 0,
    completedAsSecond: 0,
    gamesAsFirst: 0,
    gamesAsSecond: 0,
  };
}

export class ProjectAnalyticsAggregate {
  constructor(data) {
    this.data = data;
    this.rows = new Map();
    this.games = 0;
    this.turnTotal = 0;
    this.draws = 0;
  }

  projectCardForDeck(deck) {
    const cardMap = new Map(this.data.cards.map(card => [card.id, card]));
    for (const row of deck.cards || []) {
      const card = cardMap.get(row.cardId);
      if (card?.type === 'project' && Number(row.count) > 0) return card;
    }
    return null;
  }

  rowForDeck(deck) {
    if (!this.rows.has(deck.id)) this.rows.set(deck.id, emptyProjectRow(deck, this.projectCardForDeck(deck)));
    return this.rows.get(deck.id);
  }

  addMatch(result, decks) {
    this.games += 1;
    this.turnTotal += Number(result?.turns) || 0;
    if (result?.winner === 'draw') this.draws += 1;
    for (let playerIndex = 0; playerIndex < 2; playerIndex++) {
      const deck = decks[playerIndex];
      const row = this.rowForDeck(deck);
      const summary = result?.projects?.[playerIndex] || {};
      const won = result?.winner === playerIndex;
      row.games += 1;
      if (won) row.wins += 1;
      if (playerIndex === 0) row.gamesAsFirst += 1;
      else row.gamesAsSecond += 1;
      if (summary.started) {
        row.startedGames += 1;
        if (won) row.startedWins += 1;
        row.startTurnTotal += Number(summary.startedTurn) || 0;
        row.progressTotal += Number(summary.progress) || 0;
        row.goalTotal += Number(summary.goal) || 0;
      }
      if (summary.completed) {
        row.completedGames += 1;
        if (won) row.completedWins += 1;
        if (playerIndex === 0) row.completedAsFirst += 1;
        else row.completedAsSecond += 1;
        row.completionTurnTotal += Number(summary.completedTurn) || 0;
        row.turnsToCompleteTotal += Math.max(0, (Number(summary.completedTurn) || 0) - (Number(summary.startedTurn) || 0));
      }
    }
  }

  report() {
    const projects = [...this.rows.values()].map(row => {
      const baselineWinRate = safeRate(row.wins, row.games);
      const startedWinRate = safeRate(row.startedWins, row.startedGames);
      const completedWinRate = safeRate(row.completedWins, row.completedGames);
      return {
        ...row,
        baselineWinRate: round(baselineWinRate),
        startRate: round(safeRate(row.startedGames, row.games)),
        completionPerGame: round(safeRate(row.completedGames, row.games)),
        completionWhenStarted: round(safeRate(row.completedGames, row.startedGames)),
        startedWinRate: round(startedWinRate),
        completedWinRate: round(completedWinRate),
        completedWinImpact: round(completedWinRate === null || baselineWinRate === null ? null : completedWinRate - baselineWinRate),
        averageStartTurn: round(safeRate(row.startTurnTotal, row.startedGames), 2),
        averageCompletionTurn: round(safeRate(row.completionTurnTotal, row.completedGames), 2),
        averageTurnsFromStart: round(safeRate(row.turnsToCompleteTotal, row.completedGames), 2),
        averageProgressRatio: round(safeRate(row.progressTotal, row.goalTotal)),
        firstCompletionRate: round(safeRate(row.completedAsFirst, row.gamesAsFirst)),
        secondCompletionRate: round(safeRate(row.completedAsSecond, row.gamesAsSecond)),
        sampleReliable: row.startedGames >= 30,
      };
    }).sort((a, b) => b.completionWhenStarted - a.completionWhenStarted || a.deckName.localeCompare(b.deckName));
    return {
      games: this.games,
      playerGames: this.games * 2,
      draws: this.draws,
      averageTurns: this.games ? round(this.turnTotal / this.games, 2) : null,
      projects,
      generatedAt: new Date().toISOString(),
      methodology: {
        unit: 'player-game',
        startRate: 'projectStartedGames / deckGames',
        completionWhenStarted: 'projectCompletedGames / projectStartedGames',
        completedWinImpact: 'completedWinRate - deckBaselineWinRate',
        note: '완료 경기 승률차는 관측 상관관계이며 프로젝트의 순수한 인과 효과를 의미하지 않습니다.',
      },
    };
  }
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function projectAnalyticsToCsv(report) {
  const columns = [
    ['deckName', '덱'], ['projectCardId', '프로젝트 ID'], ['projectName', '프로젝트'], ['games', '경기'],
    ['baselineWinRate', '덱 승률'], ['startedGames', '착수 경기'], ['startRate', '착수율'],
    ['completedGames', '완료 경기'], ['completionPerGame', '경기당 완료율'], ['completionWhenStarted', '착수 후 완료율'],
    ['averageStartTurn', '평균 착수 턴'], ['averageCompletionTurn', '평균 완료 턴'], ['averageTurnsFromStart', '착수 후 소요 턴'],
    ['averageProgressRatio', '평균 종료 진행률'], ['completedWinRate', '완료 경기 승률'], ['completedWinImpact', '완료 승률차'],
    ['firstCompletionRate', '선공 완료율'], ['secondCompletionRate', '후공 완료율'], ['sampleReliable', '착수 표본 30경기 이상'],
  ];
  const lines = [columns.map(([, label]) => csvCell(label)).join(',')];
  for (const row of report.projects || []) lines.push(columns.map(([key]) => csvCell(row[key])).join(','));
  return lines.join('\n');
}
