const safeRate = (wins, games) => games > 0 ? wins / games : null;
const round = (value, digits = 4) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;

function makeRawCardRow(deck, cardId, copies = 0) {
  return {
    deckId: deck.id,
    deckName: deck.name,
    faction: deck.faction || null,
    cardId,
    copies,
    deckGames: 0,
    deckWins: 0,
    mulliganOffers: 0,
    mulliganKeeps: 0,
    normalDrawCount: 0,
    normalDrawTurnTotal: 0,
    normalDrawGames: 0,
    normalDrawWins: 0,
    seenGames: 0,
    seenWins: 0,
    playCount: 0,
    playTurnTotal: 0,
    playedGames: 0,
    playedWins: 0,
    handTurnTotalBeforePlay: 0,
    handTurnSamples: 0,
    heroDamage: 0,
    unitDamage: 0,
    healing: 0,
    statusStacksApplied: 0,
    unitsDestroyed: 0,
    equipmentDestroyed: 0,
    generatedCount: 0,
  };
}

function eventCardId(event) {
  return typeof event?.cardId === 'string' ? event.cardId : null;
}

export class MatchCardAnalytics {
  constructor(data, decks) {
    this.data = data;
    this.decks = decks;
    this.events = [];
    this.players = decks.map((deck, playerIndex) => ({
      playerIndex,
      deck,
      opening: new Map(),
      handEnteredTurn: new Map(),
      handCardId: new Map(),
      seenCards: new Set(),
      drawnCards: new Set(),
      playedCards: new Set(),
      perCard: new Map(),
    }));
  }

  row(playerIndex, cardId) {
    if (!Number.isInteger(playerIndex) || !cardId) return null;
    const player = this.players[playerIndex];
    if (!player) return null;
    if (!player.perCard.has(cardId)) {
      const copies = player.deck.cards?.find(row => row.cardId === cardId)?.count || 0;
      player.perCard.set(cardId, makeRawCardRow(player.deck, cardId, copies));
    }
    return player.perCard.get(cardId);
  }

  handle(event) {
    if (!event || !Number.isInteger(event.playerIndex ?? event.owner ?? event.sourceOwner)) return;
    this.events.push(event);
    const playerIndex = event.playerIndex ?? event.owner ?? event.sourceOwner;
    const player = this.players[playerIndex];
    if (!player) return;
    const cardId = eventCardId(event) || event.sourceCardId;
    const row = cardId ? this.row(playerIndex, cardId) : null;

    switch (event.type) {
      case 'mulliganOffered':
        player.opening.set(event.instanceId, event.cardId);
        player.handCardId.set(event.instanceId, event.cardId);
        if (row) row.mulliganOffers += 1;
        break;
      case 'mulliganDecision': {
        const decisionRow = this.row(playerIndex, event.cardId);
        if (decisionRow && !event.replaced) {
          decisionRow.mulliganKeeps += 1;
          player.seenCards.add(event.cardId);
          player.handEnteredTurn.set(event.instanceId, 0);
          player.handCardId.set(event.instanceId, event.cardId);
        } else if (event.replaced) {
          player.handEnteredTurn.delete(event.instanceId);
          player.handCardId.delete(event.instanceId);
        }
        break;
      }
      case 'cardEnteredHand':
        player.handEnteredTurn.set(event.instanceId, event.turn ?? 0);
        player.handCardId.set(event.instanceId, event.cardId);
        player.seenCards.add(event.cardId);
        if (event.acquisition === 'draw') {
          player.drawnCards.add(event.cardId);
          if (row) {
            row.normalDrawCount += 1;
            row.normalDrawTurnTotal += event.turn ?? 0;
          }
        }
        if (event.acquisition === 'generated' && row) row.generatedCount += 1;
        break;
      case 'cardPlayed': {
        if (!row) break;
        row.playCount += 1;
        row.playTurnTotal += event.turn ?? 0;
        player.playedCards.add(event.cardId);
        const entered = player.handEnteredTurn.get(event.instanceId);
        if (Number.isFinite(entered)) {
          row.handTurnTotalBeforePlay += Math.max(0, (event.turn ?? 0) - entered);
          row.handTurnSamples += 1;
        }
        player.handEnteredTurn.delete(event.instanceId);
        player.handCardId.delete(event.instanceId);
        break;
      }
      case 'damageApplied':
        if (row) {
          if (event.targetKind === 'hero') row.heroDamage += event.amount || 0;
          else row.unitDamage += event.amount || 0;
        }
        break;
      case 'healingApplied':
        if (row) row.healing += event.amount || 0;
        break;
      case 'statusApplied':
        if (row) row.statusStacksApplied += event.stacksAdded || 0;
        break;
      case 'unitDestroyed':
        if (row) row.unitsDestroyed += 1;
        break;
      case 'equipmentDestroyed':
        if (row) row.equipmentDestroyed += 1;
        break;
      default:
        break;
    }
  }

  finalize(winner, result, turns) {
    for (const player of this.players) {
      const won = winner === player.playerIndex;
      const isDraw = winner === 'draw';
      const deckCardIds = new Set((player.deck.cards || []).map(row => row.cardId));
      for (const cardId of player.perCard.keys()) deckCardIds.add(cardId);
      for (const cardId of deckCardIds) {
        const row = this.row(player.playerIndex, cardId);
        row.deckGames += 1;
        if (won) row.deckWins += 1;
        if (player.drawnCards.has(cardId)) {
          row.normalDrawGames += 1;
          if (won) row.normalDrawWins += 1;
        }
        if (player.seenCards.has(cardId)) {
          row.seenGames += 1;
          if (won) row.seenWins += 1;
        }
        if (player.playedCards.has(cardId)) {
          row.playedGames += 1;
          if (won) row.playedWins += 1;
        }
      }
      player.result = { won, isDraw, result, turns };
    }
    return this.players.flatMap(player => [...player.perCard.values()]);
  }
}

function mergeRawRow(target, source) {
  const additive = [
    'deckGames', 'deckWins', 'mulliganOffers', 'mulliganKeeps', 'normalDrawCount', 'normalDrawTurnTotal',
    'normalDrawGames', 'normalDrawWins', 'seenGames', 'seenWins', 'playCount', 'playTurnTotal', 'playedGames',
    'playedWins', 'handTurnTotalBeforePlay', 'handTurnSamples', 'heroDamage', 'unitDamage', 'healing',
    'statusStacksApplied', 'unitsDestroyed', 'equipmentDestroyed', 'generatedCount',
  ];
  for (const key of additive) target[key] += source[key] || 0;
  target.copies = Math.max(target.copies || 0, source.copies || 0);
}

export class CardAnalyticsAggregate {
  constructor(data) {
    this.data = data;
    this.rows = new Map();
    this.games = 0;
    this.turnTotal = 0;
    this.draws = 0;
  }

  addMatch(rows, { turns = 0, winner = null } = {}) {
    this.games += 1;
    this.turnTotal += turns || 0;
    if (winner === 'draw') this.draws += 1;
    for (const source of rows) {
      const key = `${source.deckId}::${source.cardId}`;
      if (!this.rows.has(key)) this.rows.set(key, { ...source });
      else mergeRawRow(this.rows.get(key), source);
    }
  }

  report() {
    const cardMap = new Map(this.data.cards.map(card => [card.id, card]));
    const cards = [...this.rows.values()].map(row => {
      const card = cardMap.get(row.cardId);
      const baselineWinRate = safeRate(row.deckWins, row.deckGames);
      const normalDrawWinRate = safeRate(row.normalDrawWins, row.normalDrawGames);
      const seenWinRate = safeRate(row.seenWins, row.seenGames);
      const playedWinRate = safeRate(row.playedWins, row.playedGames);
      const drawImpact = normalDrawWinRate === null || baselineWinRate === null ? null : normalDrawWinRate - baselineWinRate;
      const seenImpact = seenWinRate === null || baselineWinRate === null ? null : seenWinRate - baselineWinRate;
      const playImpact = playedWinRate === null || baselineWinRate === null ? null : playedWinRate - baselineWinRate;
      const excessWins = playImpact === null ? null : playImpact * row.playedGames;
      return {
        ...row,
        cardName: card?.name || row.cardId,
        cardType: card?.type || 'unknown',
        cost: card?.cost ?? null,
        baselineWinRate: round(baselineWinRate),
        mulliganKeepRate: round(safeRate(row.mulliganKeeps, row.mulliganOffers)),
        normalDrawWinRate: round(normalDrawWinRate),
        seenWinRate: round(seenWinRate),
        playedWinRate: round(playedWinRate),
        drawImpact: round(drawImpact),
        seenImpact: round(seenImpact),
        playImpact: round(playImpact),
        associatedExcessWins: round(excessWins, 3),
        averageDrawTurn: round(safeRate(row.normalDrawTurnTotal, row.normalDrawCount), 2),
        averagePlayTurn: round(safeRate(row.playTurnTotal, row.playCount), 2),
        averageHandTurnsBeforePlay: round(safeRate(row.handTurnTotalBeforePlay, row.handTurnSamples), 2),
        sampleReliable: row.playedGames >= 30,
      };
    });
    cards.sort((a, b) => (b.playedGames - a.playedGames) || ((b.playImpact ?? -99) - (a.playImpact ?? -99)) || a.cardName.localeCompare(b.cardName));
    return {
      games: this.games,
      playerGames: this.games * 2,
      draws: this.draws,
      averageTurns: this.games ? round(this.turnTotal / this.games, 2) : null,
      cards,
      generatedAt: new Date().toISOString(),
      methodology: {
        unit: 'player-game',
        playImpact: 'playedWinRate - deckBaselineWinRate',
        drawImpact: 'normalDrawWinRate - deckBaselineWinRate',
        note: '승률 차이는 관측 상관관계이며 카드의 순수 인과 효과를 의미하지 않습니다.',
      },
    };
  }
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function cardAnalyticsToCsv(report) {
  const columns = [
    ['deckName', '덱'], ['cardId', '카드 ID'], ['cardName', '카드'], ['cardType', '타입'], ['cost', '비용'],
    ['deckGames', '덱 경기'], ['baselineWinRate', '덱 승률'], ['mulliganOffers', '멀리건 제시'],
    ['mulliganKeepRate', '멀리건 유지율'], ['normalDrawGames', '일반 카드 뽑기 경기'], ['normalDrawWinRate', '카드 뽑기 승률'],
    ['drawImpact', '카드 뽑기 승률차'], ['seenGames', '손패 등장 경기'], ['seenWinRate', '등장 승률'],
    ['playedGames', '사용 경기'], ['playCount', '사용 횟수'], ['playedWinRate', '사용 승률'], ['playImpact', '사용 승률차'],
    ['associatedExcessWins', '관측 초과 승수'], ['averageDrawTurn', '평균 카드 뽑기 턴'], ['averagePlayTurn', '평균 사용 턴'],
    ['averageHandTurnsBeforePlay', '사용 전 손패 체류 턴'], ['heroDamage', '영웅 피해'], ['unitDamage', '하수인 피해'],
    ['healing', '회복'], ['statusStacksApplied', '상태 중첩 부여'], ['unitsDestroyed', '처치'],
    ['equipmentDestroyed', '장비 파괴'], ['sampleReliable', '표본 30경기 이상'],
  ];
  const lines = [columns.map(([, label]) => csvCell(label)).join(',')];
  for (const row of report.cards) lines.push(columns.map(([key]) => csvCell(row[key])).join(','));
  return lines.join('\n');
}
