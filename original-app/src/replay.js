export function hashString(value) {
  let hash = 0x811c9dc5;
  const text = String(value);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function normalizeSeed(seed) {
  if (Number.isInteger(seed)) return seed >>> 0 || 0x6d2b79f5;
  if (typeof seed === 'string' && seed.trim()) {
    const text = seed.trim();
    // JSON 가져오기·폼 저장 과정에서 숫자 시드가 문자열이 되어도 같은 경기로 복원한다.
    if (/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(text)) {
      const numeric = Number(text);
      if (Number.isSafeInteger(numeric) && numeric >= 0 && numeric <= 0xffffffff) {
        return numeric >>> 0 || 0x6d2b79f5;
      }
    }
    return hashString(text) || 0x6d2b79f5;
  }
  return 0x6d2b79f5;
}

let generatedSeedCounter = 0;

export function generateSeed() {
  if (globalThis.crypto?.getRandomValues) {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    return normalizeSeed(values[0]);
  }
  generatedSeedCounter += 1;
  const highResolution = globalThis.performance?.now?.() ?? 0;
  return normalizeSeed(`${Date.now()}-${highResolution}-${generatedSeedCounter}`);
}

export class SeededRng {
  constructor(seed) {
    this.initialSeed = normalizeSeed(seed);
    this.state = this.initialSeed;
    this.calls = 0;
  }

  nextUint32() {
    let x = this.state >>> 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    this.calls += 1;
    return this.state;
  }

  next() {
    return this.nextUint32() / 0x100000000;
  }

  int(maxExclusive) {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) return 0;
    return Math.floor(this.next() * maxExclusive);
  }

  snapshot() {
    return { seed: this.initialSeed, state: this.state >>> 0, calls: this.calls };
  }

  restore(snapshot) {
    if (!snapshot || normalizeSeed(snapshot.seed) !== this.initialSeed) {
      throw new Error('난수 스냅샷의 시드가 현재 경기와 일치하지 않습니다.');
    }
    if (!Number.isInteger(snapshot.state) || !Number.isInteger(snapshot.calls) || snapshot.calls < 0) {
      throw new Error('난수 스냅샷 형식이 올바르지 않습니다.');
    }
    this.state = snapshot.state >>> 0;
    this.calls = snapshot.calls;
    return this;
  }
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((result, key) => {
      if (value[key] !== undefined) result[key] = canonicalize(value[key]);
      return result;
    }, {});
  }
  return value;
}

export function stableStringify(value) {
  return JSON.stringify(canonicalize(value));
}

export function hashValue(value) {
  const text = stableStringify(value);
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

export function dataFingerprint(data) {
  const { presentationDelays, ...ruleSettings } = data.settings || {};
  return hashValue({
    version: data.version,
    settings: ruleSettings,
    cards: data.cards,
    heroes: data.heroes,
  });
}


export const REPLAY_RULES_FORMAT = 'magia-tcg-rules';
export const REPLAY_RULES_VERSION = 4;
export const SUPPORTED_REPLAY_RULES_VERSIONS = new Set([1, 2, 3, 4]);
export const ENGINE_RULES_VERSION = 44;
export const SUPPORTED_ENGINE_RULES_VERSIONS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44]);
export const MAX_EMBEDDED_RULE_CARDS = 5000;
export const MAX_EMBEDDED_RULE_BYTES = 5 * 1024 * 1024;

function collectCardIdReferences(value, result) {
  if (Array.isArray(value)) {
    value.forEach(item => collectCardIdReferences(item, result));
    return result;
  }
  if (!value || typeof value !== 'object') return result;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'cardId' && typeof child === 'string' && child) result.add(child);
    else if (key === 'cardIds' && Array.isArray(child)) child.filter(cardId => typeof cardId === 'string' && cardId).forEach(cardId => result.add(cardId));
    else collectCardIdReferences(child, result);
  }
  return result;
}

function replayCardMatchesFilter(card, filter = {}) {
  if (!card) return false;
  if (filter.cardId && card.id !== filter.cardId) return false;
  if (filter.excludeCardId && card.id === filter.excludeCardId) return false;
  if (filter.type && card.type !== filter.type) return false;
  if (filter.faction && card.faction !== filter.faction) return false;
  if (filter.tag && !(card.tags || []).includes(filter.tag)) return false;
  if (filter.excludeTag && (card.tags || []).includes(filter.excludeTag)) return false;
  if (filter.collectible !== undefined && ((card.collectible !== false) !== filter.collectible)) return false;
  return true;
}

function collectDiscoverCardIds(value, cards, result = new Set()) {
  if (Array.isArray(value)) {
    value.forEach(child => collectDiscoverCardIds(child, cards, result));
    return result;
  }
  if (!value || typeof value !== 'object') return result;
  if (value.type === 'discoverCard') {
    if (Array.isArray(value.cardIds)) value.cardIds.forEach(cardId => result.add(cardId));
    if (value.filter) cards.filter(card => replayCardMatchesFilter(card, value.filter)).forEach(card => result.add(card.id));
  }
  Object.values(value).forEach(child => collectDiscoverCardIds(child, cards, result));
  return result;
}

export function collectReplayRuleCardIds(data, decks) {
  const cardsById = new Map((data?.cards || []).map(card => [card.id, card]));
  const pending = [];
  const included = new Set();
  const enqueue = cardId => {
    if (typeof cardId !== 'string' || !cardId || included.has(cardId)) return;
    included.add(cardId);
    pending.push(cardId);
  };

  for (const deck of decks || []) {
    for (const row of deck?.cards || []) enqueue(row?.cardId);
    const heroIds = new Set([deck?.heroId, deck?.defaultHeroId, ...(deck?.allowedHeroIds || [])].filter(Boolean));
    if (!heroIds.size && deck?.hero) {
      const heroReferences = collectCardIdReferences(deck.hero.power || {}, new Set());
      heroReferences.forEach(enqueue);
    }
    for (const heroId of heroIds) {
      const hero = (data?.heroes || []).find(candidate => candidate.id === heroId);
      const heroReferences = collectCardIdReferences(hero?.power || {}, new Set());
      heroReferences.forEach(enqueue);
    }
  }
  if (data?.settings?.secondPlayerBonus === 'manaToken') enqueue('system-second-mana');

  while (pending.length) {
    const cardId = pending.shift();
    const card = cardsById.get(cardId);
    if (!card) throw new Error(`리플레이 규칙 스냅샷이 존재하지 않는 카드 ${cardId}을(를) 참조합니다.`);
    const references = collectCardIdReferences(card, new Set());
    references.forEach(enqueue);
    const discoverReferences = collectDiscoverCardIds(card, [...cardsById.values()], new Set());
    discoverReferences.forEach(enqueue);
  }

  return [...included].sort();
}

export function createReplayRulesSnapshot(data, decks) {
  const cardIds = collectReplayRuleCardIds(data, decks);
  const cardSet = new Set(cardIds);
  const selectedHeroIds = new Set();
  for (const deck of decks || []) {
    for (const heroId of [deck?.heroId, deck?.defaultHeroId, ...(deck?.allowedHeroIds || [])]) {
      if (heroId) selectedHeroIds.add(heroId);
    }
  }
  const rulesData = {
    version: data.version,
    settings: canonicalize(data.settings || {}),
    // 발견·무작위 후보군은 카드 배열 순서에도 영향을 받으므로 원본 순서를 보존한다.
    cards: (data.cards || []).filter(card => cardSet.has(card.id)).map(canonicalize),
    heroes: (data.heroes || []).filter(hero => selectedHeroIds.has(hero.id)).map(canonicalize),
  };
  rulesData.heroes.sort((a, b) => a.id.localeCompare(b.id));
  const snapshot = {
    format: REPLAY_RULES_FORMAT,
    rulesVersion: REPLAY_RULES_VERSION,
    engineRulesVersion: Number(data.engineRulesVersion || ENGINE_RULES_VERSION),
    dataVersion: data.version,
    cardIds,
    cardOrder: rulesData.cards.map(card => card.id),
    settings: rulesData.settings,
    cards: rulesData.cards,
    heroes: rulesData.heroes,
    heroIds: rulesData.heroes.map(hero => hero.id),
    cardRulesFingerprint: dataFingerprint(rulesData),
    fingerprint: hashValue({ rules: rulesData, decks: canonicalize(decks || []), engineRulesVersion: Number(data.engineRulesVersion || ENGINE_RULES_VERSION) }),
  };
  snapshot.byteLength = 0;
  snapshot.byteLength = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  snapshot.byteLength = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  if (snapshot.cards.length > MAX_EMBEDDED_RULE_CARDS) {
    throw new Error(`리플레이 규칙 스냅샷 카드 수가 제한(${MAX_EMBEDDED_RULE_CARDS}장)을 초과했습니다.`);
  }
  if (snapshot.byteLength > MAX_EMBEDDED_RULE_BYTES) {
    throw new Error(`리플레이 규칙 스냅샷 크기가 제한(${Math.round(MAX_EMBEDDED_RULE_BYTES / 1024 / 1024)}MB)을 초과했습니다.`);
  }
  return snapshot;
}

export function replayDataFromRulesSnapshot(replay, sourceData = null, { allowUnsupportedEngineRules = false } = {}) {
  const snapshot = replay?.rulesSnapshot;
  if (!snapshot || snapshot.format !== REPLAY_RULES_FORMAT || !SUPPORTED_REPLAY_RULES_VERSIONS.has(snapshot.rulesVersion)) {
    throw new Error('지원하지 않는 리플레이 규칙 스냅샷 형식입니다.');
  }
  if (!allowUnsupportedEngineRules && !SUPPORTED_ENGINE_RULES_VERSIONS.has(snapshot.engineRulesVersion)) {
    throw new Error(`이 리플레이의 엔진 규칙 버전(${snapshot.engineRulesVersion})을 현재 엔진에서 지원하지 않습니다.`);
  }
  if (!Number.isInteger(snapshot.dataVersion) || !snapshot.settings || !Array.isArray(snapshot.cards) || !Array.isArray(snapshot.cardIds)
      || (snapshot.rulesVersion >= 3 && (!Array.isArray(snapshot.heroes) || !Array.isArray(snapshot.heroIds)))
      || (snapshot.rulesVersion >= 4 && !Array.isArray(snapshot.cardOrder))) {
    throw new Error('리플레이 규칙 스냅샷 구조가 올바르지 않습니다.');
  }
  if (Number.isInteger(replay.dataVersion) && replay.dataVersion !== snapshot.dataVersion) {
    throw new Error('리플레이 데이터 버전과 내장 규칙 버전이 일치하지 않습니다.');
  }
  if (snapshot.cards.length > MAX_EMBEDDED_RULE_CARDS) {
    throw new Error('리플레이 규칙 스냅샷의 카드 수가 허용 범위를 초과합니다.');
  }
  const measuredBytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
  if (measuredBytes > MAX_EMBEDDED_RULE_BYTES) {
    throw new Error('리플레이 규칙 스냅샷의 파일 크기가 허용 범위를 초과합니다.');
  }

  const storedCards = snapshot.cards.map(canonicalize);
  const storedCardIds = storedCards.map(card => card.id);
  const sortedCardIds = [...storedCardIds].sort();
  if (stableStringify([...snapshot.cardIds].sort()) !== stableStringify(sortedCardIds)) {
    throw new Error('리플레이 규칙 스냅샷의 카드 목록이 실제 카드 데이터와 일치하지 않습니다.');
  }
  if (snapshot.rulesVersion >= 4 && stableStringify(snapshot.cardOrder) !== stableStringify(storedCardIds)) {
    throw new Error('리플레이 규칙 스냅샷의 카드 순서 정보가 실제 카드 데이터와 일치하지 않습니다.');
  }

  // v1~v3은 과거 생성기가 카드 배열을 ID순으로 저장했다. 지문 검증은 당시 저장 순서를 그대로 사용한다.
  const fingerprintCards = snapshot.rulesVersion >= 4
    ? storedCards
    : [...storedCards].sort((a, b) => a.id.localeCompare(b.id));
  const settings = canonicalize(snapshot.settings);
  if (settings.secondPlayerBonus === undefined) settings.secondPlayerBonus = 'none';
  const hasStandaloneHeroes = Array.isArray(snapshot.heroes) && Array.isArray(snapshot.heroIds);
  const heroes = hasStandaloneHeroes
    ? snapshot.heroes.map(canonicalize).sort((a, b) => a.id.localeCompare(b.id))
    : [];
  if (hasStandaloneHeroes) {
    const heroIds = heroes.map(hero => hero.id).sort();
    if (stableStringify([...snapshot.heroIds].sort()) !== stableStringify(heroIds)) {
      throw new Error('리플레이 규칙 스냅샷의 영웅 목록이 실제 영웅 데이터와 일치하지 않습니다.');
    }
  }

  const fingerprintData = {
    version: snapshot.dataVersion,
    settings,
    cards: fingerprintCards,
    heroes,
    decks: deepReplayClone(replay.decks || []),
  };
  const rulesForFingerprint = hasStandaloneHeroes
    ? fingerprintData
    : { version: fingerprintData.version, settings: fingerprintData.settings, cards: fingerprintData.cards };
  const expectedCardRulesFingerprint = dataFingerprint(rulesForFingerprint);
  if (snapshot.cardRulesFingerprint && snapshot.cardRulesFingerprint !== expectedCardRulesFingerprint) {
    throw new Error('리플레이에 내장된 카드 규칙이 변조되었거나 손상되었습니다.');
  }
  const fingerprintPayload = {
    rules: hasStandaloneHeroes
      ? { version: fingerprintData.version, settings: fingerprintData.settings, cards: fingerprintData.cards, heroes: fingerprintData.heroes }
      : { version: fingerprintData.version, settings: fingerprintData.settings, cards: fingerprintData.cards },
    decks: canonicalize(replay.decks || []),
  };
  if (snapshot.rulesVersion >= 2) fingerprintPayload.engineRulesVersion = snapshot.engineRulesVersion;
  const expectedFingerprint = hashValue(fingerprintPayload);
  if (!snapshot.fingerprint || snapshot.fingerprint !== expectedFingerprint) {
    throw new Error('리플레이의 카드 규칙·영웅 능력·덱 구성이 변조되었거나 손상되었습니다.');
  }

  let runtimeCards = storedCards;
  if (snapshot.rulesVersion <= 3 && sourceData && Array.isArray(sourceData.cards)) {
    const sourceFingerprint = dataFingerprint(sourceData);
    const replaySourceFingerprint = replay.sourceDataFingerprint || replay.dataFingerprint;
    if (replaySourceFingerprint && sourceFingerprint === replaySourceFingerprint) {
      const byId = new Map(storedCards.map(card => [card.id, card]));
      runtimeCards = sourceData.cards.map(card => byId.get(card.id)).filter(Boolean);
      const restored = new Set(runtimeCards.map(card => card.id));
      runtimeCards.push(...storedCards.filter(card => !restored.has(card.id)));
    }
  }

  const data = {
    version: snapshot.dataVersion,
    settings,
    cards: runtimeCards,
    heroes,
    decks: deepReplayClone(replay.decks || []),
  };
  if (data.settings.maxMatchTurns === undefined) data.settings.maxMatchTurns = 0;
  if (!hasStandaloneHeroes) {
    const inferredFaction = deck => {
      const id = String(deck?.id || '');
      const heroId = String(deck?.hero?.id || '');
      if (id.includes('suwume') || heroId.includes('serpentia')) return 'suwume';
      if (id.includes('seria') || heroId.includes('seria')) return 'seria';
      if (id.includes('association') || heroId.includes('sigmund')) return 'association';
      if (id.includes('tower') || heroId.includes('tower')) return 'tower';
      return deck?.faction || 'empire';
    };
    for (const deck of data.decks) {
      if (!deck.hero) continue;
      const legacyFaction = inferredFaction(deck);
      const faction = legacyFaction === 'suwume' || legacyFaction === 'seria' ? 'cult'
        : legacyFaction === 'association' ? 'neutral'
          : legacyFaction === 'bloodline' ? 'tower'
            : legacyFaction;
      const hero = { ...deepReplayClone(deck.hero), faction };
      delete hero.allowedFactions;
      if (!data.heroes.some(candidate => candidate.id === hero.id)) data.heroes.push(hero);
      deck.faction = faction;
      deck.heroId = hero.id;
      delete deck.defaultHeroId;
      delete deck.allowedHeroIds;
      delete deck.hero;
    }
  }
  data.engineRulesVersion = snapshot.engineRulesVersion;
  return data;
}

function deepReplayClone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createReplayStatePatch(before, after) {
  const operations = [];
  const isObject = value => value && typeof value === 'object';
  const same = (left, right) => left === right || stableStringify(left) === stableStringify(right);

  const visit = (left, right, path) => {
    if (same(left, right)) return;
    if (Array.isArray(left) && Array.isArray(right)) {
      const local = [];
      const previousLength = operations.length;
      const common = Math.min(left.length, right.length);
      for (let index = 0; index < common; index += 1) visit(left[index], right[index], [...path, index]);
      if (right.length < left.length) operations.push({ op: 'truncate', path, length: right.length });
      else for (let index = left.length; index < right.length; index += 1) operations.push({ op: 'set', path: [...path, index], value: canonicalize(right[index]) });
      local.push(...operations.splice(previousLength));
      const replacement = [{ op: 'set', path, value: canonicalize(right) }];
      operations.push(...(JSON.stringify(local).length <= JSON.stringify(replacement).length ? local : replacement));
      return;
    }
    if (isObject(left) && isObject(right) && !Array.isArray(left) && !Array.isArray(right)) {
      const previousLength = operations.length;
      for (const key of Object.keys(left)) if (!(key in right)) operations.push({ op: 'delete', path: [...path, key] });
      for (const key of Object.keys(right)) {
        if (!(key in left)) operations.push({ op: 'set', path: [...path, key], value: canonicalize(right[key]) });
        else visit(left[key], right[key], [...path, key]);
      }
      const local = operations.splice(previousLength);
      const replacement = [{ op: 'set', path, value: canonicalize(right) }];
      operations.push(...(JSON.stringify(local).length <= JSON.stringify(replacement).length ? local : replacement));
      return;
    }
    operations.push({ op: 'set', path, value: canonicalize(right) });
  };

  visit(before, after, []);
  return operations;
}

export function applyReplayStatePatch(base, operations = []) {
  let result = deepReplayClone(base);
  const parentFor = path => {
    let node = result;
    for (let index = 0; index < path.length - 1; index += 1) {
      const key = path[index];
      const nextKey = path[index + 1];
      if (!node[key] || typeof node[key] !== 'object') node[key] = Number.isInteger(nextKey) ? [] : {};
      node = node[key];
    }
    return node;
  };
  for (const operation of operations || []) {
    if (!operation || !Array.isArray(operation.path)) throw new Error('리플레이 상태 차이 기록이 올바르지 않습니다.');
    if (operation.path.length === 0) {
      if (operation.op !== 'set') throw new Error('리플레이 루트 상태 차이 기록이 올바르지 않습니다.');
      result = deepReplayClone(operation.value);
      continue;
    }
    const parent = parentFor(operation.path);
    const key = operation.path[operation.path.length - 1];
    if (operation.op === 'set') parent[key] = deepReplayClone(operation.value);
    else if (operation.op === 'delete') {
      if (Array.isArray(parent) && Number.isInteger(key)) parent.splice(key, 1);
      else delete parent[key];
    } else if (operation.op === 'truncate') {
      const target = operation.path.reduce((node, part) => node?.[part], result);
      if (!Array.isArray(target) || !Number.isInteger(operation.length) || operation.length < 0) throw new Error('리플레이 배열 길이 기록이 올바르지 않습니다.');
      target.length = operation.length;
    } else throw new Error(`알 수 없는 리플레이 상태 차이 연산: ${operation.op}`);
  }
  return result;
}
