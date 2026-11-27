import { GameEngine } from './engine.js';
import { deepClone } from './storage.js';
import { MatchCardAnalytics, CardAnalyticsAggregate } from './analytics.js';
import { ProjectAnalyticsAggregate } from './projectAnalytics.js';

export const SECOND_PLAYER_BONUS_VARIANTS = [
  { id: 'none', label: '보상 없음' },
  { id: 'manaToken', label: '마나 결정 1장' },
  { id: 'heroPowerDiscount', label: '첫 영웅 능력 비용 -1' },
  { id: 'maxManaAdjustment', label: '첫 턴 최대 마나 +1' },
];

async function yieldToHost() {
  await new Promise(resolve => setTimeout(resolve, 0));
}

export async function playAutomatedMatch(data, firstDeck, secondDeck, {
  seed = 1,
  maxTurns = 240,
  secondPlayerBonus = data?.settings?.secondPlayerBonus || 'none',
  analyticsCollector = null,
  aiDifficulty = 'hard',
} = {}) {
  const matchData = deepClone(data);
  matchData.settings.secondPlayerBonus = secondPlayerBonus;
  const game = new GameEngine(matchData, deepClone(firstDeck), deepClone(secondDeck), {
    seed,
    recordActions: false,
    requestTarget: async candidates => candidates[0] || null,
    present: async () => {},
    analytics: analyticsCollector ? event => analyticsCollector.handle(event) : () => {},
    aiDifficulty,
  });

  await game.start({ manualMulligan: true });
  await game.resolveMulligan(0, game.chooseAiMulligan(0));
  await game.resolveMulligan(1, game.chooseAiMulligan(1));

  let automatedTurns = 0;
  while (!game.isGameOver() && automatedTurns < maxTurns) {
    await game.runAutomatedTurn(game.state.active);
    automatedTurns += 1;
  }
  if (!game.isGameOver()) {
    throw new Error(`자동 대전이 ${maxTurns}턴 안에 종료되지 않았습니다.`);
  }
  const analyticsRows = analyticsCollector
    ? analyticsCollector.finalize(game.state.winner, deepClone(game.state.result), game.state.turn)
    : null;
  const projects = game.state.players.map((player, playerIndex) => {
    const entry = player.project;
    const card = entry ? game.card(entry.cardId) : null;
    const goal = Math.max(0, Number(card?.project?.goal) || 0);
    return {
      playerIndex,
      deckId: player.deckId,
      cardId: entry?.cardId || null,
      projectName: card?.name || null,
      started: Boolean(entry),
      completed: Boolean(entry?.completed),
      startedTurn: Number.isFinite(entry?.startedTurn) ? entry.startedTurn : null,
      completedTurn: Number.isFinite(entry?.completedTurn) ? entry.completedTurn : null,
      progress: Math.max(0, Number(entry?.progress) || 0),
      goal,
      progressRatio: goal > 0 ? Math.min(1, Math.max(0, (Number(entry?.progress) || 0) / goal)) : 0,
    };
  });
  return {
    winner: game.state.winner,
    result: deepClone(game.state.result),
    turns: game.state.turn,
    seed: game.seed,
    firstDeckId: firstDeck.id,
    secondDeckId: secondDeck.id,
    secondPlayerBonus,
    aiDifficulty,
    mulligan: deepClone(game.state.mulligan),
    analyticsRows,
    projects,
  };
}

export async function simulateFirstSecondStats(data, deckA, deckB, {
  games = 100,
  seed = 0x16000000,
  maxTurns = 240,
  yieldEvery = 0,
  onProgress = null,
  secondPlayerBonus = data?.settings?.secondPlayerBonus || 'none',
} = {}) {
  if (!Number.isInteger(games) || games < 2 || games > 10000) {
    throw new Error('시뮬레이션 판수는 2~10000 사이의 정수여야 합니다.');
  }
  const deckStats = new Map();
  const ensureDeck = deck => {
    if (!deckStats.has(deck.id)) {
      deckStats.set(deck.id, {
        id: deck.id,
        name: deck.name,
        wins: 0,
        games: 0,
        asFirst: { games: 0, wins: 0 },
        asSecond: { games: 0, wins: 0 },
      });
    }
    return deckStats.get(deck.id);
  };
  ensureDeck(deckA);
  ensureDeck(deckB);

  let firstWins = 0;
  let secondWins = 0;
  let draws = 0;
  let turnTotal = 0;

  for (let index = 0; index < games; index++) {
    const swapped = index % 2 === 1;
    const firstDeck = swapped ? deckB : deckA;
    const secondDeck = swapped ? deckA : deckB;
    const result = await playAutomatedMatch(data, firstDeck, secondDeck, {
      seed: (seed + index) >>> 0,
      maxTurns,
      secondPlayerBonus,
    });
    turnTotal += result.turns;
    const first = ensureDeck(firstDeck);
    const second = ensureDeck(secondDeck);
    first.games += 1;
    first.asFirst.games += 1;
    second.games += 1;
    second.asSecond.games += 1;

    if (result.winner === 0) {
      firstWins += 1;
      first.wins += 1;
      first.asFirst.wins += 1;
    } else if (result.winner === 1) {
      secondWins += 1;
      second.wins += 1;
      second.asSecond.wins += 1;
    } else {
      draws += 1;
    }

    onProgress?.({ completed: index + 1, total: games });
    if (yieldEvery > 0 && (index + 1) % yieldEvery === 0) await yieldToHost();
  }

  return {
    games,
    secondPlayerBonus,
    firstWins,
    secondWins,
    draws,
    firstWinRate: firstWins / games,
    secondWinRate: secondWins / games,
    averageTurns: turnTotal / games,
    balanceDistance: Math.abs(firstWins / games - 0.5),
    decks: [...deckStats.values()].map(entry => ({
      ...entry,
      winRate: entry.games ? entry.wins / entry.games : 0,
    })),
  };
}

export async function simulateSecondPlayerBonusExperiments(data, deckA, deckB, {
  gamesPerVariant = 50,
  seed = 0x17000000,
  maxTurns = 240,
  yieldEvery = 0,
  onProgress = null,
  variants = SECOND_PLAYER_BONUS_VARIANTS,
} = {}) {
  if (!Array.isArray(variants) || !variants.length) throw new Error('후공 보상 실험 후보가 필요합니다.');
  const total = gamesPerVariant * variants.length;
  let completedOffset = 0;
  const results = [];
  for (let index = 0; index < variants.length; index++) {
    const variant = variants[index];
    const stats = await simulateFirstSecondStats(data, deckA, deckB, {
      games: gamesPerVariant,
      seed,
      maxTurns,
      yieldEvery,
      secondPlayerBonus: variant.id,
      onProgress: progress => onProgress?.({
        completed: completedOffset + progress.completed,
        total,
        variant: variant.id,
        variantLabel: variant.label,
      }),
    });
    results.push({ ...stats, id: variant.id, label: variant.label });
    completedOffset += gamesPerVariant;
  }
  const ranked = [...results].sort((a, b) => a.balanceDistance - b.balanceDistance || a.averageTurns - b.averageTurns);
  return {
    gamesPerVariant,
    totalGames: total,
    results,
    recommendation: ranked[0]?.id || null,
    recommendationLabel: ranked[0]?.label || null,
  };
}


export async function simulateCardAnalytics(data, deckA, deckB, {
  games = 200,
  seed = 0x20000000,
  maxTurns = 240,
  yieldEvery = 0,
  onProgress = null,
  secondPlayerBonus = data?.settings?.secondPlayerBonus || 'none',
} = {}) {
  if (!Number.isInteger(games) || games < 2 || games > 10000) {
    throw new Error('카드 통계 시뮬레이션 판수는 2~10000 사이의 정수여야 합니다.');
  }
  const aggregate = new CardAnalyticsAggregate(data);
  for (let index = 0; index < games; index++) {
    const swapped = index % 2 === 1;
    const firstDeck = swapped ? deckB : deckA;
    const secondDeck = swapped ? deckA : deckB;
    const collector = new MatchCardAnalytics(data, [firstDeck, secondDeck]);
    const result = await playAutomatedMatch(data, firstDeck, secondDeck, {
      seed: (seed + index) >>> 0,
      maxTurns,
      secondPlayerBonus,
      analyticsCollector: collector,
    });
    aggregate.addMatch(result.analyticsRows || [], { turns: result.turns, winner: result.winner });
    onProgress?.({ completed: index + 1, total: games });
    if (yieldEvery > 0 && (index + 1) % yieldEvery === 0) await yieldToHost();
  }
  return aggregate.report();
}


export async function simulateProjectAnalytics(data, deckA, deckB, {
  games = 100,
  seed = 0x50200000,
  maxTurns = 240,
  yieldEvery = 0,
  onProgress = null,
  secondPlayerBonus = data?.settings?.secondPlayerBonus || 'none',
  aiDifficulty = 'hard',
} = {}) {
  if (!Number.isInteger(games) || games < 2 || games > 10000) {
    throw new Error('프로젝트 통계 시뮬레이션 판수는 2~10000 사이의 정수여야 합니다.');
  }
  const aggregate = new ProjectAnalyticsAggregate(data);
  for (let index = 0; index < games; index++) {
    const swapped = index % 2 === 1;
    const firstDeck = swapped ? deckB : deckA;
    const secondDeck = swapped ? deckA : deckB;
    const result = await playAutomatedMatch(data, firstDeck, secondDeck, {
      seed: (seed + index) >>> 0,
      maxTurns,
      secondPlayerBonus,
      aiDifficulty,
    });
    aggregate.addMatch(result, [firstDeck, secondDeck]);
    onProgress?.({ completed: index + 1, total: games });
    if (yieldEvery > 0 && (index + 1) % yieldEvery === 0) await yieldToHost();
  }
  return aggregate.report();
}
