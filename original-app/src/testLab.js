import { GameEngine } from './engine.js';
import { deepClone, resolveDeckHero, inferHeroFaction, inferDeckFaction } from './storage.js';
import { normalizeStatusStore } from './status.js';

export const TEST_SCENARIO_FORMAT = 'magia-tcg-test-scenario';
export const TEST_SCENARIO_VERSION = 1;
export const TEST_SCENARIO_STORAGE_KEY = 'magia-tcg-test-scenarios-v1';

const clampInt = (value, min, max, fallback = min) => {
  const parsed = Math.trunc(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
};

const blankStats = () => ({
  cardsPlayed: 0,
  unitsPlayed: 0,
  spellsPlayed: 0,
  heroPowerUses: 0,
  unitsDestroyed: 0,
  cardsDrawn: 0,
  cardsCreated: 0,
  cardsExiled: 0,
  unitsSummoned: 0,
  unitsResurrected: 0,
  equipmentPlayed: 0,
  equipmentDestroyed: 0,
  linksCreated: 0,
  repairsPerformed: 0,
});

function compatibleDeckForHero(data, heroId, fallbackIndex = 0) {
  const hero = data.heroes.find(candidate => candidate.id === heroId) || data.heroes[fallbackIndex] || data.heroes[0];
  const faction = inferHeroFaction(hero);
  const source = data.decks.find(deck => inferDeckFaction(deck) === faction)
    || data.decks[fallbackIndex]
    || data.decks[0];
  if (!source || !hero) throw new Error('테스트 보드에 사용할 기본 덱 또는 영웅이 없습니다.');
  const deck = deepClone(source);
  deck.faction = faction;
  deck.heroId = hero.id;
  delete deck.defaultHeroId;
  delete deck.allowedHeroIds;
  return deck;
}

export function createDefaultTestScenario(data) {
  const firstDeck = data.decks[0];
  const secondDeck = data.decks[1] || firstDeck;
  const firstHero = resolveDeckHero(firstDeck, data) || data.heroes[0];
  const secondHero = resolveDeckHero(secondDeck, data) || data.heroes[1] || firstHero;
  const player = hero => ({
    heroId: hero.id,
    heroHealth: hero.maxHealth,
    heroStatuses: {},
    mana: 10,
    maxMana: 10,
    stats: blankStats(),
    zones: { hand: [], deck: [], graveyard: [], exile: [] },
    board: Array(data.settings.boardSlots || 5).fill(null),
  });
  return {
    format: TEST_SCENARIO_FORMAT,
    scenarioVersion: TEST_SCENARIO_VERSION,
    name: '새 카드 효과 테스트',
    seed: 290001,
    active: 0,
    turn: 1,
    players: [player(firstHero), player(secondHero)],
  };
}

function normalizeBoardEntry(data, raw, slot) {
  if (!raw) return null;
  const card = data.cards.find(candidate => candidate.id === raw.cardId && candidate.type === 'unit');
  if (!card) throw new Error(`보드 ${slot + 1}번 칸의 하수인 ${raw.cardId || '(없음)'}을 찾을 수 없습니다.`);
  const maxHealth = clampInt(raw.maxHealth ?? card.health, 1, 999, card.health);
  return {
    cardId: card.id,
    attack: clampInt(raw.attack ?? card.attack, 0, 999, card.attack),
    health: clampInt(raw.health ?? maxHealth, 0, maxHealth, maxHealth),
    maxHealth,
    tags: Array.isArray(raw.tags) ? [...new Set(raw.tags.map(String))] : [...(card.tags || [])],
    statuses: normalizeStatusStore(raw.statuses || {}),
    canAttack: raw.canAttack === true,
    attacked: raw.attacked === true,
    equipment: Array.isArray(raw.equipment) ? raw.equipment.map(String) : [],
    links: Array.isArray(raw.links) ? raw.links.map(String) : [],
  };
}

export function normalizeTestScenario(data, input) {
  if (!input || typeof input !== 'object') throw new Error('테스트 시나리오가 객체가 아닙니다.');
  if (input.format && input.format !== TEST_SCENARIO_FORMAT) throw new Error('지원하지 않는 테스트 시나리오 형식입니다.');
  const fallback = createDefaultTestScenario(data);
  const scenario = deepClone(fallback);
  scenario.name = String(input.name || fallback.name).slice(0, 100);
  scenario.seed = clampInt(input.seed, 1, 0xffffffff, fallback.seed);
  scenario.active = input.active === 1 ? 1 : 0;
  scenario.turn = clampInt(input.turn, 0, 100000, 1);
  const cardIds = new Set(data.cards.map(card => card.id));
  for (let owner = 0; owner < 2; owner++) {
    const raw = input.players?.[owner] || {};
    const hero = data.heroes.find(candidate => candidate.id === raw.heroId) || data.heroes.find(candidate => candidate.id === fallback.players[owner].heroId);
    if (!hero) throw new Error(`${owner + 1}번 플레이어의 영웅을 찾을 수 없습니다.`);
    const target = scenario.players[owner];
    target.heroId = hero.id;
    target.heroHealth = clampInt(raw.heroHealth ?? hero.maxHealth, 0, hero.maxHealth, hero.maxHealth);
    target.heroStatuses = normalizeStatusStore(raw.heroStatuses || {});
    target.maxMana = clampInt(raw.maxMana, 0, 10, 10);
    target.mana = clampInt(raw.mana, 0, 10, target.maxMana);
    target.stats = { ...blankStats() };
    for (const key of Object.keys(target.stats)) target.stats[key] = clampInt(raw.stats?.[key], 0, 999999, 0);
    for (const zone of ['hand', 'deck', 'graveyard', 'exile']) {
      const ids = Array.isArray(raw.zones?.[zone]) ? raw.zones[zone].map(String) : [];
      const missing = ids.find(id => !cardIds.has(id));
      if (missing) throw new Error(`${owner + 1}번 플레이어의 ${zone}에 존재하지 않는 카드 ${missing}이 있습니다.`);
      target.zones[zone] = ids.slice(0, zone === 'hand' ? 10 : 300);
    }
    const board = Array(data.settings.boardSlots || 5).fill(null);
    for (let slot = 0; slot < board.length; slot++) board[slot] = normalizeBoardEntry(data, raw.board?.[slot], slot);
    target.board = board;
  }
  return scenario;
}

export function createTestEngine(data, inputScenario, hooks = {}) {
  const scenario = normalizeTestScenario(data, inputScenario || createDefaultTestScenario(data));
  const events = hooks.events || [];
  const deckA = compatibleDeckForHero(data, scenario.players[0].heroId, 0);
  const deckB = compatibleDeckForHero(data, scenario.players[1].heroId, 1);
  const engine = new GameEngine(data, deckA, deckB, {
    seed: scenario.seed,
    recordActions: false,
    testMode: true,
    requestTarget: hooks.requestTarget || (async candidates => candidates[0] || null),
    onChange: hooks.onChange || (() => {}),
    present: async event => {
      events.push({ channel: 'presentation', ...deepClone(event) });
      await hooks.present?.(event);
    },
    analytics: event => {
      events.push({ channel: 'analytics', ...deepClone(event) });
      hooks.analytics?.(event);
    },
  });
  engine.testEvents = events;
  engine.state.started = true;
  engine.state.phase = 'playing';
  engine.state.active = scenario.active;
  engine.state.turn = scenario.turn;
  engine.state.winner = null;
  engine.state.result = null;
  engine.state.log = [];
  engine.state.mulligan = { resolved: [true, true], replaced: [0, 0] };
  engine.state.secondPlayerBonus.applied = true;

  for (let owner = 0; owner < 2; owner++) {
    const source = scenario.players[owner];
    const player = engine.player(owner);
    const hero = data.heroes.find(candidate => candidate.id === source.heroId);
    player.hero = { ...deepClone(hero), health: source.heroHealth, powerUsed: false, statuses: normalizeStatusStore(source.heroStatuses || {}) };
    player.mana = source.mana;
    player.maxMana = source.maxMana;
    player.fatigue = 0;
    player.stats = { ...blankStats(), ...deepClone(source.stats) };
    player.deck = [...source.zones.deck].reverse().map(cardId => engine.makeZoneCard(cardId, owner, undefined, 'deck'));
    player.hand = source.zones.hand.map(cardId => engine.makeZoneCard(cardId, owner, undefined, 'hand'));
    player.graveyard = source.zones.graveyard.map(cardId => engine.makeZoneCard(cardId, owner, undefined, 'graveyard'));
    player.exile = source.zones.exile.map(cardId => engine.makeZoneCard(cardId, owner, undefined, 'exile'));
    player.board = Array(data.settings.boardSlots || 5).fill(null);
    for (let slot = 0; slot < player.board.length; slot++) {
      const raw = source.board[slot];
      if (!raw) continue;
      const unit = engine.makeUnit(raw.cardId, owner);
      unit.statuses = normalizeStatusStore(raw.statuses || {});
      unit.tags = [...raw.tags];
      unit.canAttack = raw.canAttack;
      unit.attacked = raw.attacked;
      player.board[slot] = unit;
    }
  }

  engine.recalculateAuras();
  for (let owner = 0; owner < 2; owner++) {
    const source = scenario.players[owner];
    const player = engine.player(owner);
    for (let slot = 0; slot < player.board.length; slot++) {
      const raw = source.board[slot];
      const unit = player.board[slot];
      if (!raw || !unit) continue;
      for (const equipmentCardId of raw.equipment) {
        const equipmentCard = data.cards.find(candidate => candidate.id === equipmentCardId);
        if (!equipmentCard || equipmentCard.type !== 'equipment') throw new Error(`${equipmentCardId}은(는) 장비 카드가 아닙니다.`);
        engine.attachEquipment(engine.makeZoneCard(equipmentCardId, owner, undefined, 'equipment'), unit);
      }
    }
  }
  engine.recalculateAuras();
  for (let owner = 0; owner < 2; owner++) {
    const source = scenario.players[owner];
    const player = engine.player(owner);
    for (let slot = 0; slot < player.board.length; slot++) {
      const raw = source.board[slot];
      const unit = player.board[slot];
      if (!raw || !unit) continue;
      unit.attackBuff += raw.attack - unit.attack;
      unit.healthBuff += raw.maxHealth - unit.maxHealth;
    }
  }
  engine.recalculateAuras();
  for (let owner = 0; owner < 2; owner++) {
    const source = scenario.players[owner];
    const player = engine.player(owner);
    for (let slot = 0; slot < player.board.length; slot++) {
      const raw = source.board[slot];
      const unit = player.board[slot];
      if (raw && unit) unit.health = Math.min(raw.health, unit.maxHealth);
    }
  }
  const connectedPairs = new Set();
  for (let owner = 0; owner < 2; owner++) {
    const source = scenario.players[owner];
    for (let slot = 0; slot < source.board.length; slot++) {
      const first = engine.player(owner).board[slot];
      if (!first) continue;
      for (const reference of source.board[slot]?.links || []) {
        const [linkedOwner, linkedSlot] = String(reference).split(':').map(Number);
        const second = engine.player(linkedOwner)?.board?.[linkedSlot];
        if (!second) continue;
        const pairKey = [first.instanceId, second.instanceId].sort().join('::');
        if (connectedPairs.has(pairKey)) continue;
        connectedPairs.add(pairKey);
        engine.connectUnits(first, second);
      }
    }
  }
  engine.state.match.rngCalls = engine.rng.calls;
  engine.initialStateHash = engine.stateHash();
  return { engine, scenario, events };
}

function slotReference(engine, instanceId) {
  for (const player of engine.state.players) {
    const slot = player.board.findIndex(unit => unit?.instanceId === instanceId);
    if (slot >= 0) return `${player.index}:${slot}`;
  }
  return null;
}

export function scenarioFromTestEngine(engine, name = '카드 효과 테스트') {
  const players = engine.state.players.map(player => ({
    heroId: player.hero.id,
    heroHealth: player.hero.health,
    heroStatuses: deepClone(player.hero.statuses || {}),
    mana: player.mana,
    maxMana: player.maxMana,
    stats: deepClone(player.stats),
    zones: {
      hand: player.hand.map(entry => entry.cardId),
      deck: [...player.deck].reverse().map(entry => entry.cardId),
      graveyard: player.graveyard.map(entry => entry.cardId),
      exile: player.exile.map(entry => entry.cardId),
    },
    board: player.board.map(unit => unit ? ({
      cardId: unit.cardId,
      attack: unit.attack,
      health: unit.health,
      maxHealth: unit.maxHealth,
      tags: [...(unit.tags || [])],
      statuses: deepClone(unit.statuses || {}),
      canAttack: unit.canAttack === true,
      attacked: unit.attacked === true,
      equipment: (unit.equipment || []).map(entry => entry.cardId),
      links: (unit.links || []).map(instanceId => slotReference(engine, instanceId)).filter(Boolean),
    }) : null),
  }));
  return {
    format: TEST_SCENARIO_FORMAT,
    scenarioVersion: TEST_SCENARIO_VERSION,
    name: String(name || '카드 효과 테스트').slice(0, 100),
    seed: engine.seed,
    active: engine.state.active,
    turn: engine.state.turn,
    players,
  };
}

export function testStateSnapshot(engine) {
  return {
    active: engine.state.active,
    turn: engine.state.turn,
    winner: engine.state.winner,
    result: deepClone(engine.state.result),
    rngCalls: engine.rng.calls,
    players: engine.state.players.map(player => ({
      hero: { id: player.hero.id, health: player.hero.health, statuses: deepClone(player.hero.statuses || {}) },
      mana: player.mana,
      maxMana: player.maxMana,
      stats: deepClone(player.stats),
      hand: player.hand.map(entry => `${entry.cardId}@${entry.instanceId}`),
      deck: player.deck.map(entry => `${entry.cardId}@${entry.instanceId}`),
      graveyard: player.graveyard.map(entry => `${entry.cardId}@${entry.instanceId}`),
      exile: player.exile.map(entry => `${entry.cardId}@${entry.instanceId}`),
      board: player.board.map(unit => unit ? ({
        id: unit.instanceId,
        cardId: unit.cardId,
        attack: unit.attack,
        health: unit.health,
        maxHealth: unit.maxHealth,
        tags: [...unit.tags].sort(),
        statuses: deepClone(unit.statuses || {}),
        equipment: (unit.equipment || []).map(entry => entry.cardId),
        links: [...(unit.links || [])].sort(),
      }) : null),
    })),
  };
}

function flatten(value, path = '', output = new Map()) {
  if (value === null || typeof value !== 'object') {
    output.set(path || '$', value);
    return output;
  }
  if (Array.isArray(value)) {
    if (!value.length) output.set(path || '$', []);
    value.forEach((entry, index) => flatten(entry, `${path}[${index}]`, output));
    return output;
  }
  const keys = Object.keys(value).sort();
  if (!keys.length) output.set(path || '$', {});
  for (const key of keys) flatten(value[key], path ? `${path}.${key}` : key, output);
  return output;
}

export function diffTestStates(before, after) {
  const left = flatten(before);
  const right = flatten(after);
  const paths = [...new Set([...left.keys(), ...right.keys()])].sort();
  return paths.filter(path => JSON.stringify(left.get(path)) !== JSON.stringify(right.get(path))).map(path => ({
    path,
    before: left.has(path) ? deepClone(left.get(path)) : undefined,
    after: right.has(path) ? deepClone(right.get(path)) : undefined,
  }));
}

export function diagnoseCardPlay(engine, playerIndex, handIndex) {
  const issues = [];
  if (engine.state.phase !== 'playing') issues.push('현재 단계가 플레이 단계가 아닙니다.');
  if (engine.isGameOver()) issues.push('이미 경기가 종료되었습니다.');
  if (engine.state.actionLocked) issues.push('다른 행동을 처리 중입니다.');
  if (engine.state.active !== playerIndex) issues.push('선택한 카드 소유자의 턴이 아닙니다.');
  const player = engine.player(playerIndex);
  const entry = player.hand[handIndex];
  if (!entry) return [...issues, '손에서 선택한 카드 인스턴스를 찾을 수 없습니다.'];
  const card = engine.card(entry.cardId);
  if (!card) return [...issues, `카드 정의 ${entry.cardId}을 찾을 수 없습니다.`];
  const cost = engine.effectiveCardCost(playerIndex, entry);
  if (cost > player.mana) issues.push(`마나가 부족합니다. 필요 ${cost}, 현재 ${player.mana}.`);
  if (card.type === 'unit' && !player.board.includes(null)) issues.push('보드에 빈 소환 칸이 없습니다.');
  if (card.type === 'project' && player.project) issues.push('이미 진행 중이거나 완료된 프로젝트가 있습니다.');
  const source = engine.makeCardSource(playerIndex, entry, card);
  if (!engine.cardPlayConditionsMet(card, source)) issues.push('카드 사용 또는 입회 조건을 충족하지 못했습니다.');
  if (!engine.additionalCostsHavePotentialTargets(card.additionalCosts, source)) issues.push('추가 비용을 지불할 대상이나 상태가 없습니다.');
  if (card.type === 'equipment' && !engine.targetCandidates(card.equip?.target, source).length) issues.push('장비를 장착할 수 있는 대상이 없습니다.');
  if (!engine.effectsHavePotentialTargets(card.effects || [], 'onPlay', source)) issues.push('필수 효과 대상을 찾을 수 없습니다.');
  return issues;
}

export function savedTestScenarios(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(TEST_SCENARIO_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter(item => item?.scenario?.format === TEST_SCENARIO_FORMAT) : [];
  } catch {
    return [];
  }
}

export function storeTestScenario(scenario, storage = globalThis.localStorage) {
  const list = savedTestScenarios(storage);
  const record = { id: `scenario-${Date.now().toString(36)}`, savedAt: new Date().toISOString(), scenario: deepClone(scenario) };
  list.unshift(record);
  storage?.setItem(TEST_SCENARIO_STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
  return record;
}

export function deleteStoredTestScenario(id, storage = globalThis.localStorage) {
  const list = savedTestScenarios(storage).filter(record => record.id !== id);
  storage?.setItem(TEST_SCENARIO_STORAGE_KEY, JSON.stringify(list));
  return list;
}
