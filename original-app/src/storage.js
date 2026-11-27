import { DEFAULT_DATA, OFFICIAL_DECK_LEGACY_NAMES, normalizePlayerFacingText } from './defaultData.js';
import { assertNoAttackCopyAuraCycles } from './auraGraph.js';
import { applyArtManifest } from './artManifest.js';
import {
  validateAdditionalCost,
  validateAura,
  validateCostModifier,
  validateCondition,
  validateEquipDefinition,
  validateEffect,
  SUPPORTED_GAME_STATS,
} from './schema.js';

const KEY = 'magia-tcg-data-v1';
const BACKUP_KEY = 'magia-tcg-data-v1-backup';
const BACKUP_TIME_KEY = 'magia-tcg-data-v1-backup-time';

export const SUPPORTED_FACTIONS = new Set(['empire', 'tower', 'cult', 'principia', 'neutral', 'system']);
export const LEGACY_FACTIONS = new Set(['suwume', 'seria', 'association', 'bloodline']);

const LEGACY_FACTION_MAP = Object.freeze({
  suwume: 'cult',
  seria: 'cult',
  association: 'neutral',
  bloodline: 'tower',
});

export function canonicalFactionId(faction) {
  const id = String(faction || '');
  return LEGACY_FACTION_MAP[id] || id;
}

export function inferCardFaction(cardOrId) {
  const card = typeof cardOrId === 'string' ? { id: cardOrId } : (cardOrId || {});
  const explicit = canonicalFactionId(card.faction);
  if (SUPPORTED_FACTIONS.has(explicit)) return explicit;
  const id = String(card.id || '');
  if (id.startsWith('emp-')) return 'empire';
  if (id.startsWith('suwume-') || id.startsWith('seria-') || id.startsWith('krapadila-')) return 'cult';
  if (id.startsWith('tower-') || id.startsWith('bloodline-') || id.startsWith('hanna-')) return 'tower';
  if (id.startsWith('principia-')) return 'principia';
  if (id.startsWith('system-')) return 'system';
  return 'neutral';
}

export function inferDeckFaction(deck) {
  const explicit = canonicalFactionId(deck?.faction);
  if (SUPPORTED_FACTIONS.has(explicit) && explicit !== 'system') return explicit;
  const id = String(deck?.id || '');
  const heroId = String(deck?.heroId || deck?.defaultHeroId || deck?.hero?.id || '');
  // 덱 ID는 구형 저장 데이터의 영웅보다 강한 단서다.
  if (id.includes('bloodline') || id.includes('tower') || id.includes('hanna')) return 'tower';
  if (id.includes('principia')) return 'principia';
  if (id.includes('suwume') || id.includes('seria') || id.includes('krapadila')) return 'cult';
  if (id.includes('association')) return 'neutral';
  if (id.includes('empire')) return 'empire';
  if (heroId.includes('pyeonggang') || heroId.includes('emperor')) return 'empire';
  if (heroId.includes('serpentia') || heroId.includes('seria')) return 'cult';
  if (heroId.includes('sigmund') || heroId.includes('arakin')) return 'neutral';
  if (heroId.includes('miriam') || heroId.includes('huxley') || heroId.includes('aurelio')) return 'principia';
  if (heroId.includes('virgil') || heroId.includes('moses')) return 'tower';
  return 'empire';
}

export function cardAllowedInDeck(card, deck) {
  const cardFaction = inferCardFaction(card);
  const deckFaction = inferDeckFaction(deck);
  if (cardFaction === 'system') return false;
  if (deckFaction === 'neutral') return cardFaction === 'neutral';
  return cardFaction === 'neutral' || cardFaction === deckFaction;
}

const LEGACY_HERO_IDS = new Map([
  ['hero-seria', 'hero-seria-weaver'],
  ['hero-tower-director', 'hero-virgil'],
  ['hero-miriam', 'hero-huxley'],
]);

export function canonicalHeroId(heroId) {
  return LEGACY_HERO_IDS.get(String(heroId || '')) || String(heroId || '');
}

export function inferHeroFaction(hero) {
  if (!hero) return '';
  const explicit = canonicalFactionId(hero.faction);
  if (SUPPORTED_FACTIONS.has(explicit) && explicit !== 'system') return explicit;
  const legacy = Array.isArray(hero.allowedFactions)
    ? [...new Set(hero.allowedFactions.map(canonicalFactionId).filter(faction => SUPPORTED_FACTIONS.has(faction) && faction !== 'system'))]
    : [];
  return legacy.length === 1 ? legacy[0] : '';
}

export function heroAllowedInDeck(hero, deck) {
  if (!hero || !deck) return false;
  return inferHeroFaction(hero) === inferDeckFaction(deck);
}

export function availableHeroesForDeck(deck, data) {
  return (data?.heroes || []).filter(hero => heroAllowedInDeck(hero, deck));
}

export function resolveDeckHero(deck, data) {
  const selectedId = canonicalHeroId(deck?.heroId || deck?.defaultHeroId || deck?.hero?.id);
  const selected = (data?.heroes || []).find(hero => hero.id === selectedId);
  const resolved = selected && heroAllowedInDeck(selected, deck)
    ? selected
    : (availableHeroesForDeck(deck, data)[0] || null);
  if (!resolved || deck?.systemOpponent !== true || !deck?.heroPresentation) return resolved;
  const presentation = deck.heroPresentation;
  return {
    ...resolved,
    ...(typeof presentation.name === 'string' && presentation.name.trim() ? { name: presentation.name.trim() } : {}),
    ...(typeof presentation.portraitUrl === 'string' && presentation.portraitUrl.trim() ? { portraitUrl: presentation.portraitUrl.trim() } : {}),
    ...(presentation.portraitCrop && typeof presentation.portraitCrop === 'object'
      ? { portraitCrop: deepClone(presentation.portraitCrop) }
      : {}),
  };
}

export function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function recipeSignature(deck, { includeName = true } = {}) {
  const cards = (deck?.cards || [])
    .map(row => ({ cardId: String(row?.cardId || ''), count: Number(row?.count || 0) }))
    .filter(row => row.cardId && row.count > 0)
    .sort((a, b) => a.cardId.localeCompare(b.cardId));
  const signature = {
    faction: inferDeckFaction(deck),
    heroId: canonicalHeroId(deck?.heroId),
    archetypeTags: [...(deck?.archetypeTags || [])].map(String).sort(),
    cards,
  };
  if (includeName) signature.name = String(deck?.name || '');
  return JSON.stringify(signature);
}

function hasKnownOfficialDeckName(source, template) {
  const sourceName = String(source?.name || '');
  const knownNames = new Set([
    String(template?.name || ''),
    ...(OFFICIAL_DECK_LEGACY_NAMES[template?.id] || []),
  ]);
  return knownNames.has(sourceName);
}

function uniqueDeckIdFor(items, base = 'deck-recovered') {
  const normalized = String(base || 'deck-recovered')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'deck-recovered';
  const used = new Set((items || []).map(item => item.id));
  let candidate = normalized;
  let suffix = 2;
  while (used.has(candidate)) candidate = `${normalized}-${suffix++}`;
  return candidate;
}

function appendRecoveryRow(deck, cardId, count, reason) {
  if (!cardId || !Number.isInteger(count) || count < 1) return;
  if (!Array.isArray(deck.recoveryCards)) deck.recoveryCards = [];
  const prior = deck.recoveryCards.find(row => row.cardId === cardId && row.reason === reason);
  if (prior) prior.count += count;
  else deck.recoveryCards.push({ cardId, count, reason });
}

function repairUserDeck(deck, data, report) {
  if (!deck || deck.official) return deck;
  const originalFaction = deck.faction;
  deck.faction = inferDeckFaction(deck);
  if (!SUPPORTED_FACTIONS.has(deck.faction) || deck.faction === 'system') deck.faction = 'empire';
  if (originalFaction && canonicalFactionId(originalFaction) !== deck.faction) {
    report.push(`「${deck.name || deck.id}」의 세력을 ${deck.faction}(으)로 정리했습니다.`);
  }
  deck.heroId = canonicalHeroId(deck.heroId || deck.defaultHeroId || deck.hero?.id);
  delete deck.hero;
  delete deck.defaultHeroId;
  delete deck.allowedHeroIds;
  delete deck.allowedFactionIds;
  deck.official = false;
  if (!Array.isArray(deck.archetypeTags)) deck.archetypeTags = [];
  if (!Array.isArray(deck.recoveryCards)) deck.recoveryCards = [];
  deck.recoveryCards = deck.recoveryCards
    .filter(row => row && typeof row.cardId === 'string' && Number.isInteger(row.count) && row.count > 0)
    .map(row => ({ cardId: row.cardId, count: row.count, reason: String(row.reason || '이전 복구 보관함') }));

  // v0.85.3: 폐기된 내부 고가치 카드 제한 때문에 복구 보관함으로 이동했던 카드를 가능한 만큼 되돌린다.
  let activeTotal = (deck.cards || []).reduce((sum, row) => sum + (Number.isInteger(row?.count) ? row.count : 0), 0);
  for (const recovery of deck.recoveryCards) {
    if (!String(recovery.reason || '').includes('중추 제한 초과')) continue;
    const card = data.cards.find(candidate => candidate.id === recovery.cardId);
    if (!card || card.collectible === false || !cardAllowedInDeck(card, deck)) continue;
    const current = (deck.cards || []).filter(row => row?.cardId === card.id).reduce((sum, row) => sum + (Number(row.count) || 0), 0);
    const copyLimit = (card.tags || []).includes('unique') ? data.settings.uniqueCopies : data.settings.maxCopies;
    const restored = Math.min(recovery.count, Math.max(0, copyLimit - current), Math.max(0, data.settings.maxDeckSize - activeTotal));
    if (restored < 1) continue;
    const row = deck.cards.find(candidate => candidate?.cardId === card.id);
    if (row) row.count += restored;
    else deck.cards.push({ cardId: card.id, count: restored });
    recovery.count -= restored;
    activeTotal += restored;
    report.push(`「${deck.name || deck.id}」에 ${card.name} ${restored}장을 복구했습니다.`);
  }
  deck.recoveryCards = deck.recoveryCards.filter(row => row.count > 0);

  const selected = data.heroes.find(hero => hero.id === deck.heroId);
  if (!selected || !heroAllowedInDeck(selected, deck)) {
    const before = deck.heroId;
    deck.heroId = availableHeroesForDeck(deck, data)[0]?.id;
    if (deck.heroId && before !== deck.heroId) {
      const hero = data.heroes.find(candidate => candidate.id === deck.heroId);
      report.push(`「${deck.name || deck.id}」의 영웅을 ${hero?.name || deck.heroId}(으)로 교체했습니다.`);
    }
  }

  const merged = new Map();
  for (const row of Array.isArray(deck.cards) ? deck.cards : []) {
    if (!row || typeof row.cardId !== 'string') continue;
    const count = Number(row.count);
    if (!Number.isInteger(count) || count < 1) continue;
    merged.set(row.cardId, (merged.get(row.cardId) || 0) + count);
  }
  const legalRows = [];
  for (const [cardId, rawCount] of merged) {
    const card = data.cards.find(candidate => candidate.id === cardId);
    if (!card) {
      appendRecoveryRow(deck, cardId, rawCount, '현재 카드 풀에 없음');
      report.push(`「${deck.name || deck.id}」에서 존재하지 않는 카드 ${cardId} ${rawCount}장을 복구 보관함으로 옮겼습니다.`);
      continue;
    }
    if (card.collectible === false) {
      appendRecoveryRow(deck, cardId, rawCount, '생성 전용 카드');
      report.push(`「${deck.name || deck.id}」의 생성 전용 카드 ${card.name}을 복구 보관함으로 옮겼습니다.`);
      continue;
    }
    if (!cardAllowedInDeck(card, deck)) {
      appendRecoveryRow(deck, cardId, rawCount, `${deck.faction} 세력에서 사용 불가`);
      report.push(`「${deck.name || deck.id}」의 세력 불일치 카드 ${card.name} ${rawCount}장을 복구 보관함으로 옮겼습니다.`);
      continue;
    }
    const limit = (card.tags || []).includes('unique') ? data.settings.uniqueCopies : data.settings.maxCopies;
    const kept = Math.min(rawCount, limit);
    if (rawCount > kept) {
      appendRecoveryRow(deck, cardId, rawCount - kept, `복사 제한 초과(최대 ${limit})`);
      report.push(`「${deck.name || deck.id}」의 ${card.name} 초과분 ${rawCount - kept}장을 복구 보관함으로 옮겼습니다.`);
    }
    if (kept > 0) legalRows.push({ cardId, count: kept });
  }

  let leadTotal = 0;
  for (const row of legalRows) {
    const card = data.cards.find(candidate => candidate.id === row.cardId);
    if (!(card?.tags || []).includes('lead')) continue;
    const available = Math.max(0, data.settings.maxLeadCards - leadTotal);
    if (row.count > available) {
      const removed = row.count - available;
      appendRecoveryRow(deck, row.cardId, removed, `주역 제한 초과(최대 ${data.settings.maxLeadCards})`);
      row.count = available;
      report.push(`「${deck.name || deck.id}」의 주역 카드 ${card.name} ${removed}장을 복구 보관함으로 옮겼습니다.`);
    }
    leadTotal += row.count;
  }
  deck.cards = legalRows.filter(row => row.count > 0);

  let total = deck.cards.reduce((sum, row) => sum + row.count, 0);
  for (let index = deck.cards.length - 1; total > data.settings.maxDeckSize && index >= 0; index -= 1) {
    const row = deck.cards[index];
    const remove = Math.min(row.count, total - data.settings.maxDeckSize);
    row.count -= remove;
    total -= remove;
    const card = data.cards.find(candidate => candidate.id === row.cardId);
    appendRecoveryRow(deck, row.cardId, remove, `덱 크기 초과(최대 ${data.settings.maxDeckSize})`);
    report.push(`「${deck.name || deck.id}」의 ${card?.name || row.cardId} ${remove}장을 덱 크기 초과로 복구 보관함에 옮겼습니다.`);
  }
  deck.cards = deck.cards.filter(row => row.count > 0);
  return deck;
}

function synchronizeOfficialRecipes(decks, report) {
  const templates = DEFAULT_DATA.decks.map(deepClone);
  const templateById = new Map(templates.map(deck => [deck.id, deck]));
  const userDecks = [];
  const allIds = [...templates.map(deck => ({ id: deck.id }))];
  for (const source of Array.isArray(decks) ? decks : []) {
    const template = templateById.get(source?.id);
    if (template) {
      const sameRecipe = recipeSignature(source, { includeName: false }) === recipeSignature(template, { includeName: false });
      const knownOfficialName = hasKnownOfficialDeckName(source, template);
      if (!sameRecipe || !knownOfficialName) {
        const recovered = deepClone(source);
        recovered.id = uniqueDeckIdFor([...allIds, ...userDecks], `${source.id}-legacy-edit`);
        recovered.name = `${source.name || template.name} · 기존 편집본`;
        recovered.official = false;
        recovered.sourceRecipeId = template.id;
        delete recovered.starterRecommended;
        delete recovered.aiOpponent;
        userDecks.push(recovered);
        report.push(`공식 덱 「${template.name}」의 기존 수정본을 「${recovered.name}」 사용자 덱으로 보존했습니다.`);
      }
      continue;
    }
    const userDeck = deepClone(source);
    userDeck.official = false;
    delete userDeck.starterRecommended;
    delete userDeck.aiOpponent;
    userDecks.push(userDeck);
  }
  return [...templates, ...userDecks];
}

function attachRepairReport(data, report) {
  Object.defineProperty(data, '__repairReport', {
    value: [...new Set(report.filter(Boolean))],
    enumerable: false,
    configurable: true,
  });
  return data;
}

export function consumeDataRepairReport(data) {
  const report = Array.isArray(data?.__repairReport) ? [...data.__repairReport] : [];
  if (data && Object.prototype.hasOwnProperty.call(data, '__repairReport')) delete data.__repairReport;
  return report;
}

function parseStoredData(raw, label = '저장 데이터') {
  if (!raw) return null;
  try {
    return normalizeData(JSON.parse(raw));
  } catch (error) {
    console.warn(`${label}를 읽지 못했습니다.`, error);
    return null;
  }
}

export function loadData() {
  const primaryRaw = localStorage.getItem(KEY);
  const backupRaw = localStorage.getItem(BACKUP_KEY);
  const primary = parseStoredData(primaryRaw, '현재 저장 데이터');
  if (primary) return primary;
  const backup = parseStoredData(backupRaw, '백업 데이터');
  if (backup) {
    console.warn('현재 저장 데이터가 손상되어 마지막 정상 백업을 불러왔습니다.');
    return attachRepairReport(backup, ['현재 저장이 손상되어 마지막 정상 백업을 불러왔습니다.']);
  }
  const fallback = deepClone(DEFAULT_DATA);
  if (primaryRaw || backupRaw) return attachRepairReport(fallback, ['저장과 백업을 읽지 못해 기본 데이터로 복구했습니다. 사용자 덱은 내보낸 파일이 있다면 다시 불러올 수 있습니다.']);
  return fallback;
}

export function saveData(data) {
  const normalized = normalizeData(data);
  const serialized = JSON.stringify(normalized);
  const previousRaw = localStorage.getItem(KEY);
  const previous = parseStoredData(previousRaw, '이전 저장 데이터');
  try {
    if (previous && previousRaw) {
      localStorage.setItem(BACKUP_KEY, previousRaw);
      localStorage.setItem(BACKUP_TIME_KEY, new Date().toISOString());
    }
    localStorage.setItem(KEY, serialized);
  } catch (error) {
    const message = error?.name === 'QuotaExceededError'
      ? '브라우저 저장 공간이 부족해 데이터를 저장하지 못했습니다. JSON 파일로 내보낸 뒤 불필요한 데이터를 정리하세요.'
      : `브라우저 저장에 실패했습니다: ${error?.message || error}`;
    throw new Error(message);
  }
  return normalized;
}

export function backupInfo() {
  const raw = localStorage.getItem(BACKUP_KEY);
  return {
    available: Boolean(parseStoredData(raw, '백업 데이터')),
    savedAt: localStorage.getItem(BACKUP_TIME_KEY) || null,
  };
}

export function restoreBackupData() {
  const raw = localStorage.getItem(BACKUP_KEY);
  const backup = parseStoredData(raw, '백업 데이터');
  if (!backup || !raw) throw new Error('복구할 정상 백업 데이터가 없습니다.');
  try {
    localStorage.setItem(KEY, JSON.stringify(backup));
  } catch (error) {
    throw new Error(`백업 복구 저장에 실패했습니다: ${error?.message || error}`);
  }
  return backup;
}

export const USER_SAVE_FORMAT = 'magia-tcg-user-save';
export const USER_SAVE_VERSION = 1;

export function exportUserSave(data, { createdAt = new Date().toISOString() } = {}) {
  validateData(data);
  return {
    format: USER_SAVE_FORMAT,
    saveVersion: USER_SAVE_VERSION,
    createdAt,
    sourceDataVersion: data.version,
    settings: deepClone(data.settings),
    decks: deepClone(data.decks.filter(deck => !deck.official)),
  };
}

export function importUserSave(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('저장 파일은 객체여야 합니다.');
  let settings;
  let decks;
  if (payload.format === USER_SAVE_FORMAT) {
    if (payload.saveVersion !== USER_SAVE_VERSION) throw new Error(`지원하지 않는 저장 파일 버전입니다: ${payload.saveVersion}`);
    settings = payload.settings;
    decks = payload.decks;
  } else if (Array.isArray(payload.decks) && payload.settings && typeof payload.settings === 'object') {
    // v0.26 이하 전체 데이터 백업도 사용자 덱·설정만 추출해 읽는다.
    settings = payload.settings;
    decks = payload.decks;
  } else {
    throw new Error('마기의 나라 TCG 저장 파일이 아닙니다.');
  }
  if (!Array.isArray(decks)) throw new Error('저장 파일의 decks 구조가 올바르지 않습니다.');
  if (!settings || typeof settings !== 'object') throw new Error('저장 파일의 settings 구조가 올바르지 않습니다.');
  const next = deepClone(DEFAULT_DATA);
  next.settings = {
    ...next.settings,
    ...deepClone(settings),
    presentationDelays: {
      ...next.settings.presentationDelays,
      ...(settings.presentationDelays || {}),
    },
  };
  next.decks = deepClone(decks);
  return normalizeData(next);
}

export function resetData() {
  // 저장은 AppUI.setData()의 단일 경로에서 수행한다. 여기서 미리 저장하면
  // 기본 데이터 복원 시 정상 백업이 곧바로 기본 데이터로 덮이는 이중 저장이 발생한다.
  return deepClone(DEFAULT_DATA);
}

export function migrateData(data) {
  const migrated = deepClone(data);
  const version = Number(migrated.version || 1);
  // 버전 번호만 낮춘 회귀 데이터도 실제 구형 세력 값처럼 처리한다.
  // 실제 v41 이하 저장 데이터에는 이미 같은 값이 들어 있으므로 결과는 동일하다.
  if (version < 42) {
    for (const card of migrated.cards || []) {
      const id = String(card?.id || '');
      if (id.startsWith('emp-')) card.faction = 'empire';
      else if (id.startsWith('suwume-')) card.faction = 'suwume';
      else if (id.startsWith('seria-')) card.faction = 'seria';
      else if (id.startsWith('association-')) card.faction = 'association';
      else if (id.startsWith('tower-')) card.faction = 'tower';
      else if (id.startsWith('bloodline-')) card.faction = 'bloodline';
      else if (id.startsWith('principia-')) card.faction = 'principia';
      else if (id.startsWith('system-')) card.faction = 'system';
      else if (!card.faction || card.faction === 'neutral') card.faction = 'neutral';
    }
    for (const deck of migrated.decks || []) {
      const id = String(deck?.id || '');
      if (id.includes('bloodline')) deck.faction = 'bloodline';
      else if (id.includes('principia')) deck.faction = 'principia';
      else if (id.includes('suwume')) deck.faction = 'suwume';
      else if (id.includes('seria')) deck.faction = 'seria';
      else if (id.includes('association')) deck.faction = 'association';
      else if (id.includes('tower')) deck.faction = 'tower';
      else if (id.includes('empire')) deck.faction = 'empire';
    }
  }
  const v39ProjectPositions = new WeakMap();
  if (version < 39) {
    // 최신 데이터를 복제한 뒤 과거 버전 번호만 낮춘 회귀 테스트·복구 파일도
    // 실제 구버전 구조처럼 처리되도록 v39 프로젝트 편성을 먼저 되돌린다.
    const preProjectSlots = {
      'deck-empire': ['emp-recruit', 'emp-continental-campaign'],
      'deck-empire-arsenal': ['neutral-balanced-blade', 'emp-continental-campaign'],
      'deck-suwume': ['suwume-viper', 'suwume-toxic-ecosystem'],
      'deck-suwume-burst': ['suwume-viper', 'suwume-toxic-ecosystem'],
      'deck-seria': ['neutral-revival', 'seria-grand-web-project'],
      'deck-seria-duel': ['neutral-warden', 'seria-grand-web-project'],
      'deck-association': ['association-training', 'association-general-assembly-project'],
      'deck-association-audit': ['neutral-warden', 'association-general-assembly-project'],
      'deck-tower': ['tower-apprentice', 'tower-grand-thesis'],
      'deck-tower-ward': ['neutral-iron-talisman', 'tower-grand-thesis'],
      'deck-bloodline': ['neutral-rift', 'bloodline-succession-rite'],
      'deck-bloodline-hunt': ['bloodline-physician', 'bloodline-succession-rite'],
      'deck-principia-engineers': ['principia-chief-blueprint', 'principia-master-plan'],
    };
    for (const deck of migrated.decks || []) {
      const [restoreId, projectId] = preProjectSlots[deck.id] || [];
      if (!restoreId || !projectId || !Array.isArray(deck.cards)) continue;
      const projectRows = deck.cards.filter(row => row.cardId === projectId);
      const removedCount = projectRows.reduce((sum, row) => sum + Math.max(0, Number(row.count) || 0), 0);
      if (!removedCount) continue;
      v39ProjectPositions.set(deck, deck.cards.findIndex(row => row.cardId === projectId));
      deck.cards = deck.cards.filter(row => row.cardId !== projectId);
      const restoreRow = deck.cards.find(row => row.cardId === restoreId);
      if (restoreRow) restoreRow.count += removedCount;
      else deck.cards.push({ cardId: restoreId, count: removedCount });
    }
    const projectIds = new Set(Object.values(preProjectSlots).map(([, projectId]) => projectId));
    if (Array.isArray(migrated.cards)) migrated.cards = migrated.cards.filter(card => !projectIds.has(card.id));
  }
  if (version < 2 && Array.isArray(migrated.cards)) {
    // v2: 기본 카드 「미세한 독방울」의 피해와 중독이 동일 대상을 공유한다.
    const drop = migrated.cards.find(card => card.id === 'suwume-drop');
    if (drop && Array.isArray(drop.effects)) {
      const damage = drop.effects.find(effect => effect.type === 'damage' && effect.target === 'chosenEnemy');
      const poison = drop.effects.find(effect => effect.type === 'applyStatus' && effect.target === 'chosenEnemy');
      if (damage && poison && !damage.targetKey && !poison.targetKey) {
        damage.targetKey = 'victim';
        poison.targetKey = 'victim';
      }
    }
  }
  if (version < 3 && Array.isArray(migrated.cards)) {
    // v3: 황녀 평강은 필드에 있는 동안 황실 친위대의 공격력을 자신의
    // 현재 공격력으로 맞추는 지속 효과를 가진다. 사용자가 이미 별도
    // 지속 효과를 작성했다면 덮어쓰지 않는다.
    const pyeonggang = migrated.cards.find(card => card.id === 'emp-pyeonggang');
    if (pyeonggang && !Array.isArray(pyeonggang.auras)) {
      pyeonggang.text = '유일. 소환 시 황실 친위대 둘을 소환한다. 내 황실 친위대의 공격력은 이 하수인의 현재 공격력과 같다.';
      pyeonggang.auras = [{
        type: 'setAttackFromSource',
        target: 'allOtherFriendlyUnits',
        filter: { cardId: 'emp-guard' },
      }];
    }
  }
  if (version < 4 && Array.isArray(migrated.cards)) {
    // v4: 카드 영역 이동과 드로우/소환 발동을 사용하는 스우메 분신을 추가한다.
    const defaultFragment = DEFAULT_DATA.cards.find(card => card.id === 'suwume-fragment');
    if (defaultFragment && !migrated.cards.some(card => card.id === 'suwume-fragment')) {
      migrated.cards.push(deepClone(defaultFragment));
    }
    const god = migrated.cards.find(card => card.id === 'suwume-god');
    const usesLegacyDraw = god?.effects?.some(effect => effect.type === 'draw' && effect.amount === 2);
    const alreadyCreatesFragment = god?.effects?.some(effect => effect.type === 'createCard' && effect.cardId === 'suwume-fragment');
    if (god && usesLegacyDraw && !alreadyCreatesFragment) {
      god.cost = 5;
      god.text = '유일. 소환 시 마나 4를 회복하고 상대 덱에 극소신 스우메의 분신을 섞어 넣는다.';
      god.effects = [
        { trigger: 'onPlay', type: 'gainMana', amount: 4 },
        { trigger: 'onPlay', type: 'createCard', cardId: 'suwume-fragment', zone: 'deck', side: 'enemy', amount: 1, shuffle: true },
      ];
    }
  }
  if (version < 5 && Array.isArray(migrated.cards)) {
    // v5: 중독의 스택과 지속 시간을 분리한다. 기존 poison.stacks 값은
    // 남은 턴 수로 사용됐으므로 duration으로 이동하고 기본 스택은 1로 둔다.
    const migrateEffects = effects => {
      for (const effect of effects || []) {
        if (effect.type === 'applyStatus' && effect.status === 'poison' && effect.duration === undefined) {
          const legacyDuration = Number.isInteger(effect.stacks) && effect.stacks > 0 ? effect.stacks : 2;
          effect.stacks = 1;
          effect.duration = legacyDuration;
        }
      }
    };
    for (const card of migrated.cards) migrateEffects(card.effects);
    for (const deck of migrated.decks || []) migrateEffects(deck.hero?.power?.effects);

    const burst = migrated.cards.find(card => card.id === 'suwume-burst');
    if (burst) {
      burst.text = '선택한 중독된 적 하수인에게 폭독을 부여한다. 그 하수인이 죽으면 조종자에게 사망 당시 중독 스택만큼 피해를 준다.';
      burst.effects = [{ trigger: 'onPlay', type: 'applyStatus', target: 'chosenPoisonedEnemyUnit', status: 'explosivePoison', stacks: 1, duration: null }];
    }
    const offering = migrated.cards.find(card => card.id === 'suwume-venom-offering');
    if (offering?.additionalCosts?.[0]?.status === 'poison' && offering.additionalCosts[0].amount === 2) {
      offering.text = '중독된 아군 하수인 하나의 중독 스택 1을 소비하고 카드 2장을 뽑는다.';
      offering.additionalCosts[0].amount = 1;
    }
    for (const cardId of ['suwume-prolong', 'suwume-purge']) {
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (template && !migrated.cards.some(card => card.id === cardId)) migrated.cards.push(deepClone(template));
    }
  }
  if (version < 6 && Array.isArray(migrated.cards)) {
    // v6: 수월검을 일회성 강화 주문에서 장착 상태를 유지하는 장비 카드로 전환한다.
    const blade = migrated.cards.find(card => card.id === 'emp-blade');
    if (blade && blade.type !== 'equipment') {
      blade.type = 'equipment';
      blade.text = '선택한 아군 하수인에게 장착한다. 장착된 하수인은 공격력 +3.';
      blade.equip = { target: 'chosenFriendlyUnit', targetKey: 'host', attack: 3, health: 0 };
      blade.effects = [];
      delete blade.attack;
      delete blade.health;
    }
    const armorer = DEFAULT_DATA.cards.find(card => card.id === 'emp-armorer');
    if (armorer && !migrated.cards.some(card => card.id === armorer.id)) migrated.cards.push(deepClone(armorer));
  }
  if (version < 7 && Array.isArray(migrated.cards)) {
    // v7: 연결·봉합 카드와 세리아 샘플 덱을 추가한다. 사용자가 같은 ID로
    // 직접 만든 카드나 덱이 있으면 덮어쓰지 않는다.
    for (const template of DEFAULT_DATA.cards.filter(card => card.id.startsWith('seria-'))) {
      if (!migrated.cards.some(card => card.id === template.id)) migrated.cards.push(deepClone(template));
    }
    migrated.decks ||= [];
    const seriaDeck = DEFAULT_DATA.decks.find(deck => deck.id === 'deck-seria');
    if (seriaDeck && !migrated.decks.some(deck => deck.id === seriaDeck.id)) migrated.decks.push(deepClone(seriaDeck));
  }
  if (version < 8 && Array.isArray(migrated.decks)) {
    // v8: 같은 카드가 여러 행으로 나뉜 오래된 덱 데이터를 한 행으로 합친다.
    // 이전 검증은 행별 복사 제한만 확인해 중복 행으로 제한을 우회할 수 있었다.
    for (const deck of migrated.decks) {
      const totals = new Map();
      for (const row of deck.cards || []) {
        if (!row?.cardId || !Number.isInteger(row.count) || row.count < 1) continue;
        totals.set(row.cardId, (totals.get(row.cardId) || 0) + row.count);
      }
      deck.cards = [...totals].map(([cardId, count]) => ({ cardId, count }));
    }
  }
  if (version < 9) {
    // v9: 실제 웹 플레이용 턴 제한 시간을 설정에 추가한다. 기존 데이터는
    // normalizeData에서 기본값 75초를 상속한다. 0은 타이머 비활성화다.
    migrated.settings ||= {};
    if (migrated.settings.turnTimeSeconds === undefined) migrated.settings.turnTimeSeconds = DEFAULT_DATA.settings.turnTimeSeconds;
  }
  if (version < 10) {
    // v10: 후공 보상 실험 옵션과 생성 전용 마나 결정을 추가한다.
    migrated.settings ||= {};
    if (migrated.settings.secondPlayerBonus === undefined) migrated.settings.secondPlayerBonus = DEFAULT_DATA.settings.secondPlayerBonus;
    const bonusCard = DEFAULT_DATA.cards.find(card => card.id === 'system-second-mana');
    if (bonusCard && Array.isArray(migrated.cards) && !migrated.cards.some(card => card.id === bonusCard.id)) {
      migrated.cards.push(deepClone(bonusCard));
    }
  }
  if (version < 11) {
    // v11: 덱을 정확히 30장으로 고정하고 세력 경계를 명시한다.
    // 기본 덱은 새 템플릿으로 교체하며 사용자 덱은 ID 접두어를 바탕으로 세력을 추론한다.
    migrated.settings ||= {};
    migrated.settings.minDeckSize = 30;
    migrated.settings.maxDeckSize = 30;
    migrated.settings.maxLinksPerUnit ??= 2;
    migrated.settings.maxEquipmentPerUnit ??= 1;
    migrated.settings.allowExileRecovery ??= false;
    if (Array.isArray(migrated.cards)) {
      for (const template of DEFAULT_DATA.cards) {
        const current = migrated.cards.find(card => card.id === template.id);
        if (!current) migrated.cards.push(deepClone(template));
      }
      for (const card of migrated.cards) card.faction ||= inferCardFaction(card);
    }
    if (Array.isArray(migrated.decks)) {
      const defaults = new Map(DEFAULT_DATA.decks.map(deck => [deck.id, deck]));
      for (let index = 0; index < migrated.decks.length; index += 1) {
        const deck = migrated.decks[index];
        if (defaults.has(deck.id)) migrated.decks[index] = deepClone(defaults.get(deck.id));
        else deck.faction ||= inferDeckFaction(deck);
      }
    }
  }
  if (version < 12) {
    // v12: 기본 세력 덱의 유효 카드 밀도와 즉시 전장 개입력을 조정한다.
    // 공식 기본 카드와 기본 덱은 밸런스 패치 템플릿으로 갱신하되,
    // 사용자 제작 카드와 사용자 덱은 그대로 보존한다.
    const patchedCardIds = new Set([
      'emp-standard', 'emp-general', 'emp-pyeonggang', 'emp-blade',
      'suwume-alchemist', 'suwume-inoculator', 'suwume-blightguard', 'suwume-plaguecaller',
      'suwume-spread', 'suwume-burst', 'suwume-venom-offering', 'suwume-prolong',
      'seria-threadling', 'seria-silk-token', 'seria-broodkeeper', 'seria-silk-bastion',
      'seria-cocoon-sentinel', 'seria-mending',
    ]);
    if (Array.isArray(migrated.cards)) {
      const currentById = new Map(migrated.cards.map((card, index) => [card.id, index]));
      for (const template of DEFAULT_DATA.cards.filter(card => patchedCardIds.has(card.id))) {
        const index = currentById.get(template.id);
        if (index === undefined) migrated.cards.push(deepClone(template));
        else migrated.cards[index] = deepClone(template);
      }
    }
    if (Array.isArray(migrated.decks)) {
      const defaults = new Map(DEFAULT_DATA.decks.map(deck => [deck.id, deck]));
      for (let index = 0; index < migrated.decks.length; index += 1) {
        const template = defaults.get(migrated.decks[index].id);
        if (template) migrated.decks[index] = deepClone(template);
      }
    }
  }
  if (version < 13) {
    // v13: 제국을 쉽고 안정적인 입문 세력으로 유지하기 위한 소폭 상향.
    // 평강의 토큰 수와 수월검은 그대로 두고 황실 친위대의 체력만 3에서 4로 높인다.
    // 공식 카드 ID만 템플릿으로 갱신하며 사용자 제작 카드는 보존한다.
    if (Array.isArray(migrated.cards)) {
      const template = DEFAULT_DATA.cards.find(card => card.id === 'emp-guard');
      const index = migrated.cards.findIndex(card => card.id === 'emp-guard');
      if (template && index === -1) migrated.cards.push(deepClone(template));
      else if (template && index >= 0) migrated.cards[index] = deepClone(template);
    }
  }
  if (version < 14) {
    // v14: 덱마다 선택할 수 있는 중립 기본 카드 풀을 확장한다.
    // 공식 신규 카드가 없는 경우에만 추가하며, 같은 ID로 만든 사용자 카드는 덮어쓰지 않는다.
    const neutralBasicIds = new Set([
      'neutral-shieldbearer', 'neutral-archivist', 'neutral-ward-apprentice',
      'neutral-mercenary', 'neutral-pursuer', 'neutral-battlemage',
      'neutral-field-healer', 'neutral-salvager', 'neutral-dismantler',
      'neutral-unbinder', 'neutral-purifier', 'neutral-library-golem',
      'neutral-colossus', 'neutral-missile', 'neutral-rupture',
      'neutral-suppression-wave', 'neutral-reinforcement', 'neutral-first-aid',
      'neutral-deep-study', 'neutral-salvage', 'neutral-retreat',
      'neutral-disjunction', 'neutral-reorganize-links', 'neutral-cleansing-breath',
      'neutral-iron-talisman', 'neutral-balanced-blade', 'neutral-hunter-spear',
    ]);
    if (Array.isArray(migrated.cards)) {
      const existingIds = new Set(migrated.cards.map(card => card.id));
      for (const template of DEFAULT_DATA.cards.filter(card => neutralBasicIds.has(card.id))) {
        if (!existingIds.has(template.id)) migrated.cards.push(deepClone(template));
      }
    }
  }
  if (version < 15) {
    // v15: 협회 입회단을 추가하고, 입회 조건을 일반 사용 조건과 분리한다.
    // 같은 ID로 사용자가 만든 카드는 덮어쓰지 않되 기존 공식 입회자는 새 구조로 갱신한다.
    const associationIds = new Set(DEFAULT_DATA.cards
      .filter(card => card.id.startsWith('association-'))
      .map(card => card.id));
    if (Array.isArray(migrated.cards)) {
      const currentById = new Map(migrated.cards.map((card, index) => [card.id, index]));
      for (const template of DEFAULT_DATA.cards.filter(card => associationIds.has(card.id))) {
        const index = currentById.get(template.id);
        if (template.id === 'association-initiate' && index !== undefined) migrated.cards[index] = deepClone(template);
        else if (index === undefined) migrated.cards.push(deepClone(template));
      }
    }
    if (Array.isArray(migrated.decks)) {
      const template = DEFAULT_DATA.decks.find(deck => deck.id === 'deck-association');
      if (template && !migrated.decks.some(deck => deck.id === template.id)) migrated.decks.push(deepClone(template));
    }
  }

  if (version < 16) {
    // v16: 마탑 연구단을 추가한다. 기존 효과 문법만 사용하며 같은 ID의
    // 사용자 제작 카드는 덮어쓰지 않고 누락된 공식 카드와 덱만 보충한다.
    const towerIds = new Set(DEFAULT_DATA.cards
      .filter(card => card.id.startsWith('tower-'))
      .map(card => card.id));
    if (Array.isArray(migrated.cards)) {
      const existingIds = new Set(migrated.cards.map(card => card.id));
      for (const template of DEFAULT_DATA.cards.filter(card => towerIds.has(card.id))) {
        if (!existingIds.has(template.id)) migrated.cards.push(deepClone(template));
      }
    }
    if (Array.isArray(migrated.decks)) {
      const template = DEFAULT_DATA.decks.find(deck => deck.id === 'deck-tower');
      if (template && !migrated.decks.some(deck => deck.id === template.id)) migrated.decks.push(deepClone(template));
    }
  }
  if (version < 17) {
    // v17: 영웅을 덱 내부 객체에서 독립 heroes 목록으로 분리한다.
    // 공식 덱의 카드 구성은 보존하고 영웅 선택·허용 목록만 새 구조로 갱신한다.
    migrated.heroes = Array.isArray(migrated.heroes) ? migrated.heroes : [];
    const heroIds = new Set(migrated.heroes.map(hero => hero.id));
    for (const template of DEFAULT_DATA.heroes) {
      if (!heroIds.has(template.id)) {
        migrated.heroes.push(deepClone(template));
        heroIds.add(template.id);
      }
    }
    const deckTemplates = new Map(DEFAULT_DATA.decks.map(deck => [deck.id, deck]));
    for (const deck of migrated.decks || []) {
      const template = deckTemplates.get(deck.id);
      const legacyHero = deck.hero;
      const legacyId = canonicalHeroId(legacyHero?.id || deck.heroId || deck.defaultHeroId);
      if (!template && legacyHero && legacyId && !heroIds.has(legacyId)) {
        migrated.heroes.push({
          ...deepClone(legacyHero),
          id: legacyId,
          allowedFactions: [inferDeckFaction(deck)],
        });
        heroIds.add(legacyId);
      }
      if (template) {
        deck.heroId = template.heroId;
      } else {
        const compatibleIds = migrated.heroes
          .filter(hero => inferHeroFaction(hero) === inferDeckFaction(deck))
          .map(hero => hero.id);
        const selected = compatibleIds.includes(legacyId) ? legacyId : compatibleIds[0];
        deck.heroId = selected;
      }
      delete deck.defaultHeroId;
      delete deck.allowedHeroIds;
      delete deck.hero;
    }
  }
  if (version < 18) {
    // v18: 실제 경기에도 최대 전체 턴 안전장치를 추가한다.
    migrated.settings ||= {};
    if (migrated.settings.maxMatchTurns === undefined) migrated.settings.maxMatchTurns = DEFAULT_DATA.settings.maxMatchTurns;
  }
  if (version < 19) {
    // v19: 나탈리아 카스투노바를 중심으로 한 혈족 카드군과 기본 덱을 추가한다.
    // 같은 ID의 사용자 제작 카드는 보존하고 누락된 공식 카드와 덱만 보충한다.
    const bloodlineIds = new Set(DEFAULT_DATA.cards
      .filter(card => card.id.startsWith('bloodline-'))
      .map(card => card.id));
    if (Array.isArray(migrated.cards)) {
      const existingIds = new Set(migrated.cards.map(card => card.id));
      for (const template of DEFAULT_DATA.cards.filter(card => bloodlineIds.has(card.id))) {
        if (!existingIds.has(template.id)) migrated.cards.push(deepClone(template));
      }
    }
    if (Array.isArray(migrated.decks)) {
      const deckTemplate = DEFAULT_DATA.decks.find(deck => deck.id === 'deck-bloodline');
      if (deckTemplate && !migrated.decks.some(deck => deck.id === deckTemplate.id)) migrated.decks.push(deepClone(deckTemplate));
    }
  }
  if (version < 20) {
    // v20: 나탈리아가 상대 유폐 효과를 받을 때 무덤으로 파괴되도록 교체 판정을 추가한다.
    // 기존 v19 저장의 공식 나탈리아에도 판정 속성을 보충한다.
    const natalia = Array.isArray(migrated.cards)
      ? migrated.cards.find(card => card.id === 'bloodline-natalia')
      : null;
    const template = DEFAULT_DATA.cards.find(card => card.id === 'bloodline-natalia');
    if (natalia && template) {
      natalia.exileReplacement = 'destroy';
      const oldOfficialText = '유일. 흡혈. 다른 아군 혈족 하수인은 공격력 +1. 내 턴이 시작될 때 내 영웅을 2 회복한다.';
      if (natalia.text === oldOfficialText) {
        natalia.text = '유일. 흡혈. 상대 효과로 유폐될 경우, 대신 파괴된다. 다른 아군 혈족 하수인은 공격력 +1. 내 턴이 시작될 때 내 영웅을 2 회복한다.';
      }
    }
  }
  if (version < 21) {
    // v21: 공식 영웅을 최초 합의한 9종으로 다시 고정한다.
    // v19에서 잘못 추가된 카스투노바의 집사는 제거하고 혈족 덱은 황녀 평강을 사용한다.
    migrated.heroes = deepClone(DEFAULT_DATA.heroes);
    for (const deck of migrated.decks || []) {
      const faction = inferDeckFaction(deck);
      const referencedSteward = [deck.heroId, deck.defaultHeroId, ...(deck.allowedHeroIds || [])]
        .some(id => canonicalHeroId(id) === 'hero-bloodline-steward');
      if (faction === 'bloodline' || referencedSteward) {
        deck.faction = 'bloodline';
        deck.heroId = 'hero-pyeonggang';
        deck.defaultHeroId = 'hero-pyeonggang';
        deck.allowedHeroIds = ['hero-pyeonggang'];
      }
      delete deck.hero;
    }
  }
  if (version < 22) {
    // v22: 고정 9영웅의 능력을 범용 역할 중심으로 재조정한다.
    // 공식 영웅은 normalizeData에서 현재 카탈로그로 교체되며, 지그문트가 소환하는
    // 생성 전용 토큰만 구형 저장의 카드 목록에 보충한다.
    if (Array.isArray(migrated.cards)) {
      const staff = DEFAULT_DATA.cards.find(card => card.id === 'association-field-staff-token');
      if (staff && !migrated.cards.some(card => card.id === staff.id)) migrated.cards.push(deepClone(staff));
    }
    migrated.heroes = deepClone(DEFAULT_DATA.heroes);
  }
  if (version < 23) {
    // v23: 세리아의 반복 가능한 광역 봉합을 단일 대상 2 봉합으로 하향한다.
    // 공식 영웅 정의는 항상 현재 고정 9영웅 카탈로그로 교체한다.
    migrated.heroes = deepClone(DEFAULT_DATA.heroes);
  }
  if (version < 24 && Array.isArray(migrated.cards)) {
    // v24: 첫 나탈리아 확보량을 더 늘리는 대신, 나탈리아가 제거된 직후
    // 재초대장을 생성해 두 번째 접근을 보장한다. 기본 혈족 덱에서는 저비용
    // 조건부 카드 2장을 빼고 5~6비용 중반 하수인을 각각 1장 투입한다.
    // 같은 ID의 사용자 제작 카드는 덮어쓰지 않고, 구형 공식 정의와 정확히
    // 일치하는 카드와 기본 덱만 새 공식 정의로 갱신한다.
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of ['bloodline-reinvitation', 'bloodline-bloodmoon-executor', 'bloodline-kastunova-elder']) {
      if (!migrated.cards.some(card => card.id === cardId) && templates.has(cardId)) {
        migrated.cards.push(deepClone(templates.get(cardId)));
      }
    }

    const natalia = migrated.cards.find(card => card.id === 'bloodline-natalia');
    const nataliaTemplate = templates.get('bloodline-natalia');
    const oldNataliaText = '유일. 흡혈. 상대 효과로 유폐될 경우, 대신 파괴된다. 다른 아군 혈족 하수인은 공격력 +1. 내 턴이 시작될 때 내 영웅을 2 회복한다.';
    const oldNataliaEffects = [{ trigger: 'turnStart', type: 'heal', target: 'friendlyHero', amount: 2 }];
    if (natalia && nataliaTemplate
      && natalia.cost === 5 && natalia.attack === 4 && natalia.health === 6
      && natalia.text === oldNataliaText
      && JSON.stringify(natalia.effects || []) === JSON.stringify(oldNataliaEffects)) {
      natalia.text = nataliaTemplate.text;
      natalia.effects = deepClone(nataliaTemplate.effects);
      natalia.tags = deepClone(nataliaTemplate.tags);
      natalia.exileReplacement = nataliaTemplate.exileReplacement;
      natalia.artUrl = nataliaTemplate.artUrl;
      natalia.auras = deepClone(nataliaTemplate.auras);
    }

    const keeper = migrated.cards.find(card => card.id === 'bloodline-coffin-keeper');
    const keeperTemplate = templates.get('bloodline-coffin-keeper');
    const oldKeeperText = '도발. 죽음: 내 무덤에서 나탈리아 카스투노바를 찾아 손으로 가져온다.';
    const oldKeeperEffects = [{ trigger: 'onDeath', type: 'searchCard', cardId: 'bloodline-natalia', fromZones: ['graveyard'], to: 'hand' }];
    if (keeper && keeperTemplate
      && keeper.cost === 4 && keeper.attack === 3 && keeper.health === 5
      && keeper.text === oldKeeperText
      && JSON.stringify(keeper.effects || []) === JSON.stringify(oldKeeperEffects)) {
      keeper.attack = keeperTemplate.attack;
      keeper.health = keeperTemplate.health;
      keeper.tags = deepClone(keeperTemplate.tags);
    }

    const bloodlineDeck = (migrated.decks || []).find(deck => deck.id === 'deck-bloodline');
    const bloodlineTemplate = DEFAULT_DATA.decks.find(deck => deck.id === 'deck-bloodline');
    const oldOfficialCards = [
      { cardId: 'bloodline-house-servant', count: 2 }, { cardId: 'bloodline-rose-page', count: 2 }, { cardId: 'bloodline-invitation', count: 2 },
      { cardId: 'bloodline-blood-oath', count: 1 }, { cardId: 'bloodline-herald', count: 2 }, { cardId: 'bloodline-physician', count: 2 },
      { cardId: 'bloodline-night-stalker', count: 2 }, { cardId: 'bloodline-rose-guard', count: 2 }, { cardId: 'bloodline-crimson-rite', count: 2 },
      { cardId: 'bloodline-crimson-duelist', count: 2 }, { cardId: 'bloodline-coffin-keeper', count: 2 }, { cardId: 'bloodline-natalia', count: 1 },
      { cardId: 'bloodline-night-banquet', count: 2 }, { cardId: 'bloodline-return', count: 2 },
      { cardId: 'bloodline-rose-thorn', count: 2 }, { cardId: 'neutral-rift', count: 2 },
    ];
    if (bloodlineDeck && bloodlineTemplate
      && JSON.stringify(bloodlineDeck.cards || []) === JSON.stringify(oldOfficialCards)) {
      bloodlineDeck.cards = deepClone(bloodlineTemplate.cards);
    }
  }

  if (version < 25 && Array.isArray(migrated.cards)) {
    // v25: 핏빛 재초대장을 1비용으로 낮추고 나탈리아에게 속공을 부여한다.
    // 구형 공식 정의와 모든 필드가 일치하는 카드만 갱신해 같은 ID의 사용자 수정은 보존한다.
    const sameRecord = (left, right) => {
      if (!left || !right) return false;
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) return false;
      return leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
    };

    const reinvitation = migrated.cards.find(card => card.id === 'bloodline-reinvitation');
    const reinvitationTemplate = DEFAULT_DATA.cards.find(card => card.id === 'bloodline-reinvitation');
    const oldReinvitation = {
      id: 'bloodline-reinvitation',
      name: '핏빛 재초대장',
      faction: 'bloodline',
      type: 'spell',
      cost: 4,
      text: '생성 전용. 내 무덤에서 나탈리아 카스투노바를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.',
      effects: [
        { trigger: 'onPlay', type: 'searchCard', cardId: 'bloodline-natalia', fromZones: ['graveyard'], to: 'hand', fallbackDraw: 1 },
      ],
      tags: ['bloodline', 'generated', 'search', 'natalia'],
      token: true,
      collectible: false,
    };
    if (reinvitationTemplate && sameRecord(reinvitation, oldReinvitation)) {
      Object.assign(reinvitation, deepClone(reinvitationTemplate));
    }

    const natalia = migrated.cards.find(card => card.id === 'bloodline-natalia');
    const nataliaTemplate = DEFAULT_DATA.cards.find(card => card.id === 'bloodline-natalia');
    const oldNatalia = {
      id: 'bloodline-natalia',
      name: '나탈리아 카스투노바',
      faction: 'bloodline',
      type: 'unit',
      cost: 5,
      attack: 4,
      health: 6,
      text: '유일. 흡혈. 상대 효과로 유폐될 경우, 대신 파괴된다. 다른 아군 혈족 하수인은 공격력 +1. 내 턴이 시작될 때 내 영웅을 2 회복한다. 이번 게임에서 처음 죽을 때 핏빛 재초대장 1장을 손에 생성한다.',
      tags: ['unique', 'lifesteal', 'bloodline', 'natalia', 'engine'],
      effects: [
        { trigger: 'turnStart', type: 'heal', target: 'friendlyHero', amount: 2 },
        { trigger: 'onDeath', type: 'createCard', cardId: 'bloodline-reinvitation', zone: 'hand', side: 'friendly', amount: 1, oncePerGameKey: 'bloodline-natalia-reinvitation' },
      ],
      exileReplacement: 'destroy',
      artUrl: 'assets/cards/natalia-kastunova.png',
      auras: [
        { type: 'stat', target: 'allOtherFriendlyUnits', attack: 1, health: 0, filter: { tag: 'bloodline' } },
      ],
    };
    if (nataliaTemplate && sameRecord(natalia, oldNatalia)) {
      Object.assign(natalia, deepClone(nataliaTemplate));
    }
  }


  if (version < 26) {
    // v26: 혈족 외 기본 덱에도 코어 카드 접근 수단을 각 1장씩만 추가한다.
    // 새 서치는 덱만 참조하고 손으로 가져오며, 생성·무덤 회수·직접 소환은 지원하지 않는다.
    // 구형 공식 기본 덱과 정확히 일치하는 경우에만 구성을 갱신해 사용자 제작 덱은 보존한다.
    const newCardIds = [
      'emp-royal-summons',
      'suwume-divine-revelation',
      'seria-mother-thread',
      'association-executive-call',
      'tower-lead-researcher-call',
    ];
    if (Array.isArray(migrated.cards)) {
      const existingIds = new Set(migrated.cards.map(card => card.id));
      for (const cardId of newCardIds) {
        const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
        if (template && !existingIds.has(cardId)) migrated.cards.push(deepClone(template));
      }
    }

    const oldDeckCards = {
      'deck-empire': [
        { cardId: 'emp-recruit', count: 2 }, { cardId: 'emp-guard', count: 2 }, { cardId: 'emp-smith', count: 2 }, { cardId: 'emp-rider', count: 2 }, { cardId: 'emp-standard', count: 2 },
        { cardId: 'emp-general', count: 2 }, { cardId: 'emp-pyeonggang', count: 1 }, { cardId: 'emp-blade', count: 2 }, { cardId: 'emp-command', count: 2 }, { cardId: 'emp-volley', count: 2 },
        { cardId: 'neutral-insight', count: 2 }, { cardId: 'neutral-warden', count: 2 }, { cardId: 'neutral-rift', count: 2 }, { cardId: 'emp-armorer', count: 2 }, { cardId: 'emp-medic', count: 2 }, { cardId: 'neutral-dismantle', count: 1 },
      ],
      'deck-suwume': [
        { cardId: 'suwume-larva', count: 2 }, { cardId: 'suwume-cultist', count: 2 }, { cardId: 'suwume-viper', count: 2 }, { cardId: 'suwume-inoculator', count: 2 }, { cardId: 'suwume-alchemist', count: 2 },
        { cardId: 'suwume-blightguard', count: 2 }, { cardId: 'suwume-plaguecaller', count: 2 }, { cardId: 'suwume-serpentia', count: 1 }, { cardId: 'suwume-god', count: 1 }, { cardId: 'suwume-drop', count: 2 },
        { cardId: 'suwume-spread', count: 2 }, { cardId: 'suwume-burst', count: 2 }, { cardId: 'suwume-prolong', count: 2 }, { cardId: 'neutral-insight', count: 2 }, { cardId: 'neutral-warden', count: 2 }, { cardId: 'neutral-rift', count: 2 },
      ],
      'deck-seria': [
        { cardId: 'seria-threadling', count: 2 }, { cardId: 'seria-stitcher', count: 2 }, { cardId: 'seria-broodkeeper', count: 2 }, { cardId: 'seria-duelist', count: 2 }, { cardId: 'seria-silk-bastion', count: 2 },
        { cardId: 'seria-matron', count: 2 }, { cardId: 'seria-cocoon-sentinel', count: 2 }, { cardId: 'seria-goddess', count: 1 }, { cardId: 'seria-duel-web', count: 2 }, { cardId: 'seria-mending', count: 2 },
        { cardId: 'seria-unravel', count: 2 }, { cardId: 'neutral-insight', count: 2 }, { cardId: 'neutral-warden', count: 2 }, { cardId: 'neutral-rift', count: 2 }, { cardId: 'neutral-revival', count: 2 }, { cardId: 'neutral-field-mender', count: 1 },
      ],
      'deck-association': [
        { cardId: 'association-apprentice', count: 2 }, { cardId: 'association-clerk', count: 2 }, { cardId: 'association-examiner', count: 2 }, { cardId: 'association-initiate', count: 2 },
        { cardId: 'association-field-agent', count: 2 }, { cardId: 'association-specialist', count: 2 }, { cardId: 'association-veteran', count: 2 },
        { cardId: 'association-sigmund', count: 1 }, { cardId: 'association-arakin', count: 1 },
        { cardId: 'association-recommendation', count: 2 }, { cardId: 'association-training', count: 2 }, { cardId: 'association-field-order', count: 2 },
        { cardId: 'association-report', count: 2 }, { cardId: 'association-sanction', count: 2 }, { cardId: 'association-emergency-call', count: 2 },
        { cardId: 'neutral-warden', count: 2 },
      ],
      'deck-tower': [
        { cardId: 'tower-apprentice', count: 2 }, { cardId: 'tower-assistant', count: 2 }, { cardId: 'tower-warder', count: 2 }, { cardId: 'tower-theorist', count: 2 },
        { cardId: 'tower-safety-officer', count: 2 }, { cardId: 'tower-virgil', count: 1 }, { cardId: 'tower-measuring-golem', count: 2 }, { cardId: 'tower-miriam', count: 1 },
        { cardId: 'tower-archive-golem', count: 2 }, { cardId: 'tower-moses', count: 1 },
        { cardId: 'tower-spark', count: 2 }, { cardId: 'tower-ward', count: 2 }, { cardId: 'tower-analysis', count: 2 }, { cardId: 'tower-variable-adjustment', count: 2 },
        { cardId: 'tower-formula-review', count: 2 }, { cardId: 'tower-backflow', count: 2 }, { cardId: 'neutral-rift', count: 1 },
      ],
    };
    for (const [deckId, oldCards] of Object.entries(oldDeckCards)) {
      const deck = (migrated.decks || []).find(candidate => candidate.id === deckId);
      const template = DEFAULT_DATA.decks.find(candidate => candidate.id === deckId);
      if (deck && template && JSON.stringify(deck.cards || []) === JSON.stringify(oldCards)) {
        deck.cards = deepClone(template.cards);
      }
    }
  }

  if (version < 27) {
    // v27: 카드와 영웅을 늘리지 않고 기존 카드 풀을 재조합한 공식 대체 덱 6종을 추가한다.
    // 기존 덱과 사용자 제작 덱은 수정하지 않으며, 새 공식 ID가 없는 경우에만 템플릿을 보충한다.
    const alternateDeckIds = [
      'deck-empire-arsenal',
      'deck-suwume-burst',
      'deck-seria-duel',
      'deck-association-audit',
      'deck-tower-ward',
      'deck-bloodline-hunt',
    ];
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
    const existingDeckIds = new Set(migrated.decks.map(deck => deck?.id).filter(Boolean));
    for (const deckId of alternateDeckIds) {
      const template = DEFAULT_DATA.decks.find(deck => deck.id === deckId);
      if (template && !existingDeckIds.has(deckId)) {
        migrated.decks.push(deepClone(template));
        existingDeckIds.add(deckId);
      }
    }
  }

  if (version < 28) {
    // v28: 각 세력에 5장씩, 총 30장의 선택형 카드 풀을 추가한다.
    // 같은 ID의 사용자 카드는 보존하고 누락된 공식 카드만 보충한다.
    // v27의 공식 대체 덱을 그대로 사용 중인 경우에만 새 선택지를 시연하는 구성으로 갱신한다.
    const expansionIds = DEFAULT_DATA.cards
      .filter(card => (card.tags || []).some(tag => String(tag).startsWith('branch-')))
      .map(card => card.id);
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingCardIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const cardId of expansionIds) {
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (template && !existingCardIds.has(cardId)) {
        migrated.cards.push(deepClone(template));
        existingCardIds.add(cardId);
      }
    }

    const oldAlternateCards = {
      'deck-empire-arsenal': [
        { cardId: 'emp-recruit', count: 2 }, { cardId: 'emp-guard', count: 2 }, { cardId: 'emp-smith', count: 2 }, { cardId: 'emp-rider', count: 2 }, { cardId: 'emp-medic', count: 2 },
        { cardId: 'emp-standard', count: 2 }, { cardId: 'emp-armorer', count: 2 }, { cardId: 'emp-general', count: 2 }, { cardId: 'emp-pyeonggang', count: 1 },
        { cardId: 'neutral-pursuer', count: 2 }, { cardId: 'neutral-warden', count: 2 },
        { cardId: 'emp-blade', count: 2 }, { cardId: 'neutral-balanced-blade', count: 2 }, { cardId: 'emp-command', count: 2 },
        { cardId: 'emp-royal-summons', count: 1 }, { cardId: 'neutral-rift', count: 2 },
      ],
      'deck-suwume-burst': [
        { cardId: 'suwume-larva', count: 2 }, { cardId: 'suwume-cultist', count: 2 }, { cardId: 'suwume-viper', count: 2 }, { cardId: 'suwume-inoculator', count: 2 },
        { cardId: 'suwume-alchemist', count: 2 }, { cardId: 'suwume-blightguard', count: 2 }, { cardId: 'suwume-plaguecaller', count: 2 },
        { cardId: 'suwume-serpentia', count: 1 }, { cardId: 'suwume-god', count: 1 }, { cardId: 'neutral-pursuer', count: 2 }, { cardId: 'neutral-battlemage', count: 1 },
        { cardId: 'suwume-drop', count: 2 }, { cardId: 'suwume-spread', count: 2 }, { cardId: 'suwume-burst', count: 2 },
        { cardId: 'suwume-divine-revelation', count: 1 }, { cardId: 'neutral-insight', count: 1 }, { cardId: 'neutral-warden', count: 2 }, { cardId: 'neutral-rift', count: 1 },
      ],
      'deck-seria-duel': [
        { cardId: 'seria-threadling', count: 2 }, { cardId: 'seria-stitcher', count: 2 }, { cardId: 'seria-duelist', count: 2 }, { cardId: 'seria-silk-bastion', count: 2 },
        { cardId: 'seria-matron', count: 2 }, { cardId: 'seria-cocoon-sentinel', count: 2 }, { cardId: 'seria-goddess', count: 1 },
        { cardId: 'neutral-pursuer', count: 2 }, { cardId: 'neutral-warden', count: 2 },
        { cardId: 'seria-duel-web', count: 2 }, { cardId: 'seria-mending', count: 2 }, { cardId: 'seria-mother-thread', count: 1 },
        { cardId: 'seria-broodkeeper', count: 2 }, { cardId: 'neutral-rift', count: 1 }, { cardId: 'neutral-rupture', count: 1 }, { cardId: 'neutral-revival', count: 2 }, { cardId: 'neutral-insight', count: 2 },
      ],
      'deck-association-audit': [
        { cardId: 'association-apprentice', count: 2 }, { cardId: 'association-clerk', count: 2 }, { cardId: 'association-field-agent', count: 2 },
        { cardId: 'association-specialist', count: 2 }, { cardId: 'association-veteran', count: 2 }, { cardId: 'association-sigmund', count: 1 }, { cardId: 'association-arakin', count: 1 },
        { cardId: 'neutral-warden', count: 2 }, { cardId: 'neutral-battlemage', count: 2 }, { cardId: 'neutral-pursuer', count: 2 },
        { cardId: 'association-recommendation', count: 2 }, { cardId: 'association-field-order', count: 2 }, { cardId: 'association-report', count: 2 },
        { cardId: 'association-sanction', count: 2 }, { cardId: 'association-executive-call', count: 1 },
        { cardId: 'neutral-rift', count: 1 }, { cardId: 'neutral-suppression-wave', count: 1 }, { cardId: 'neutral-first-aid', count: 1 },
      ],
      'deck-tower-ward': [
        { cardId: 'tower-apprentice', count: 2 }, { cardId: 'tower-assistant', count: 2 }, { cardId: 'tower-warder', count: 2 }, { cardId: 'tower-theorist', count: 2 },
        { cardId: 'tower-safety-officer', count: 2 }, { cardId: 'tower-virgil', count: 1 }, { cardId: 'tower-miriam', count: 1 }, { cardId: 'tower-archive-golem', count: 2 },
        { cardId: 'tower-moses', count: 1 }, { cardId: 'neutral-library-golem', count: 2 }, { cardId: 'neutral-field-mender', count: 2 },
        { cardId: 'tower-lead-researcher-call', count: 1 }, { cardId: 'tower-spark', count: 2 }, { cardId: 'tower-ward', count: 2 }, { cardId: 'neutral-shieldbearer', count: 2 },
        { cardId: 'tower-formula-review', count: 1 }, { cardId: 'neutral-iron-talisman', count: 2 }, { cardId: 'neutral-rift', count: 1 },
      ],
      'deck-bloodline-hunt': [
        { cardId: 'bloodline-house-servant', count: 2 }, { cardId: 'bloodline-rose-page', count: 2 }, { cardId: 'bloodline-herald', count: 1 },
        { cardId: 'bloodline-physician', count: 2 }, { cardId: 'bloodline-night-stalker', count: 2 }, { cardId: 'bloodline-rose-guard', count: 2 },
        { cardId: 'bloodline-crimson-duelist', count: 2 }, { cardId: 'bloodline-natalia', count: 1 }, { cardId: 'bloodline-bloodmoon-executor', count: 2 },
        { cardId: 'neutral-pursuer', count: 2 }, { cardId: 'neutral-mercenary', count: 2 },
        { cardId: 'bloodline-invitation', count: 1 }, { cardId: 'bloodline-blood-oath', count: 2 }, { cardId: 'bloodline-crimson-rite', count: 2 },
        { cardId: 'bloodline-rose-thorn', count: 2 }, { cardId: 'bloodline-night-banquet', count: 2 }, { cardId: 'bloodline-return', count: 1 },
      ],
    };
    for (const [deckId, oldCards] of Object.entries(oldAlternateCards)) {
      const deck = (migrated.decks || []).find(candidate => candidate.id === deckId);
      const template = DEFAULT_DATA.decks.find(candidate => candidate.id === deckId);
      if (deck && template && JSON.stringify(deck.cards || []) === JSON.stringify(oldCards)) {
        deck.cards = deepClone(template.cards);
      }
    }
  }

  if (version < 29) {
    // v29: 각 덱의 코어 카드 재접근과 핵심 기믹의 즉시 영향력을 보강한다.
    // 신규 서치 카드는 누락된 경우에만 추가하고, 기존 공식 카드·덱은 v28 원본과
    // 정확히 일치할 때만 갱신하여 같은 ID의 사용자 수정과 사용자 덱을 보존한다.
    const sameRecord = (left, right) => {
      if (!left || !right) return false;
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) return false;
      return leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
    };
    const newCardIds =     [
      "emp-princess-escort",
      "emp-arsenal-ledger",
      "suwume-apostle-omen",
      "association-chairman-call",
      "association-arakin-call",
      "tower-virgil-call",
      "tower-miriam-call",
      "tower-moses-call",
      "bloodline-hunt-muster"
    ];
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingCardIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const cardId of newCardIds) {
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (template && !existingCardIds.has(cardId)) {
        migrated.cards.push(deepClone(template));
        existingCardIds.add(cardId);
      }
    }

    const oldOfficialCards =     {
      "emp-supply-quartermaster": {
        "id": "emp-supply-quartermaster",
        "name": "황실 병참장교",
        "faction": "empire",
        "type": "unit",
        "cost": 3,
        "attack": 2,
        "health": 4,
        "text": "소환 시 수월검 1장을 손에 생성한다.",
        "tags": [
          "empire",
          "equipment",
          "value",
          "branch-equipment"
        ],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "createCard",
            "cardId": "emp-blade",
            "zone": "hand",
            "side": "friendly",
            "amount": 1
          }
        ]
      },
      "emp-royal-summons": {
        "id": "emp-royal-summons",
        "name": "황실 소집령",
        "faction": "empire",
        "type": "spell",
        "cost": 2,
        "text": "내 덱에서 황녀 평강을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.",
        "effects": [
          {
            "trigger": "onPlay",
            "type": "searchCard",
            "cardId": "emp-pyeonggang",
            "fromZones": [
              "deck"
            ],
            "to": "hand",
            "fallbackDraw": 1
          }
        ],
        "tags": [
          "empire",
          "search",
          "core"
        ]
      },
      "suwume-serpentia": {
        "id": "suwume-serpentia",
        "name": "극소신의 사도, 세르펜티아",
        "faction": "suwume",
        "type": "unit",
        "cost": 5,
        "attack": 4,
        "health": 6,
        "text": "유일. 내 턴이 시작될 때 모든 적 하수인에게 중독을 부여한다.",
        "tags": [
          "unique"
        ],
        "effects": [
          {
            "trigger": "turnStart",
            "type": "applyStatus",
            "target": "allEnemyUnits",
            "status": "poison",
            "stacks": 1,
            "duration": 2
          }
        ]
      },
      "suwume-god": {
        "id": "suwume-god",
        "name": "극소신 스우메",
        "faction": "suwume",
        "type": "unit",
        "cost": 5,
        "attack": 6,
        "health": 8,
        "text": "유일. 소환 시 마나 4를 회복하고 상대 덱에 극소신 스우메의 분신을 섞어 넣는다.",
        "tags": [
          "unique"
        ],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "gainMana",
            "amount": 4
          },
          {
            "trigger": "onPlay",
            "type": "createCard",
            "cardId": "suwume-fragment",
            "zone": "deck",
            "side": "enemy",
            "amount": 1,
            "shuffle": true
          }
        ]
      },
      "suwume-plaguecaller": {
        "id": "suwume-plaguecaller",
        "name": "역병을 부르는 자",
        "faction": "suwume",
        "type": "unit",
        "cost": 4,
        "attack": 3,
        "health": 5,
        "text": "소환 시 모든 중독된 적 하수인에게 중독 스택만큼 피해를 준다.",
        "tags": [],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "damageFromStatus",
            "target": "allEnemyUnits",
            "status": "poison",
            "multiplier": 1
          }
        ]
      },
      "suwume-burst": {
        "id": "suwume-burst",
        "name": "폭독",
        "faction": "suwume",
        "type": "spell",
        "cost": 3,
        "text": "선택한 중독된 적 하수인에게 폭독을 부여하고 1 피해를 준다. 그 하수인이 죽으면 조종자에게 사망 당시 중독 스택만큼 피해를 준다.",
        "effects": [
          {
            "trigger": "onPlay",
            "type": "applyStatus",
            "target": "chosenPoisonedEnemyUnit",
            "targetKey": "victim",
            "status": "explosivePoison",
            "stacks": 1,
            "duration": null
          },
          {
            "trigger": "onPlay",
            "type": "damage",
            "target": "chosenPoisonedEnemyUnit",
            "targetKey": "victim",
            "amount": 1
          }
        ],
        "tags": []
      },
      "suwume-divine-revelation": {
        "id": "suwume-divine-revelation",
        "name": "극소신의 계시",
        "faction": "suwume",
        "type": "spell",
        "cost": 2,
        "text": "내 덱에서 극소신 스우메를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.",
        "effects": [
          {
            "trigger": "onPlay",
            "type": "searchCard",
            "cardId": "suwume-god",
            "fromZones": [
              "deck"
            ],
            "to": "hand",
            "fallbackDraw": 1
          }
        ],
        "tags": [
          "suwume",
          "search",
          "core"
        ]
      },
      "seria-duelist": {
        "id": "seria-duelist",
        "name": "결투실을 뽑는 자",
        "faction": "seria",
        "type": "unit",
        "cost": 3,
        "attack": 3,
        "health": 4,
        "text": "소환 시 선택한 적 하수인과 연결한다.",
        "tags": [],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "connect",
            "target": "self",
            "secondaryTarget": "chosenEnemyUnit"
          }
        ]
      },
      "seria-goddess": {
        "id": "seria-goddess",
        "name": "거미모신 세리아",
        "faction": "seria",
        "type": "unit",
        "cost": 7,
        "attack": 5,
        "health": 9,
        "text": "유일. 소환 시 다른 아군 하수인 최대 둘과 연결한다. 내 턴이 시작될 때 상처 입은 모든 아군 하수인을 1 봉합한다.",
        "tags": [
          "unique"
        ],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "connect",
            "target": "self",
            "secondaryTarget": "allOtherFriendlyUnits",
            "optionalSecondaryTarget": true
          },
          {
            "trigger": "turnStart",
            "type": "repair",
            "target": "allDamagedFriendlyUnits",
            "amount": 1
          }
        ]
      },
      "seria-mother-thread": {
        "id": "seria-mother-thread",
        "name": "모신의 실마리",
        "faction": "seria",
        "type": "spell",
        "cost": 2,
        "text": "내 덱에서 거미모신 세리아를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.",
        "effects": [
          {
            "trigger": "onPlay",
            "type": "searchCard",
            "cardId": "seria-goddess",
            "fromZones": [
              "deck"
            ],
            "to": "hand",
            "fallbackDraw": 1
          }
        ],
        "tags": [
          "seria",
          "search",
          "core"
        ]
      },
      "association-initiate": {
        "id": "association-initiate",
        "name": "협회 입회자",
        "faction": "association",
        "type": "unit",
        "cost": 3,
        "attack": 3,
        "health": 4,
        "text": "이번 게임에서 내 영웅 능력을 1회 이상 사용했다면 소환할 수 있다.",
        "tags": [],
        "effects": [],
        "admissionConditions": [
          {
            "type": "gameStat",
            "side": "friendly",
            "stat": "heroPowerUses",
            "min": 1
          }
        ]
      },
      "association-sigmund": {
        "id": "association-sigmund",
        "name": "협회장 지그문트",
        "faction": "association",
        "type": "unit",
        "cost": 7,
        "attack": 4,
        "health": 7,
        "text": "유일. 소환 시 현장 파견 마법사 하나를 입회 조건을 무시하고 소환한다.",
        "tags": [
          "unique",
          "association"
        ],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "summon",
            "cardId": "association-field-agent",
            "amount": 1,
            "bypassAdmission": true
          }
        ]
      },
      "association-arakin": {
        "id": "association-arakin",
        "name": "아라킨 린스테드",
        "faction": "association",
        "type": "unit",
        "cost": 6,
        "attack": 3,
        "health": 5,
        "text": "유일. 소환 시 협회 전투술사 하나를 입회 조건을 무시하고 소환한다.",
        "tags": [
          "unique",
          "association"
        ],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "summon",
            "cardId": "association-specialist",
            "amount": 1,
            "bypassAdmission": true
          }
        ]
      },
      "association-emergency-call": {
        "id": "association-emergency-call",
        "name": "협회 긴급 소집",
        "faction": "association",
        "type": "spell",
        "cost": 4,
        "text": "협회 입회자 하나를 입회 조건을 무시하고 소환한다.",
        "effects": [
          {
            "trigger": "onPlay",
            "type": "summon",
            "cardId": "association-initiate",
            "amount": 1,
            "bypassAdmission": true
          }
        ],
        "tags": [
          "association",
          "summon"
        ]
      },
      "association-audit-notice": {
        "id": "association-audit-notice",
        "name": "감사 결과 통보",
        "faction": "association",
        "type": "spell",
        "cost": 4,
        "text": "선택한 적 하수인에게 4 피해. 이번 게임에서 적 하수인을 2체 이상 파괴했다면 카드 1장을 뽑는다.",
        "effects": [
          {
            "trigger": "onPlay",
            "type": "damage",
            "target": "chosenEnemyUnit",
            "amount": 4
          },
          {
            "trigger": "onPlay",
            "type": "draw",
            "amount": 1,
            "conditions": [
              {
                "type": "gameStat",
                "side": "friendly",
                "stat": "unitsDestroyed",
                "min": 2
              }
            ]
          }
        ],
        "tags": [
          "association",
          "removal",
          "draw",
          "branch-removal"
        ]
      },
      "tower-miriam": {
        "id": "tower-miriam",
        "name": "준특급 마법사 미리암 아인슈타인",
        "faction": "tower",
        "type": "unit",
        "cost": 5,
        "attack": 4,
        "health": 6,
        "text": "유일. 이 하수인이 필드에 있는 동안 내 주문 비용이 1 감소한다.",
        "tags": [
          "unique",
          "tower",
          "spell-support"
        ],
        "effects": [],
        "costModifiers": [
          {
            "side": "friendly",
            "operation": "add",
            "amount": -1,
            "filter": {
              "type": "spell"
            }
          }
        ]
      },
      "tower-moses": {
        "id": "tower-moses",
        "name": "모제스 아인슈타인",
        "faction": "tower",
        "type": "unit",
        "cost": 7,
        "attack": 6,
        "health": 7,
        "text": "유일. 소환 시 카드 2장을 뽑는다. 이번 게임에서 주문을 6회 이상 사용했다면 모든 적 하수인에게 2 피해.",
        "tags": [
          "unique",
          "tower",
          "finisher"
        ],
        "effects": [
          {
            "trigger": "onPlay",
            "type": "draw",
            "amount": 2
          },
          {
            "trigger": "onPlay",
            "type": "damage",
            "target": "allEnemyUnits",
            "amount": 2,
            "conditions": [
              {
                "type": "gameStat",
                "side": "friendly",
                "stat": "spellsPlayed",
                "min": 6
              }
            ]
          }
        ]
      },
      "bloodline-night-heir": {
        "id": "bloodline-night-heir",
        "name": "밤의 후계자",
        "faction": "bloodline",
        "type": "unit",
        "cost": 4,
        "attack": 4,
        "health": 5,
        "text": "흡혈.",
        "tags": [
          "lifesteal",
          "bloodline",
          "midrange",
          "branch-lifesteal"
        ],
        "effects": []
      }
    };
    for (const [cardId, oldRecord] of Object.entries(oldOfficialCards)) {
      const current = migrated.cards.find(card => card.id === cardId);
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (current && template && sameRecord(current, oldRecord)) {
        Object.keys(current).forEach(key => delete current[key]);
        Object.assign(current, deepClone(template));
      }
    }

    const oldOfficialDeckCards =     {
      "deck-empire": [
        {
          "cardId": "emp-recruit",
          "count": 2
        },
        {
          "cardId": "emp-guard",
          "count": 2
        },
        {
          "cardId": "emp-smith",
          "count": 2
        },
        {
          "cardId": "emp-rider",
          "count": 2
        },
        {
          "cardId": "emp-standard",
          "count": 2
        },
        {
          "cardId": "emp-general",
          "count": 2
        },
        {
          "cardId": "emp-pyeonggang",
          "count": 1
        },
        {
          "cardId": "emp-blade",
          "count": 2
        },
        {
          "cardId": "emp-command",
          "count": 2
        },
        {
          "cardId": "emp-volley",
          "count": 2
        },
        {
          "cardId": "neutral-insight",
          "count": 1
        },
        {
          "cardId": "emp-royal-summons",
          "count": 1
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 2
        },
        {
          "cardId": "emp-armorer",
          "count": 2
        },
        {
          "cardId": "emp-medic",
          "count": 2
        },
        {
          "cardId": "neutral-dismantle",
          "count": 1
        }
      ],
      "deck-suwume": [
        {
          "cardId": "suwume-larva",
          "count": 2
        },
        {
          "cardId": "suwume-cultist",
          "count": 2
        },
        {
          "cardId": "suwume-viper",
          "count": 2
        },
        {
          "cardId": "suwume-inoculator",
          "count": 2
        },
        {
          "cardId": "suwume-alchemist",
          "count": 2
        },
        {
          "cardId": "suwume-blightguard",
          "count": 2
        },
        {
          "cardId": "suwume-plaguecaller",
          "count": 2
        },
        {
          "cardId": "suwume-serpentia",
          "count": 1
        },
        {
          "cardId": "suwume-god",
          "count": 1
        },
        {
          "cardId": "suwume-drop",
          "count": 2
        },
        {
          "cardId": "suwume-spread",
          "count": 2
        },
        {
          "cardId": "suwume-burst",
          "count": 2
        },
        {
          "cardId": "suwume-prolong",
          "count": 2
        },
        {
          "cardId": "neutral-insight",
          "count": 1
        },
        {
          "cardId": "suwume-divine-revelation",
          "count": 1
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 2
        }
      ],
      "deck-seria": [
        {
          "cardId": "seria-threadling",
          "count": 2
        },
        {
          "cardId": "seria-stitcher",
          "count": 2
        },
        {
          "cardId": "seria-broodkeeper",
          "count": 2
        },
        {
          "cardId": "seria-duelist",
          "count": 2
        },
        {
          "cardId": "seria-silk-bastion",
          "count": 2
        },
        {
          "cardId": "seria-matron",
          "count": 2
        },
        {
          "cardId": "seria-cocoon-sentinel",
          "count": 2
        },
        {
          "cardId": "seria-goddess",
          "count": 1
        },
        {
          "cardId": "seria-duel-web",
          "count": 2
        },
        {
          "cardId": "seria-mending",
          "count": 2
        },
        {
          "cardId": "seria-unravel",
          "count": 2
        },
        {
          "cardId": "neutral-insight",
          "count": 1
        },
        {
          "cardId": "seria-mother-thread",
          "count": 1
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 2
        },
        {
          "cardId": "neutral-revival",
          "count": 2
        },
        {
          "cardId": "neutral-field-mender",
          "count": 1
        }
      ],
      "deck-association": [
        {
          "cardId": "association-apprentice",
          "count": 2
        },
        {
          "cardId": "association-clerk",
          "count": 2
        },
        {
          "cardId": "association-examiner",
          "count": 2
        },
        {
          "cardId": "association-initiate",
          "count": 2
        },
        {
          "cardId": "association-field-agent",
          "count": 2
        },
        {
          "cardId": "association-specialist",
          "count": 2
        },
        {
          "cardId": "association-veteran",
          "count": 2
        },
        {
          "cardId": "association-sigmund",
          "count": 1
        },
        {
          "cardId": "association-arakin",
          "count": 1
        },
        {
          "cardId": "association-recommendation",
          "count": 2
        },
        {
          "cardId": "association-training",
          "count": 2
        },
        {
          "cardId": "association-field-order",
          "count": 2
        },
        {
          "cardId": "association-report",
          "count": 1
        },
        {
          "cardId": "association-executive-call",
          "count": 1
        },
        {
          "cardId": "association-sanction",
          "count": 2
        },
        {
          "cardId": "association-emergency-call",
          "count": 2
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        }
      ],
      "deck-tower": [
        {
          "cardId": "tower-apprentice",
          "count": 2
        },
        {
          "cardId": "tower-assistant",
          "count": 2
        },
        {
          "cardId": "tower-warder",
          "count": 2
        },
        {
          "cardId": "tower-theorist",
          "count": 2
        },
        {
          "cardId": "tower-safety-officer",
          "count": 2
        },
        {
          "cardId": "tower-virgil",
          "count": 1
        },
        {
          "cardId": "tower-measuring-golem",
          "count": 2
        },
        {
          "cardId": "tower-miriam",
          "count": 1
        },
        {
          "cardId": "tower-archive-golem",
          "count": 2
        },
        {
          "cardId": "tower-moses",
          "count": 1
        },
        {
          "cardId": "tower-spark",
          "count": 2
        },
        {
          "cardId": "tower-ward",
          "count": 2
        },
        {
          "cardId": "tower-analysis",
          "count": 2
        },
        {
          "cardId": "tower-variable-adjustment",
          "count": 2
        },
        {
          "cardId": "tower-formula-review",
          "count": 1
        },
        {
          "cardId": "tower-lead-researcher-call",
          "count": 1
        },
        {
          "cardId": "tower-backflow",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 1
        }
      ],
      "deck-bloodline": [
        {
          "cardId": "bloodline-house-servant",
          "count": 2
        },
        {
          "cardId": "bloodline-invitation",
          "count": 2
        },
        {
          "cardId": "bloodline-blood-oath",
          "count": 1
        },
        {
          "cardId": "bloodline-herald",
          "count": 2
        },
        {
          "cardId": "bloodline-physician",
          "count": 2
        },
        {
          "cardId": "bloodline-night-stalker",
          "count": 2
        },
        {
          "cardId": "bloodline-rose-guard",
          "count": 2
        },
        {
          "cardId": "bloodline-crimson-rite",
          "count": 2
        },
        {
          "cardId": "bloodline-crimson-duelist",
          "count": 2
        },
        {
          "cardId": "bloodline-coffin-keeper",
          "count": 2
        },
        {
          "cardId": "bloodline-rose-thorn",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 2
        },
        {
          "cardId": "bloodline-natalia",
          "count": 1
        },
        {
          "cardId": "bloodline-bloodmoon-executor",
          "count": 1
        },
        {
          "cardId": "bloodline-night-banquet",
          "count": 2
        },
        {
          "cardId": "bloodline-return",
          "count": 2
        },
        {
          "cardId": "bloodline-kastunova-elder",
          "count": 1
        }
      ],
      "deck-empire-arsenal": [
        {
          "cardId": "emp-recruit",
          "count": 2
        },
        {
          "cardId": "emp-guard",
          "count": 2
        },
        {
          "cardId": "emp-smith",
          "count": 2
        },
        {
          "cardId": "emp-rider",
          "count": 2
        },
        {
          "cardId": "emp-supply-quartermaster",
          "count": 2
        },
        {
          "cardId": "emp-standard",
          "count": 2
        },
        {
          "cardId": "emp-armorer",
          "count": 2
        },
        {
          "cardId": "emp-general",
          "count": 2
        },
        {
          "cardId": "emp-pyeonggang",
          "count": 1
        },
        {
          "cardId": "emp-cheonha-general",
          "count": 1
        },
        {
          "cardId": "emp-jiha-general",
          "count": 1
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        },
        {
          "cardId": "emp-blade",
          "count": 2
        },
        {
          "cardId": "neutral-balanced-blade",
          "count": 2
        },
        {
          "cardId": "emp-command",
          "count": 1
        },
        {
          "cardId": "emp-final-march",
          "count": 1
        },
        {
          "cardId": "emp-royal-summons",
          "count": 1
        },
        {
          "cardId": "neutral-rift",
          "count": 2
        }
      ],
      "deck-suwume-burst": [
        {
          "cardId": "suwume-larva",
          "count": 2
        },
        {
          "cardId": "suwume-cultist",
          "count": 2
        },
        {
          "cardId": "suwume-viper",
          "count": 2
        },
        {
          "cardId": "suwume-inoculator",
          "count": 2
        },
        {
          "cardId": "suwume-alchemist",
          "count": 2
        },
        {
          "cardId": "suwume-venom-bramble",
          "count": 2
        },
        {
          "cardId": "suwume-plaguecaller",
          "count": 2
        },
        {
          "cardId": "suwume-serpentia",
          "count": 1
        },
        {
          "cardId": "suwume-god",
          "count": 1
        },
        {
          "cardId": "suwume-poison-vessel",
          "count": 1
        },
        {
          "cardId": "suwume-explosive-hunter",
          "count": 2
        },
        {
          "cardId": "suwume-drop",
          "count": 2
        },
        {
          "cardId": "suwume-spread",
          "count": 2
        },
        {
          "cardId": "suwume-burst",
          "count": 2
        },
        {
          "cardId": "suwume-divine-revelation",
          "count": 1
        },
        {
          "cardId": "neutral-insight",
          "count": 1
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 1
        }
      ],
      "deck-seria-duel": [
        {
          "cardId": "seria-threadling",
          "count": 2
        },
        {
          "cardId": "seria-stitcher",
          "count": 1
        },
        {
          "cardId": "seria-cross-stitcher",
          "count": 1
        },
        {
          "cardId": "seria-knot-hunter",
          "count": 2
        },
        {
          "cardId": "seria-duelist",
          "count": 2
        },
        {
          "cardId": "seria-silk-bastion",
          "count": 2
        },
        {
          "cardId": "seria-matron",
          "count": 2
        },
        {
          "cardId": "seria-cocoon-sentinel",
          "count": 1
        },
        {
          "cardId": "seria-funeral-cocoon",
          "count": 1
        },
        {
          "cardId": "seria-goddess",
          "count": 1
        },
        {
          "cardId": "seria-broodkeeper",
          "count": 2
        },
        {
          "cardId": "seria-duel-web",
          "count": 2
        },
        {
          "cardId": "seria-hunting-thread",
          "count": 2
        },
        {
          "cardId": "seria-mending",
          "count": 2
        },
        {
          "cardId": "seria-mother-thread",
          "count": 1
        },
        {
          "cardId": "seria-mother-hatching",
          "count": 1
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 1
        },
        {
          "cardId": "neutral-revival",
          "count": 2
        }
      ],
      "deck-association-audit": [
        {
          "cardId": "association-apprentice",
          "count": 2
        },
        {
          "cardId": "association-clerk",
          "count": 2
        },
        {
          "cardId": "association-field-agent",
          "count": 2
        },
        {
          "cardId": "association-specialist",
          "count": 2
        },
        {
          "cardId": "association-veteran",
          "count": 2
        },
        {
          "cardId": "association-sigmund",
          "count": 1
        },
        {
          "cardId": "association-arakin",
          "count": 1
        },
        {
          "cardId": "association-task-supervisor",
          "count": 2
        },
        {
          "cardId": "neutral-warden",
          "count": 2
        },
        {
          "cardId": "association-rapid-dispatch",
          "count": 2
        },
        {
          "cardId": "association-recommendation",
          "count": 2
        },
        {
          "cardId": "association-field-order",
          "count": 2
        },
        {
          "cardId": "association-report",
          "count": 2
        },
        {
          "cardId": "association-sanction",
          "count": 2
        },
        {
          "cardId": "association-executive-call",
          "count": 1
        },
        {
          "cardId": "association-audit-notice",
          "count": 1
        },
        {
          "cardId": "neutral-rift",
          "count": 1
        },
        {
          "cardId": "neutral-first-aid",
          "count": 1
        }
      ],
      "deck-tower-ward": [
        {
          "cardId": "tower-apprentice",
          "count": 2
        },
        {
          "cardId": "tower-assistant",
          "count": 2
        },
        {
          "cardId": "tower-warder",
          "count": 2
        },
        {
          "cardId": "tower-theorist",
          "count": 2
        },
        {
          "cardId": "tower-safety-officer",
          "count": 2
        },
        {
          "cardId": "tower-resonance-researcher",
          "count": 1
        },
        {
          "cardId": "tower-bloom-observer",
          "count": 1
        },
        {
          "cardId": "tower-layered-barrier-golem",
          "count": 2
        },
        {
          "cardId": "tower-virgil",
          "count": 1
        },
        {
          "cardId": "tower-miriam",
          "count": 1
        },
        {
          "cardId": "tower-archive-golem",
          "count": 2
        },
        {
          "cardId": "tower-moses",
          "count": 1
        },
        {
          "cardId": "tower-lead-researcher-call",
          "count": 1
        },
        {
          "cardId": "tower-spark",
          "count": 2
        },
        {
          "cardId": "tower-ward",
          "count": 2
        },
        {
          "cardId": "tower-overload-release",
          "count": 1
        },
        {
          "cardId": "tower-formula-review",
          "count": 1
        },
        {
          "cardId": "tower-catalyst-stone",
          "count": 1
        },
        {
          "cardId": "neutral-iron-talisman",
          "count": 2
        },
        {
          "cardId": "neutral-rift",
          "count": 1
        }
      ],
      "deck-bloodline-hunt": [
        {
          "cardId": "bloodline-house-servant",
          "count": 2
        },
        {
          "cardId": "bloodline-herald",
          "count": 1
        },
        {
          "cardId": "bloodline-physician",
          "count": 2
        },
        {
          "cardId": "bloodline-night-stalker",
          "count": 2
        },
        {
          "cardId": "bloodline-rose-guard",
          "count": 2
        },
        {
          "cardId": "bloodline-tax-collector",
          "count": 2
        },
        {
          "cardId": "bloodline-crimson-duelist",
          "count": 2
        },
        {
          "cardId": "bloodline-natalia",
          "count": 1
        },
        {
          "cardId": "bloodline-bloodmoon-executor",
          "count": 2
        },
        {
          "cardId": "bloodline-night-heir",
          "count": 2
        },
        {
          "cardId": "bloodline-coffin-executor",
          "count": 1
        },
        {
          "cardId": "bloodline-invitation",
          "count": 1
        },
        {
          "cardId": "bloodline-blood-levy",
          "count": 2
        },
        {
          "cardId": "bloodline-crimson-rite",
          "count": 2
        },
        {
          "cardId": "bloodline-rose-thorn",
          "count": 2
        },
        {
          "cardId": "bloodline-night-banquet",
          "count": 2
        },
        {
          "cardId": "bloodline-red-procession",
          "count": 1
        },
        {
          "cardId": "bloodline-return",
          "count": 1
        }
      ]
    };
    for (const [deckId, oldCards] of Object.entries(oldOfficialDeckCards)) {
      const current = (migrated.decks || []).find(deck => deck.id === deckId);
      const template = DEFAULT_DATA.decks.find(deck => deck.id === deckId);
      if (current && template && JSON.stringify(current.cards || []) === JSON.stringify(oldCards)) {
        current.cards = deepClone(template.cards);
      }
    }
  }


  if (version < 30) {
    // v30: 세력별 후반 선택지를 위한 고밸류 카드 2장씩을 추가한다.
    // 누락된 공식 카드만 보충하며 기존 공식 덱과 사용자 덱 구성은 모두 보존한다.
    const highValueCardIds = [
      'emp-emperor-incarnate',
      'emp-emperor-martial',
      'emp-emperor-arcane',
      'emp-imperial-campaign',
      'suwume-plague-matriarch',
      'suwume-great-cycle',
      'seria-ancient-cocoon',
      'seria-grand-weaving',
      'association-lifetime-member',
      'association-general-assembly',
      'tower-perpetual-engine',
      'tower-grand-calculation',
      'bloodline-grand-duke',
      'bloodline-blood-eclipse'
    ];
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingCardIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const cardId of highValueCardIds) {
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (template && !existingCardIds.has(cardId)) {
        migrated.cards.push(deepClone(template));
        existingCardIds.add(cardId);
      }
    }


  }


  if (version < 31) {
    // v31: 신규 고밸류 카드와 확장 카드 풀을 반영해 공식 기본 덱 12종을 최적화한다.
    // 사용자가 수정하지 않은 기존 공식 덱만 새 목록으로 교체하고, 사용자 덱과 수정된 공식 덱은 보존한다.
    const oldOfficialDeckCardsV30 = {
    "deck-empire": [
        {
            "cardId": "emp-recruit",
            "count": 2
        },
        {
            "cardId": "emp-guard",
            "count": 2
        },
        {
            "cardId": "emp-smith",
            "count": 2
        },
        {
            "cardId": "emp-rider",
            "count": 2
        },
        {
            "cardId": "emp-standard",
            "count": 2
        },
        {
            "cardId": "emp-general",
            "count": 2
        },
        {
            "cardId": "emp-pyeonggang",
            "count": 1
        },
        {
            "cardId": "emp-blade",
            "count": 2
        },
        {
            "cardId": "emp-command",
            "count": 2
        },
        {
            "cardId": "emp-volley",
            "count": 2
        },
        {
            "cardId": "emp-royal-summons",
            "count": 1
        },
        {
            "cardId": "emp-princess-escort",
            "count": 2
        },
        {
            "cardId": "emp-guard-rotation",
            "count": 2
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 1
        },
        {
            "cardId": "emp-armorer",
            "count": 1
        },
        {
            "cardId": "emp-medic",
            "count": 1
        },
        {
            "cardId": "emp-jiha-general",
            "count": 1
        }
    ],
    "deck-suwume": [
        {
            "cardId": "suwume-larva",
            "count": 2
        },
        {
            "cardId": "suwume-cultist",
            "count": 1
        },
        {
            "cardId": "suwume-viper",
            "count": 2
        },
        {
            "cardId": "suwume-inoculator",
            "count": 2
        },
        {
            "cardId": "suwume-alchemist",
            "count": 2
        },
        {
            "cardId": "suwume-explosive-hunter",
            "count": 1
        },
        {
            "cardId": "suwume-blightguard",
            "count": 2
        },
        {
            "cardId": "suwume-plaguecaller",
            "count": 2
        },
        {
            "cardId": "suwume-serpentia",
            "count": 1
        },
        {
            "cardId": "suwume-god",
            "count": 1
        },
        {
            "cardId": "suwume-drop",
            "count": 2
        },
        {
            "cardId": "suwume-spread",
            "count": 2
        },
        {
            "cardId": "suwume-burst",
            "count": 2
        },
        {
            "cardId": "suwume-prolong",
            "count": 1
        },
        {
            "cardId": "suwume-venom-reflux",
            "count": 1
        },
        {
            "cardId": "suwume-apostle-omen",
            "count": 1
        },
        {
            "cardId": "suwume-divine-revelation",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 2
        }
    ],
    "deck-seria": [
        {
            "cardId": "seria-threadling",
            "count": 2
        },
        {
            "cardId": "seria-stitcher",
            "count": 2
        },
        {
            "cardId": "seria-broodkeeper",
            "count": 2
        },
        {
            "cardId": "seria-duelist",
            "count": 2
        },
        {
            "cardId": "seria-silk-bastion",
            "count": 2
        },
        {
            "cardId": "seria-matron",
            "count": 2
        },
        {
            "cardId": "seria-cocoon-sentinel",
            "count": 2
        },
        {
            "cardId": "seria-goddess",
            "count": 1
        },
        {
            "cardId": "seria-duel-web",
            "count": 2
        },
        {
            "cardId": "seria-mending",
            "count": 2
        },
        {
            "cardId": "seria-unravel",
            "count": 2
        },
        {
            "cardId": "seria-mother-thread",
            "count": 2
        },
        {
            "cardId": "seria-mother-hatching",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 2
        },
        {
            "cardId": "neutral-revival",
            "count": 2
        }
    ],
    "deck-association": [
        {
            "cardId": "association-apprentice",
            "count": 2
        },
        {
            "cardId": "association-clerk",
            "count": 2
        },
        {
            "cardId": "association-examiner",
            "count": 2
        },
        {
            "cardId": "association-initiate",
            "count": 2
        },
        {
            "cardId": "association-field-agent",
            "count": 2
        },
        {
            "cardId": "association-specialist",
            "count": 2
        },
        {
            "cardId": "association-veteran",
            "count": 2
        },
        {
            "cardId": "association-sigmund",
            "count": 1
        },
        {
            "cardId": "association-arakin",
            "count": 1
        },
        {
            "cardId": "association-recommendation",
            "count": 1
        },
        {
            "cardId": "association-rapid-dispatch",
            "count": 1
        },
        {
            "cardId": "association-training",
            "count": 2
        },
        {
            "cardId": "association-field-order",
            "count": 2
        },
        {
            "cardId": "association-report",
            "count": 1
        },
        {
            "cardId": "association-executive-call",
            "count": 1
        },
        {
            "cardId": "association-chairman-call",
            "count": 1
        },
        {
            "cardId": "association-sanction",
            "count": 1
        },
        {
            "cardId": "association-review-chief",
            "count": 1
        },
        {
            "cardId": "association-emergency-call",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        }
    ],
    "deck-tower": [
        {
            "cardId": "tower-apprentice",
            "count": 2
        },
        {
            "cardId": "tower-assistant",
            "count": 2
        },
        {
            "cardId": "tower-warder",
            "count": 2
        },
        {
            "cardId": "tower-theorist",
            "count": 2
        },
        {
            "cardId": "tower-safety-officer",
            "count": 2
        },
        {
            "cardId": "tower-virgil",
            "count": 1
        },
        {
            "cardId": "tower-measuring-golem",
            "count": 2
        },
        {
            "cardId": "tower-miriam",
            "count": 1
        },
        {
            "cardId": "tower-archive-golem",
            "count": 2
        },
        {
            "cardId": "tower-moses",
            "count": 1
        },
        {
            "cardId": "tower-spark",
            "count": 2
        },
        {
            "cardId": "tower-ward",
            "count": 2
        },
        {
            "cardId": "tower-analysis",
            "count": 2
        },
        {
            "cardId": "tower-variable-adjustment",
            "count": 1
        },
        {
            "cardId": "tower-moses-call",
            "count": 1
        },
        {
            "cardId": "tower-lead-researcher-call",
            "count": 1
        },
        {
            "cardId": "tower-virgil-call",
            "count": 1
        },
        {
            "cardId": "tower-backflow",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 1
        }
    ],
    "deck-bloodline": [
        {
            "cardId": "bloodline-house-servant",
            "count": 2
        },
        {
            "cardId": "bloodline-invitation",
            "count": 2
        },
        {
            "cardId": "bloodline-blood-oath",
            "count": 1
        },
        {
            "cardId": "bloodline-herald",
            "count": 2
        },
        {
            "cardId": "bloodline-physician",
            "count": 2
        },
        {
            "cardId": "bloodline-night-stalker",
            "count": 2
        },
        {
            "cardId": "bloodline-rose-guard",
            "count": 2
        },
        {
            "cardId": "bloodline-crimson-rite",
            "count": 2
        },
        {
            "cardId": "bloodline-crimson-duelist",
            "count": 2
        },
        {
            "cardId": "bloodline-coffin-keeper",
            "count": 2
        },
        {
            "cardId": "bloodline-rose-thorn",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 2
        },
        {
            "cardId": "bloodline-natalia",
            "count": 1
        },
        {
            "cardId": "bloodline-bloodmoon-executor",
            "count": 1
        },
        {
            "cardId": "bloodline-night-banquet",
            "count": 2
        },
        {
            "cardId": "bloodline-return",
            "count": 2
        },
        {
            "cardId": "bloodline-kastunova-elder",
            "count": 1
        }
    ],
    "deck-empire-arsenal": [
        {
            "cardId": "emp-recruit",
            "count": 1
        },
        {
            "cardId": "emp-guard",
            "count": 2
        },
        {
            "cardId": "emp-smith",
            "count": 2
        },
        {
            "cardId": "emp-rider",
            "count": 2
        },
        {
            "cardId": "emp-supply-quartermaster",
            "count": 2
        },
        {
            "cardId": "emp-standard",
            "count": 2
        },
        {
            "cardId": "emp-armorer",
            "count": 2
        },
        {
            "cardId": "emp-general",
            "count": 2
        },
        {
            "cardId": "emp-pyeonggang",
            "count": 1
        },
        {
            "cardId": "emp-cheonha-general",
            "count": 1
        },
        {
            "cardId": "emp-jiha-general",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "emp-blade",
            "count": 2
        },
        {
            "cardId": "neutral-balanced-blade",
            "count": 2
        },
        {
            "cardId": "emp-arsenal-ledger",
            "count": 1
        },
        {
            "cardId": "emp-command",
            "count": 1
        },
        {
            "cardId": "emp-final-march",
            "count": 1
        },
        {
            "cardId": "emp-royal-summons",
            "count": 1
        },
        {
            "cardId": "neutral-rift",
            "count": 2
        }
    ],
    "deck-suwume-burst": [
        {
            "cardId": "suwume-larva",
            "count": 2
        },
        {
            "cardId": "suwume-cultist",
            "count": 2
        },
        {
            "cardId": "suwume-viper",
            "count": 2
        },
        {
            "cardId": "suwume-inoculator",
            "count": 2
        },
        {
            "cardId": "suwume-alchemist",
            "count": 2
        },
        {
            "cardId": "suwume-venom-bramble",
            "count": 2
        },
        {
            "cardId": "suwume-plaguecaller",
            "count": 2
        },
        {
            "cardId": "suwume-serpentia",
            "count": 1
        },
        {
            "cardId": "suwume-god",
            "count": 1
        },
        {
            "cardId": "suwume-poison-vessel",
            "count": 1
        },
        {
            "cardId": "suwume-explosive-hunter",
            "count": 2
        },
        {
            "cardId": "suwume-drop",
            "count": 2
        },
        {
            "cardId": "suwume-spread",
            "count": 2
        },
        {
            "cardId": "suwume-burst",
            "count": 2
        },
        {
            "cardId": "suwume-divine-revelation",
            "count": 1
        },
        {
            "cardId": "suwume-apostle-omen",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 1
        }
    ],
    "deck-seria-duel": [
        {
            "cardId": "seria-threadling",
            "count": 2
        },
        {
            "cardId": "seria-stitcher",
            "count": 1
        },
        {
            "cardId": "seria-cross-stitcher",
            "count": 1
        },
        {
            "cardId": "seria-knot-hunter",
            "count": 2
        },
        {
            "cardId": "seria-duelist",
            "count": 2
        },
        {
            "cardId": "seria-silk-bastion",
            "count": 2
        },
        {
            "cardId": "seria-matron",
            "count": 2
        },
        {
            "cardId": "seria-cocoon-sentinel",
            "count": 1
        },
        {
            "cardId": "seria-funeral-cocoon",
            "count": 1
        },
        {
            "cardId": "seria-goddess",
            "count": 1
        },
        {
            "cardId": "seria-broodkeeper",
            "count": 2
        },
        {
            "cardId": "seria-duel-web",
            "count": 2
        },
        {
            "cardId": "seria-hunting-thread",
            "count": 2
        },
        {
            "cardId": "seria-mending",
            "count": 2
        },
        {
            "cardId": "seria-mother-thread",
            "count": 2
        },
        {
            "cardId": "seria-mother-hatching",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "neutral-revival",
            "count": 2
        }
    ],
    "deck-association-audit": [
        {
            "cardId": "association-apprentice",
            "count": 2
        },
        {
            "cardId": "association-clerk",
            "count": 2
        },
        {
            "cardId": "association-field-agent",
            "count": 2
        },
        {
            "cardId": "association-specialist",
            "count": 2
        },
        {
            "cardId": "association-veteran",
            "count": 2
        },
        {
            "cardId": "association-sigmund",
            "count": 1
        },
        {
            "cardId": "association-arakin",
            "count": 1
        },
        {
            "cardId": "association-task-supervisor",
            "count": 2
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "association-enforcement-officer",
            "count": 2
        },
        {
            "cardId": "association-examiner",
            "count": 2
        },
        {
            "cardId": "association-field-order",
            "count": 2
        },
        {
            "cardId": "association-report",
            "count": 1
        },
        {
            "cardId": "association-sanction",
            "count": 2
        },
        {
            "cardId": "association-executive-call",
            "count": 1
        },
        {
            "cardId": "association-arakin-call",
            "count": 1
        },
        {
            "cardId": "association-audit-notice",
            "count": 1
        },
        {
            "cardId": "neutral-rift",
            "count": 1
        },
        {
            "cardId": "neutral-first-aid",
            "count": 1
        }
    ],
    "deck-tower-ward": [
        {
            "cardId": "tower-apprentice",
            "count": 2
        },
        {
            "cardId": "tower-assistant",
            "count": 2
        },
        {
            "cardId": "tower-warder",
            "count": 2
        },
        {
            "cardId": "tower-theorist",
            "count": 2
        },
        {
            "cardId": "tower-safety-officer",
            "count": 2
        },
        {
            "cardId": "tower-resonance-researcher",
            "count": 1
        },
        {
            "cardId": "tower-bloom-observer",
            "count": 1
        },
        {
            "cardId": "tower-layered-barrier-golem",
            "count": 2
        },
        {
            "cardId": "tower-virgil",
            "count": 1
        },
        {
            "cardId": "tower-miriam",
            "count": 1
        },
        {
            "cardId": "tower-archive-golem",
            "count": 2
        },
        {
            "cardId": "tower-moses",
            "count": 1
        },
        {
            "cardId": "tower-lead-researcher-call",
            "count": 1
        },
        {
            "cardId": "tower-miriam-call",
            "count": 1
        },
        {
            "cardId": "tower-spark",
            "count": 2
        },
        {
            "cardId": "tower-ward",
            "count": 2
        },
        {
            "cardId": "tower-overload-release",
            "count": 1
        },
        {
            "cardId": "tower-catalyst-stone",
            "count": 1
        },
        {
            "cardId": "neutral-iron-talisman",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 1
        }
    ],
    "deck-bloodline-hunt": [
        {
            "cardId": "bloodline-house-servant",
            "count": 2
        },
        {
            "cardId": "bloodline-herald",
            "count": 1
        },
        {
            "cardId": "bloodline-physician",
            "count": 2
        },
        {
            "cardId": "bloodline-night-stalker",
            "count": 2
        },
        {
            "cardId": "bloodline-rose-guard",
            "count": 2
        },
        {
            "cardId": "bloodline-tax-collector",
            "count": 2
        },
        {
            "cardId": "bloodline-crimson-duelist",
            "count": 2
        },
        {
            "cardId": "bloodline-natalia",
            "count": 1
        },
        {
            "cardId": "bloodline-bloodmoon-executor",
            "count": 2
        },
        {
            "cardId": "bloodline-night-heir",
            "count": 2
        },
        {
            "cardId": "bloodline-coffin-executor",
            "count": 2
        },
        {
            "cardId": "bloodline-invitation",
            "count": 1
        },
        {
            "cardId": "bloodline-blood-levy",
            "count": 1
        },
        {
            "cardId": "bloodline-hunt-muster",
            "count": 2
        },
        {
            "cardId": "bloodline-crimson-rite",
            "count": 2
        },
        {
            "cardId": "bloodline-night-banquet",
            "count": 2
        },
        {
            "cardId": "bloodline-red-procession",
            "count": 1
        },
        {
            "cardId": "bloodline-return",
            "count": 1
        }
    ]
};
    const sameDeckCardCounts = (left, right) => {
      const normalize = rows => [...(rows || [])]
        .map(row => [row.cardId, row.count])
        .sort(([a], [b]) => a.localeCompare(b));
      return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
    };
    for (const [deckId, oldCards] of Object.entries(oldOfficialDeckCardsV30)) {
      const current = (migrated.decks || []).find(deck => deck.id === deckId);
      const template = DEFAULT_DATA.decks.find(deck => deck.id === deckId);
      if (current && template && sameDeckCardCounts(current.cards, oldCards)) {
        current.cards = deepClone(template.cards);
      }
    }
  }


  if (version < 32) {
    // v32: 상위 3개 공식 덱의 과도한 효율을 낮추고 하위 3개 덱의 핵심 전개를 보강한다.
    // 구형 공식 카드 정의와 공식 덱 목록이 정확히 일치하는 경우에만 갱신하여 사용자 수정은 보존한다.
    const sameRecordV32 = (left, right) => {
      if (!left || !right) return false;
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) return false;
      return leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
    };
    const oldOfficialCardsV31 = {
    "association-training": {
        "id": "association-training",
        "name": "회원 합동 훈련",
        "faction": "association",
        "type": "spell",
        "cost": 2,
        "text": "선택한 아군 하수인에게 +1/+2. 이번 게임에서 영웅 능력을 사용했다면 추가로 공격력 +1.",
        "effects": [
            {
                "trigger": "onPlay",
                "type": "buff",
                "target": "chosenFriendlyUnit",
                "targetKey": "trainee",
                "attack": 1,
                "health": 2
            },
            {
                "trigger": "onPlay",
                "type": "buff",
                "target": "chosenFriendlyUnit",
                "targetKey": "trainee",
                "attack": 1,
                "health": 0,
                "conditions": [
                    {
                        "type": "gameStat",
                        "side": "friendly",
                        "stat": "heroPowerUses",
                        "min": 1
                    }
                ]
            }
        ],
        "tags": [
            "association",
            "buff"
        ]
    },
    "association-rapid-dispatch": {
        "id": "association-rapid-dispatch",
        "name": "긴급 파견",
        "faction": "association",
        "type": "spell",
        "cost": 3,
        "text": "협회 수습 회원 하나와 현장 파견 인원 하나를 소환한다.",
        "effects": [
            {
                "trigger": "onPlay",
                "type": "summon",
                "cardId": "association-apprentice",
                "amount": 1
            },
            {
                "trigger": "onPlay",
                "type": "summon",
                "cardId": "association-field-staff-token",
                "amount": 1
            }
        ],
        "tags": [
            "association",
            "summon",
            "token",
            "branch-token"
        ]
    },
    "association-emergency-call": {
        "id": "association-emergency-call",
        "name": "협회 긴급 소집",
        "faction": "association",
        "type": "spell",
        "cost": 3,
        "text": "협회 입회자 하나를 입회 조건을 무시하고 소환한다.",
        "effects": [
            {
                "trigger": "onPlay",
                "type": "summon",
                "cardId": "association-initiate",
                "amount": 1,
                "bypassAdmission": true
            }
        ],
        "tags": [
            "association",
            "summon"
        ]
    },
    "association-audit-notice": {
        "id": "association-audit-notice",
        "name": "감사 결과 통보",
        "faction": "association",
        "type": "spell",
        "cost": 3,
        "text": "선택한 적 하수인에게 4 피해. 이번 게임에서 적 하수인을 2체 이상 파괴했다면 카드 1장을 뽑는다.",
        "effects": [
            {
                "trigger": "onPlay",
                "type": "damage",
                "target": "chosenEnemyUnit",
                "amount": 4
            },
            {
                "trigger": "onPlay",
                "type": "draw",
                "amount": 1,
                "conditions": [
                    {
                        "type": "gameStat",
                        "side": "friendly",
                        "stat": "unitsDestroyed",
                        "min": 2
                    }
                ]
            }
        ],
        "tags": [
            "association",
            "removal",
            "draw",
            "branch-removal"
        ]
    },
    "seria-hunting-thread": {
        "id": "seria-hunting-thread",
        "name": "사냥의 포획실",
        "faction": "seria",
        "type": "spell",
        "cost": 3,
        "text": "선택한 아군 하수인에게 +1/+2를 부여하고 선택한 적 하수인과 연결한다.",
        "effects": [
            {
                "trigger": "onPlay",
                "type": "buff",
                "target": "chosenFriendlyUnit",
                "targetKey": "hunter",
                "attack": 1,
                "health": 2
            },
            {
                "trigger": "onPlay",
                "type": "connect",
                "target": "chosenFriendlyUnit",
                "targetKey": "hunter",
                "secondaryTarget": "chosenEnemyUnit",
                "secondaryTargetKey": "prey"
            }
        ],
        "tags": [
            "seria",
            "connect",
            "buff",
            "branch-link-tempo"
        ]
    },
    "tower-backflow": {
        "id": "tower-backflow",
        "name": "마력 역류",
        "faction": "tower",
        "type": "spell",
        "cost": 5,
        "text": "모든 적 하수인에게 2 피해.",
        "effects": [
            {
                "trigger": "onPlay",
                "type": "damage",
                "target": "allEnemyUnits",
                "amount": 2
            }
        ],
        "tags": [
            "tower",
            "area-removal"
        ]
    },
    "tower-perpetual-engine": {
        "id": "tower-perpetual-engine",
        "name": "마탑의 유능한 일꾼",
        "faction": "tower",
        "type": "unit",
        "cost": 8,
        "attack": 5,
        "health": 8,
        "text": "도발. 보호막. 소환 시 카드 1장을 뽑고 연구 메모 1장을 생성한다. 이번 게임에서 주문을 5회 이상 사용했다면 연구 메모 1장을 추가로 생성한다.",
        "tags": [
            "taunt",
            "shield",
            "tower",
            "high-value",
            "value"
        ],
        "effects": [
            {
                "trigger": "onPlay",
                "type": "draw",
                "amount": 1
            },
            {
                "trigger": "onPlay",
                "type": "createCard",
                "cardId": "tower-research-note",
                "zone": "hand",
                "side": "friendly",
                "amount": 1
            },
            {
                "trigger": "onPlay",
                "type": "createCard",
                "cardId": "tower-research-note",
                "zone": "hand",
                "side": "friendly",
                "amount": 1,
                "conditions": [
                    {
                        "type": "gameStat",
                        "side": "friendly",
                        "stat": "spellsPlayed",
                        "min": 5
                    }
                ]
            }
        ]
    }
};
    if (Array.isArray(migrated.cards)) {
      for (const [cardId, oldCard] of Object.entries(oldOfficialCardsV31)) {
        const current = migrated.cards.find(card => card.id === cardId);
        const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
        if (current && template && sameRecordV32(current, oldCard)) {
          Object.assign(current, deepClone(template));
        }
      }
    }

    const oldOfficialDeckCardsV31 = {
    "deck-seria": [
        {
            "cardId": "seria-threadling",
            "count": 2
        },
        {
            "cardId": "seria-stitcher",
            "count": 2
        },
        {
            "cardId": "seria-broodkeeper",
            "count": 2
        },
        {
            "cardId": "seria-duelist",
            "count": 2
        },
        {
            "cardId": "seria-silk-bastion",
            "count": 2
        },
        {
            "cardId": "seria-matron",
            "count": 2
        },
        {
            "cardId": "seria-cocoon-sentinel",
            "count": 2
        },
        {
            "cardId": "seria-goddess",
            "count": 1
        },
        {
            "cardId": "seria-duel-web",
            "count": 2
        },
        {
            "cardId": "seria-mending",
            "count": 2
        },
        {
            "cardId": "seria-unravel",
            "count": 1
        },
        {
            "cardId": "seria-mother-thread",
            "count": 2
        },
        {
            "cardId": "seria-mother-hatching",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "neutral-rift",
            "count": 1
        },
        {
            "cardId": "neutral-revival",
            "count": 2
        },
        {
            "cardId": "seria-grand-weaving",
            "count": 1
        },
        {
            "cardId": "seria-ancient-cocoon",
            "count": 1
        }
    ],
    "deck-empire-arsenal": [
        {
            "cardId": "emp-guard",
            "count": 2
        },
        {
            "cardId": "emp-smith",
            "count": 2
        },
        {
            "cardId": "emp-rider",
            "count": 2
        },
        {
            "cardId": "emp-supply-quartermaster",
            "count": 2
        },
        {
            "cardId": "emp-standard",
            "count": 2
        },
        {
            "cardId": "emp-armorer",
            "count": 2
        },
        {
            "cardId": "emp-general",
            "count": 2
        },
        {
            "cardId": "emp-pyeonggang",
            "count": 1
        },
        {
            "cardId": "emp-cheonha-general",
            "count": 1
        },
        {
            "cardId": "emp-jiha-general",
            "count": 1
        },
        {
            "cardId": "neutral-warden",
            "count": 2
        },
        {
            "cardId": "emp-blade",
            "count": 2
        },
        {
            "cardId": "neutral-balanced-blade",
            "count": 2
        },
        {
            "cardId": "emp-arsenal-ledger",
            "count": 1
        },
        {
            "cardId": "emp-command",
            "count": 1
        },
        {
            "cardId": "emp-final-march",
            "count": 1
        },
        {
            "cardId": "emp-royal-summons",
            "count": 1
        },
        {
            "cardId": "neutral-rift",
            "count": 2
        },
        {
            "cardId": "emp-emperor-incarnate",
            "count": 1
        }
    ]
};
    const sameDeckCardCountsV32 = (left, right) => {
      const normalize = rows => [...(rows || [])]
        .map(row => [row.cardId, row.count])
        .sort(([a], [b]) => a.localeCompare(b));
      return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
    };
    for (const [deckId, oldCards] of Object.entries(oldOfficialDeckCardsV31)) {
      const current = (migrated.decks || []).find(deck => deck.id === deckId);
      const template = DEFAULT_DATA.decks.find(deck => deck.id === deckId);
      if (current && template && sameDeckCardCountsV32(current.cards, oldCards)) {
        current.cards = deepClone(template.cards);
      }
    }
  }


  if (version < 33) {
    // v33: 프린키피아 독립 세력, 기술 단계(최대 3), 공식 기술자 덱을 추가한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingCardIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const template of DEFAULT_DATA.cards.filter(card => card.faction === 'principia')) {
      if (!existingCardIds.has(template.id)) migrated.cards.push(deepClone(template));
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
    const template = DEFAULT_DATA.decks.find(deck => deck.id === 'deck-principia-engineers');
    if (template && !migrated.decks.some(deck => deck?.id === template.id)) migrated.decks.push(deepClone(template));
  }

  if (version < 34) {
    // v34: 모든 세력에서 사용할 수 있는 중립 고가치 카드 8종을 추가한다.
    // 공식 덱과 사용자가 편집한 덱 목록은 건드리지 않고 누락된 카드 정의만 보충한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingCardIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const template of DEFAULT_DATA.cards.filter(card => card.faction === 'neutral' && card.tags?.includes('keystone'))) {
      if (!existingCardIds.has(template.id)) migrated.cards.push(deepClone(template));
    }
  }


  if (version < 35) {
    // v35: 역할이 맞는 공식 덱 5종에 중립 고가치 카드 한 장씩을 시범 편성한다.
    // v34 기본 목록과 정확히 같은 덱만 갱신하고, 사용자가 한 장이라도 수정한 덱은 보존한다.
    const oldOfficialDeckCardsV34 = {
  "deck-empire": [
    {
      "cardId": "emp-recruit",
      "count": 2
    },
    {
      "cardId": "emp-guard",
      "count": 2
    },
    {
      "cardId": "emp-smith",
      "count": 2
    },
    {
      "cardId": "emp-rider",
      "count": 2
    },
    {
      "cardId": "emp-standard",
      "count": 2
    },
    {
      "cardId": "emp-general",
      "count": 2
    },
    {
      "cardId": "emp-pyeonggang",
      "count": 1
    },
    {
      "cardId": "emp-blade",
      "count": 2
    },
    {
      "cardId": "emp-command",
      "count": 2
    },
    {
      "cardId": "emp-volley",
      "count": 2
    },
    {
      "cardId": "emp-royal-summons",
      "count": 1
    },
    {
      "cardId": "emp-princess-escort",
      "count": 2
    },
    {
      "cardId": "emp-guard-rotation",
      "count": 2
    },
    {
      "cardId": "neutral-warden",
      "count": 2
    },
    {
      "cardId": "neutral-rift",
      "count": 1
    },
    {
      "cardId": "emp-armorer",
      "count": 1
    },
    {
      "cardId": "emp-jiha-general",
      "count": 1
    },
    {
      "cardId": "emp-imperial-campaign",
      "count": 1
    }
  ],
  "deck-empire-arsenal": [
    {
      "cardId": "emp-guard",
      "count": 2
    },
    {
      "cardId": "emp-smith",
      "count": 2
    },
    {
      "cardId": "emp-rider",
      "count": 2
    },
    {
      "cardId": "emp-supply-quartermaster",
      "count": 2
    },
    {
      "cardId": "emp-standard",
      "count": 2
    },
    {
      "cardId": "emp-armorer",
      "count": 2
    },
    {
      "cardId": "emp-general",
      "count": 2
    },
    {
      "cardId": "emp-pyeonggang",
      "count": 1
    },
    {
      "cardId": "emp-cheonha-general",
      "count": 1
    },
    {
      "cardId": "emp-jiha-general",
      "count": 1
    },
    {
      "cardId": "neutral-warden",
      "count": 2
    },
    {
      "cardId": "emp-blade",
      "count": 2
    },
    {
      "cardId": "neutral-balanced-blade",
      "count": 2
    },
    {
      "cardId": "emp-arsenal-ledger",
      "count": 1
    },
    {
      "cardId": "emp-command",
      "count": 1
    },
    {
      "cardId": "emp-final-march",
      "count": 1
    },
    {
      "cardId": "emp-royal-summons",
      "count": 1
    },
    {
      "cardId": "neutral-rift",
      "count": 1
    },
    {
      "cardId": "emp-guard-rotation",
      "count": 1
    },
    {
      "cardId": "emp-emperor-incarnate",
      "count": 1
    }
  ],
  "deck-tower": [
    {
      "cardId": "tower-apprentice",
      "count": 2
    },
    {
      "cardId": "tower-assistant",
      "count": 2
    },
    {
      "cardId": "tower-warder",
      "count": 2
    },
    {
      "cardId": "tower-theorist",
      "count": 2
    },
    {
      "cardId": "tower-safety-officer",
      "count": 2
    },
    {
      "cardId": "tower-virgil",
      "count": 1
    },
    {
      "cardId": "tower-measuring-golem",
      "count": 2
    },
    {
      "cardId": "tower-miriam",
      "count": 1
    },
    {
      "cardId": "tower-archive-golem",
      "count": 1
    },
    {
      "cardId": "tower-moses",
      "count": 1
    },
    {
      "cardId": "tower-spark",
      "count": 2
    },
    {
      "cardId": "tower-analysis",
      "count": 2
    },
    {
      "cardId": "tower-variable-adjustment",
      "count": 1
    },
    {
      "cardId": "tower-moses-call",
      "count": 1
    },
    {
      "cardId": "tower-lead-researcher-call",
      "count": 1
    },
    {
      "cardId": "tower-virgil-call",
      "count": 1
    },
    {
      "cardId": "tower-backflow",
      "count": 2
    },
    {
      "cardId": "neutral-rift",
      "count": 1
    },
    {
      "cardId": "tower-perpetual-engine",
      "count": 1
    },
    {
      "cardId": "tower-overload-release",
      "count": 2
    }
  ],
  "deck-tower-ward": [
    {
      "cardId": "tower-apprentice",
      "count": 1
    },
    {
      "cardId": "tower-assistant",
      "count": 2
    },
    {
      "cardId": "tower-warder",
      "count": 2
    },
    {
      "cardId": "tower-theorist",
      "count": 2
    },
    {
      "cardId": "tower-safety-officer",
      "count": 2
    },
    {
      "cardId": "tower-resonance-researcher",
      "count": 1
    },
    {
      "cardId": "tower-bloom-observer",
      "count": 1
    },
    {
      "cardId": "tower-layered-barrier-golem",
      "count": 2
    },
    {
      "cardId": "tower-virgil",
      "count": 1
    },
    {
      "cardId": "tower-miriam",
      "count": 1
    },
    {
      "cardId": "tower-archive-golem",
      "count": 2
    },
    {
      "cardId": "tower-moses",
      "count": 1
    },
    {
      "cardId": "tower-lead-researcher-call",
      "count": 1
    },
    {
      "cardId": "tower-miriam-call",
      "count": 1
    },
    {
      "cardId": "tower-spark",
      "count": 2
    },
    {
      "cardId": "tower-ward",
      "count": 2
    },
    {
      "cardId": "tower-overload-release",
      "count": 2
    },
    {
      "cardId": "tower-catalyst-stone",
      "count": 1
    },
    {
      "cardId": "neutral-iron-talisman",
      "count": 2
    },
    {
      "cardId": "tower-perpetual-engine",
      "count": 1
    }
  ],
  "deck-bloodline-hunt": [
    {
      "cardId": "bloodline-house-servant",
      "count": 2
    },
    {
      "cardId": "bloodline-herald",
      "count": 1
    },
    {
      "cardId": "bloodline-physician",
      "count": 2
    },
    {
      "cardId": "bloodline-night-stalker",
      "count": 2
    },
    {
      "cardId": "bloodline-rose-guard",
      "count": 2
    },
    {
      "cardId": "bloodline-tax-collector",
      "count": 2
    },
    {
      "cardId": "bloodline-crimson-duelist",
      "count": 2
    },
    {
      "cardId": "bloodline-natalia",
      "count": 1
    },
    {
      "cardId": "bloodline-bloodmoon-executor",
      "count": 2
    },
    {
      "cardId": "bloodline-night-heir",
      "count": 2
    },
    {
      "cardId": "bloodline-coffin-executor",
      "count": 2
    },
    {
      "cardId": "bloodline-invitation",
      "count": 1
    },
    {
      "cardId": "bloodline-hunt-muster",
      "count": 2
    },
    {
      "cardId": "bloodline-crimson-rite",
      "count": 2
    },
    {
      "cardId": "bloodline-night-banquet",
      "count": 1
    },
    {
      "cardId": "bloodline-red-procession",
      "count": 1
    },
    {
      "cardId": "bloodline-return",
      "count": 1
    },
    {
      "cardId": "bloodline-blood-eclipse",
      "count": 1
    },
    {
      "cardId": "bloodline-grand-duke",
      "count": 1
    }
  ]
}
;
    const sameDeckCardCountsV35 = (left, right) => {
      const normalize = rows => [...(rows || [])]
        .map(row => [row.cardId, row.count])
        .sort(([a], [b]) => a.localeCompare(b));
      return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
    };
    for (const [deckId, oldCards] of Object.entries(oldOfficialDeckCardsV34)) {
      const current = (migrated.decks || []).find(deck => deck.id === deckId);
      const template = DEFAULT_DATA.decks.find(deck => deck.id === deckId);
      if (current && template && sameDeckCardCountsV35(current.cards, oldCards)) {
        current.cards = deepClone(template.cards);
      }
    }
  }


  if (version < 36 && Array.isArray(migrated.cards)) {
    // v36: 극소신 스우메의 분신이 소환자 측을 회복시키던 귀속 오류를 바로잡고,
    // 분신 자체가 중독 엔진을 가동하도록 한다. 만독대순환은 6비용으로 조정한다.
    // 구형 공식 정의와 정확히 같은 카드만 갱신해 사용자 수정 카드는 보존한다.
    const sameRecordV36 = (left, right) => {
      if (!left || !right) return false;
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) return false;
      return leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
    };
    const oldCardsV35 = {
      'suwume-fragment': {
        id: 'suwume-fragment',
        name: '극소신 스우메의 분신',
        faction: 'suwume',
        type: 'unit',
        cost: 1,
        attack: 1,
        health: 1,
        text: '생성 전용. 뽑을 때 자동으로 소환되고 카드를 1장 더 뽑는다. 소환 시 내 모든 하수인에게 흡혈 중독을 부여한다.',
        tags: [],
        effects: [
          { trigger: 'onDraw', type: 'moveCard', target: 'selfCard', to: 'board' },
          { trigger: 'onDraw', type: 'draw', amount: 1 },
          { trigger: 'onSummon', type: 'applyStatus', target: 'allFriendlyUnits', status: 'lifestealPoison', stacks: 1 },
        ],
        token: true,
        collectible: false,
      },
      'suwume-great-cycle': {
        id: 'suwume-great-cycle',
        name: '만독대순환',
        faction: 'suwume',
        type: 'spell',
        cost: 7,
        text: '모든 적 하수인에게 중독을 부여하고 중독 스택만큼 피해를 준다. 내 영웅을 3 회복하고 카드 1장을 뽑는다.',
        effects: [
          { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1, duration: 2 },
          { trigger: 'onPlay', type: 'damageFromStatus', target: 'allEnemyUnits', status: 'poison', multiplier: 1 },
          { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 3 },
          { trigger: 'onPlay', type: 'draw', amount: 1 },
        ],
        tags: ['suwume', 'high-value', 'poison', 'area-removal', 'healing'],
      },
    };
    for (const [cardId, oldCard] of Object.entries(oldCardsV35)) {
      const current = migrated.cards.find(card => card.id === cardId);
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (current && template && sameRecordV36(current, oldCard)) {
        Object.keys(current).forEach(key => delete current[key]);
        Object.assign(current, deepClone(template));
      }
    }
  }


  // v0.48.0 엔진 기능 패치: 데이터 스키마 번호와 무관하게 선택·발견 카드와
  // 수동 토큰 배치 정의를 기존 저장 데이터에 병합한다.
  if (Array.isArray(migrated.cards)) {
    const v048NewCardIds = ['neutral-tactical-pivot', 'neutral-open-catalogue'];
    for (const cardId of v048NewCardIds) {
      if (!migrated.cards.some(card => card.id === cardId)) {
        const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
        if (template) migrated.cards.push(deepClone(template));
      }
    }

    const placementCardIds = new Set([
      'emp-guard-rotation', 'emp-imperial-campaign',
      'seria-mother-hatching', 'seria-grand-weaving',
      'association-rapid-dispatch', 'association-general-assembly',
      'bloodline-crimson-rite', 'bloodline-blood-eclipse',
      'principia-assembly-line', 'principia-mass-production',
    ]);
    for (const current of migrated.cards) {
      if (!placementCardIds.has(current.id) || !Array.isArray(current.effects)) continue;
      const template = DEFAULT_DATA.cards.find(card => card.id === current.id);
      if (!template) continue;
      const templateSummons = (template.effects || []).filter(effect => effect.type === 'summon' && effect.trigger === 'onPlay');
      let summonIndex = 0;
      for (const effect of current.effects) {
        if (effect.type !== 'summon' || effect.trigger !== 'onPlay') continue;
        const source = templateSummons[summonIndex++];
        if (!source) continue;
        effect.target = source.target;
        effect.targetKey = source.targetKey;
        if (source.optionalTarget === true) effect.optionalTarget = true;
        else delete effect.optionalTarget;
      }
    }

    const modular = migrated.cards.find(card => card.id === 'principia-modular-frame');
    const modularTemplate = DEFAULT_DATA.cards.find(card => card.id === 'principia-modular-frame');
    if (modular && modularTemplate && !(modular.effects || []).some(effect => effect.type === 'chooseOne')) {
      modular.text = modularTemplate.text;
      modular.equip = deepClone(modularTemplate.equip);
      modular.effects = deepClone(modularTemplate.effects);
      modular.tags = deepClone(modularTemplate.tags);
    }
  }

  if (version < 39 && Array.isArray(migrated.cards)) {
    // v0.50.0: 세력별 프로젝트 카드와 공식 덱의 프로젝트 슬롯을 추가한다.
    const projectCardIds = [
      'emp-continental-campaign',
      'suwume-toxic-ecosystem',
      'seria-grand-web-project',
      'association-general-assembly-project',
      'tower-grand-thesis',
      'bloodline-succession-rite',
      'principia-master-plan',
    ];
    for (const cardId of projectCardIds) {
      if (migrated.cards.some(card => card.id === cardId)) continue;
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (template) migrated.cards.push(deepClone(template));
    }

    const officialProjectSlots = {
      'deck-empire': ['emp-recruit', 'emp-continental-campaign'],
      'deck-empire-arsenal': ['neutral-balanced-blade', 'emp-continental-campaign'],
      'deck-suwume': ['suwume-viper', 'suwume-toxic-ecosystem'],
      'deck-suwume-burst': ['suwume-viper', 'suwume-toxic-ecosystem'],
      'deck-seria': ['neutral-revival', 'seria-grand-web-project'],
      'deck-seria-duel': ['neutral-warden', 'seria-grand-web-project'],
      'deck-association': ['association-training', 'association-general-assembly-project'],
      'deck-association-audit': ['neutral-warden', 'association-general-assembly-project'],
      'deck-tower': ['tower-apprentice', 'tower-grand-thesis'],
      'deck-tower-ward': ['neutral-iron-talisman', 'tower-grand-thesis'],
      'deck-bloodline': ['neutral-rift', 'bloodline-succession-rite'],
      'deck-bloodline-hunt': ['bloodline-physician', 'bloodline-succession-rite'],
      'deck-principia-engineers': ['principia-chief-blueprint', 'principia-master-plan'],
    };
    for (const deck of migrated.decks || []) {
      const [removeId, projectId] = officialProjectSlots[deck.id] || [];
      if (!removeId || !projectId || !Array.isArray(deck.cards) || deck.cards.some(row => row.cardId === projectId)) continue;
      const removeRow = deck.cards.find(row => row.cardId === removeId && Number(row.count) > 0);
      if (!removeRow) continue;
      removeRow.count -= 1;
      if (removeRow.count <= 0) deck.cards = deck.cards.filter(row => row !== removeRow);
      const priorIndex = v39ProjectPositions.get(deck);
      if (Number.isInteger(priorIndex) && priorIndex >= 0) deck.cards.splice(Math.min(priorIndex, deck.cards.length), 0, { cardId: projectId, count: 1 });
      else deck.cards.push({ cardId: projectId, count: 1 });
    }
  }


  if (version < 40 && Array.isArray(migrated.cards)) {
    // v0.50.1: 무효 발동과 잘못된 대상 선택을 막도록 카드 효과 정의를 교정한다.
    const correctedCardIds = [
      'suwume-toxic-ecosystem',
      'seria-grand-web-project',
      'suwume-purge',
      'suwume-venom-transfer',
      'suwume-venom-bramble',
      'seria-unravel',
      'association-emergency-call',
      'neutral-unbinder',
      'neutral-purifier',
      'neutral-reorganize-links',
      'neutral-cleansing-breath',
      'neutral-purification',
      'neutral-sever-link',
      'neutral-revival',
    ];
    for (const cardId of correctedCardIds) {
      const current = migrated.cards.find(card => card.id === cardId);
      const template = DEFAULT_DATA.cards.find(card => card.id === cardId);
      if (!current || !template) continue;
      current.text = template.text;
      current.effects = deepClone(template.effects || []);
    }
  }


  if (version < 41 && Array.isArray(migrated.cards)) {
    // v0.50.2: 기본 프로젝트의 실제 완료율을 기준으로 목표와 착수 비용을 조정한다.
    // 사용자가 직접 수정한 정의는 보존하고, v40 기본값과 일치하는 카드만 갱신한다.
    const suwume = migrated.cards.find(card => card.id === 'suwume-toxic-ecosystem');
    const suwumeTemplate = DEFAULT_DATA.cards.find(card => card.id === 'suwume-toxic-ecosystem');
    if (suwume && suwumeTemplate && Number(suwume.cost) === 2 && Number(suwume.project?.goal) === 6) {
      suwume.text = suwumeTemplate.text;
      suwume.project = deepClone(suwumeTemplate.project);
    }
    const seria = migrated.cards.find(card => card.id === 'seria-grand-web-project');
    const seriaTemplate = DEFAULT_DATA.cards.find(card => card.id === 'seria-grand-web-project');
    if (seria && seriaTemplate && Number(seria.cost) === 2 && Number(seria.project?.goal) === 4) {
      seria.text = seriaTemplate.text;
      seria.project = deepClone(seriaTemplate.project);
    }
    const principia = migrated.cards.find(card => card.id === 'principia-master-plan');
    const principiaTemplate = DEFAULT_DATA.cards.find(card => card.id === 'principia-master-plan');
    if (principia && principiaTemplate && Number(principia.cost) === 2 && Number(principia.project?.goal) === 3 && principia.project?.retroactive === true) {
      principia.cost = principiaTemplate.cost;
    }
  }


  if (version < 42) {
    // v0.51.0: 세력·영웅·덱 체계를 5개 대분류로 통합한다.
    // 카드 ID와 아키타입 태그는 보존하고 실제 세력 값만 새 체계로 이전한다.
    for (const card of migrated.cards || []) card.faction = inferCardFaction(card);

    const officialDecks = new Map(DEFAULT_DATA.decks.map(deck => [deck.id, deck]));
    const currentHeroes = DEFAULT_DATA.heroes;
    for (const deck of migrated.decks || []) {
      deck.faction = inferDeckFaction(deck);
      const template = officialDecks.get(deck.id);
      if (template) {
        deck.faction = template.faction;
        deck.heroId = template.heroId;
        deck.archetypeTags = deepClone(template.archetypeTags || []);
      } else {
        const requestedHeroId = canonicalHeroId(deck.heroId || deck.defaultHeroId || deck.hero?.id);
        const requestedHero = currentHeroes.find(hero => hero.id === requestedHeroId);
        const fallback = currentHeroes.find(hero => inferHeroFaction(hero) === deck.faction);
        deck.heroId = requestedHero && inferHeroFaction(requestedHero) === deck.faction
          ? requestedHero.id
          : fallback?.id;
        if (!Array.isArray(deck.archetypeTags)) deck.archetypeTags = [];
      }
      delete deck.hero;
      delete deck.defaultHeroId;
      delete deck.allowedHeroIds;
      delete deck.allowedFactionIds;
    }
    migrated.heroes = deepClone(DEFAULT_DATA.heroes);
  }


  if (version < 44) {
    // v0.52.0: 5세력 카드 풀을 아키타입 태그 중심으로 정리하고,
    // 협회 입회 기록 및 조정된 공식 카드 정의를 안전하게 이전한다.
    const identityTagForId = id => String(id || '').startsWith('emp-') ? 'empire'
      : String(id || '').startsWith('suwume-') ? 'suwume'
        : String(id || '').startsWith('seria-') ? 'seria'
          : String(id || '').startsWith('tower-') ? 'tower'
            : String(id || '').startsWith('bloodline-') ? 'bloodline'
              : String(id || '').startsWith('principia-') ? 'principia'
                : String(id || '').startsWith('association-') ? 'association'
                  : String(id || '').startsWith('system-') ? 'system'
                    : 'neutral';
    const cardById = new Map((migrated.cards || []).map(card => [card.id, card]));
    for (const card of migrated.cards || []) {
      {
        const tags = Array.isArray(card.tags) ? card.tags : [];
        const identity = identityTagForId(card.id);
        card.tags = tags.includes(identity) ? [...tags] : [...tags, identity];
      }
      card.faction = inferCardFaction(card);
    }
    const replaceCondition = (conditions, oldStat, oldMin, newStat, newMin) => {
      if (!Array.isArray(conditions)) return false;
      const condition = conditions.find(item => item?.type === 'gameStat' && item.stat === oldStat && Number(item.min) === oldMin);
      if (!condition) return false;
      condition.stat = newStat;
      condition.min = newMin;
      return true;
    };
    const replaceEffectCondition = (card, predicate, oldStat, oldMin, newStat, newMin) => {
      const effect = (card?.effects || []).find(predicate);
      return replaceCondition(effect?.conditions, oldStat, oldMin, newStat, newMin);
    };
    const patchText = (card, oldText, newText) => { if (card?.text === oldText) card.text = newText; };

    const clerk = cardById.get('association-clerk');
    if (clerk?.health === 2) clerk.health = 3;
    const examiner = cardById.get('association-examiner');
    if (examiner?.health === 2) examiner.health = 3;

    const fieldAgent = cardById.get('association-field-agent');
    if (replaceCondition(fieldAgent?.admissionConditions, 'unitsDestroyed', 1, 'associationCardsPlayed', 1)) {
      patchText(fieldAgent, '이번 게임에서 적 하수인을 1체 이상 파괴했다면 소환할 수 있다.', '이번 게임에서 다른 협회 카드를 1장 이상 사용했다면 소환할 수 있다.');
    }
    const specialist = cardById.get('association-specialist');
    if (replaceCondition(specialist?.admissionConditions, 'spellsPlayed', 2, 'spellsPlayed', 1)) {
      patchText(specialist, '이번 게임에서 주문을 2회 이상 사용했다면 소환할 수 있다. 소환될 때 무작위 적에게 2 피해.', '이번 게임에서 주문을 1회 이상 사용했다면 소환할 수 있다. 소환될 때 무작위 적에게 2 피해.');
    }
    const veteran = cardById.get('association-veteran');
    if (replaceCondition(veteran?.admissionConditions, 'cardsPlayed', 5, 'associationCardsPlayed', 3)) {
      patchText(veteran, '도발. 이번 게임에서 카드를 5장 이상 사용했다면 소환할 수 있다.', '도발. 이번 게임에서 협회 카드를 3장 이상 사용했다면 소환할 수 있다.');
    }
    const fieldOrder = cardById.get('association-field-order');
    if (replaceEffectCondition(fieldOrder, effect => effect?.type === 'draw', 'unitsDestroyed', 3, 'unitsDestroyed', 1)) {
      patchText(fieldOrder, '선택한 적 하수인에게 2 피해. 이번 게임에서 적 하수인을 3체 이상 파괴했다면 카드 1장을 뽑는다.', '선택한 적 하수인에게 2 피해. 이번 게임에서 적 하수인을 1체 이상 파괴했다면 카드 1장을 뽑는다.');
    }
    const report = cardById.get('association-report');
    if (replaceEffectCondition(report, effect => effect?.type === 'draw' && effect?.conditions, 'cardsPlayed', 7, 'associationCardsPlayed', 5)) {
      patchText(report, '카드 2장을 뽑는다. 이번 게임에서 카드를 7장 이상 사용했다면 1장 더 뽑는다.', '카드 2장을 뽑는다. 이번 게임에서 협회 카드를 5장 이상 사용했다면 1장 더 뽑는다.');
    }
    const sanction = cardById.get('association-sanction');
    if (replaceCondition(sanction?.conditions, 'unitsDestroyed', 3, 'unitsDestroyed', 2)) {
      patchText(sanction, '이번 게임에서 적 하수인을 3체 이상 파괴했다면 사용할 수 있다. 선택한 적 하수인을 유폐한다.', '이번 게임에서 적 하수인을 2체 이상 파괴했다면 사용할 수 있다. 선택한 적 하수인을 유폐한다.');
    }
    const supervisor = cardById.get('association-task-supervisor');
    if (replaceEffectCondition(supervisor, effect => effect?.type === 'createCard', 'heroPowerUses', 2, 'heroPowerUses', 1)) {
      patchText(supervisor, '소환 시 이번 게임에서 영웅 능력을 2회 이상 사용했다면 현장 파견 인원 1장을 손에 생성한다.', '소환 시 이번 게임에서 영웅 능력을 1회 이상 사용했다면 현장 파견 인원 1장을 손에 생성한다.');
    }
    const officer = cardById.get('association-enforcement-officer');
    if (replaceCondition(officer?.admissionConditions, 'unitsDestroyed', 2, 'unitsDestroyed', 1)) {
      patchText(officer, '속공. 이번 게임에서 적 하수인을 2체 이상 파괴했다면 소환할 수 있다.', '속공. 이번 게임에서 적 하수인을 1체 이상 파괴했다면 소환할 수 있다.');
    }
    const review = cardById.get('association-review-chief');
    if (replaceCondition(review?.admissionConditions, 'cardsPlayed', 4, 'associationCardsPlayed', 2)) {
      patchText(review, '이번 게임에서 카드를 4장 이상 사용했다면 소환할 수 있다. 소환될 때 카드 1장을 뽑는다.', '이번 게임에서 협회 카드를 2장 이상 사용했다면 소환할 수 있다. 소환될 때 카드 1장을 뽑는다.');
    }
    const audit = cardById.get('association-audit-notice');
    if (replaceEffectCondition(audit, effect => effect?.type === 'draw', 'unitsDestroyed', 2, 'unitsDestroyed', 1)) {
      patchText(audit, '선택한 적 하수인에게 3 피해. 이번 게임에서 적 하수인을 2체 이상 파괴했다면 카드 1장을 뽑는다.', '선택한 적 하수인에게 3 피해. 이번 게임에서 적 하수인을 1체 이상 파괴했다면 카드 1장을 뽑는다.');
    }
    const lifetime = cardById.get('association-lifetime-member');
    const lifetimePatched = replaceEffectCondition(lifetime, effect => effect?.type === 'heal', 'cardsPlayed', 7, 'associationCardsPlayed', 5);
    replaceEffectCondition(lifetime, effect => effect?.type === 'draw' && effect?.conditions, 'cardsPlayed', 7, 'associationCardsPlayed', 5);
    if (lifetimePatched) patchText(lifetime, '도발. 소환 시 카드 1장을 뽑는다. 이번 게임에서 카드를 7장 이상 사용했다면 내 영웅을 3 회복하고 카드 1장을 추가로 뽑는다.', '도발. 소환 시 카드 1장을 뽑는다. 이번 게임에서 협회 카드를 5장 이상 사용했다면 내 영웅을 3 회복하고 카드 1장을 추가로 뽑는다.');

    const towerThresholds = [
      ['tower-theorist', 'buff', 2, 1, '소환 시 이번 게임에서 주문을 2회 이상 사용했다면 자신에게 +1/+1.', '소환 시 이번 게임에서 주문을 1회 이상 사용했다면 자신에게 +1/+1.'],
      ['tower-measuring-golem', 'damage', 3, 2, '소환 시 이번 게임에서 주문을 3회 이상 사용했다면 무작위 적에게 2 피해.', '소환 시 이번 게임에서 주문을 2회 이상 사용했다면 무작위 적에게 2 피해.'],
      ['tower-analysis', 'draw', 3, 2, '카드 1장을 뽑는다. 이번 게임에서 주문을 3회 이상 사용했다면 1장 더 뽑는다.', '카드 1장을 뽑는다. 이번 게임에서 주문을 2회 이상 사용했다면 1장 더 뽑는다.'],
      ['tower-variable-adjustment', 'draw', 4, 3, '선택한 적 하수인에게 3 피해. 이번 게임에서 주문을 4회 이상 사용했다면 카드 1장을 뽑는다.', '선택한 적 하수인에게 3 피해. 이번 게임에서 주문을 3회 이상 사용했다면 카드 1장을 뽑는다.'],
      ['tower-resonance-researcher', 'createCard', 2, 1, '소환 시 이번 게임에서 주문을 2회 이상 사용했다면 연구 메모 1장을 손에 생성한다.', '소환 시 이번 게임에서 주문을 1회 이상 사용했다면 연구 메모 1장을 손에 생성한다.'],
    ];
    for (const [id, effectType, oldMin, newMin, oldText, newText] of towerThresholds) {
      const card = cardById.get(id);
      if (replaceEffectCondition(card, effect => effect?.type === effectType && effect?.conditions, 'spellsPlayed', oldMin, 'spellsPlayed', newMin)) patchText(card, oldText, newText);
    }

    const toxicProject = cardById.get('suwume-toxic-ecosystem');
    if (toxicProject?.project?.goal === 5) {
      toxicProject.project.goal = 6;
      patchText(toxicProject, '프로젝트. 착수 후 적에게 중독을 합계 5스택 부여하면 완료: 미세한 독방울 1장을 손에 생성하고 카드 1장을 뽑는다.', '프로젝트. 착수 후 적에게 중독을 합계 6스택 부여하면 완료: 미세한 독방울 1장을 손에 생성하고 카드 1장을 뽑는다.');
    }
    const suwumeGod = cardById.get('suwume-god');
    const manaEffect = (suwumeGod?.effects || []).find(effect => effect?.type === 'gainMana');
    if (manaEffect?.amount === 4) {
      manaEffect.amount = 3;
      patchText(suwumeGod, '유일. 소환 시 마나 4를 회복하고 카드 1장을 뽑은 뒤 상대 덱에 극소신 스우메의 분신을 섞어 넣는다.', '유일. 소환 시 마나 3을 회복하고 카드 1장을 뽑은 뒤 상대 덱에 극소신 스우메의 분신을 섞어 넣는다.');
    }
    const escort = cardById.get('emp-princess-escort');
    if (escort?.health === 5) escort.health = 4;
  }


  if (version < 45) {
    // v0.53.0: 자동인형과 제국 무인 확장. 기존 카드 수정값은 보존하고
    // 이번 세트의 신규 카드 정의와 공식 레시피만 안전하게 추가한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const template of DEFAULT_DATA.cards.filter(card => (card.tags || []).includes('set-v053'))) {
      if (!existingIds.has(template.id)) {
        migrated.cards.push(deepClone(template));
        existingIds.add(template.id);
      }
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
    // 공식 덱 자체는 normalizeData의 synchronizeOfficialRecipes에서 최신 읽기 전용
    // 레시피로 합쳐진다. 이 단계에서는 사용자 덱을 건드리지 않는다.
  }

  if (version < 46) {
    // v0.54.0: 크라파딜라 용신교단과 트릭스터 한나 유폐극.
    // 신규 세트 카드만 보충하고 사용자 카드 수정값과 사용자 덱은 그대로 보존한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const template of DEFAULT_DATA.cards.filter(card => (card.tags || []).includes('set-v054'))) {
      if (!existingIds.has(template.id)) {
        migrated.cards.push(deepClone(template));
        existingIds.add(template.id);
      }
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
  }


  if (version < 47) {
    // v0.54.1: 손에 쌓인 불씨를 한꺼번에 소모하는 화로 개방 추가.
    // 신규 카드만 보충하며 공식 덱은 최신 읽기 전용 레시피로 동기화한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const template of DEFAULT_DATA.cards.filter(card => (card.tags || []).includes('set-v0541'))) {
      if (!existingIds.has(template.id)) {
        migrated.cards.push(deepClone(template));
        existingIds.add(template.id);
      }
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
  }


  if (version < 48) {
    // v0.55.0: 영웅 명칭·배치 개편과 트릭스터 한나의 마탑 편입.
    // 카드의 사용자 수정값은 보존하면서 한나 카드의 세력만 바로잡고,
    // 구형 미리암 영웅 ID는 크롬메이슨 헉슬리로 안전하게 이전한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const card of migrated.cards) {
      if (String(card?.id || '').startsWith('hanna-')) card.faction = 'tower';
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
    for (const deck of migrated.decks) {
      const id = String(deck?.id || '');
      const tags = Array.isArray(deck?.archetypeTags) ? deck.archetypeTags.map(String) : [];
      if (id.includes('hanna') || tags.some(tag => tag.includes('한나'))) {
        deck.faction = 'tower';
        if (!deck.heroId || ['hero-serpentia', 'hero-seria-weaver'].includes(deck.heroId)) deck.heroId = 'hero-virgil';
      }
      if (deck.heroId === 'hero-miriam') deck.heroId = 'hero-huxley';
    }
  }


  if (version < 49) {
    // v0.56.0: 세계관 기반 부족 세력 덱 확장.
    // 검객 하란, 중장기계 공성단, 닐스 보어 탐정사무소의 신규 카드만 보충하고
    // 공식 레시피는 normalizeData 단계에서 최신 읽기 전용 버전으로 동기화한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const template of DEFAULT_DATA.cards.filter(card => (card.tags || []).includes('set-v056'))) {
      if (!existingIds.has(template.id)) {
        migrated.cards.push(deepClone(template));
        existingIds.add(template.id);
      }
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
  }


  if (version < 50) {
    // v0.56.1: 하란 카드군을 친위대·다수 전개에서 고독·일기토 기믹으로 재설계한다.
    // 사용자가 직접 수정한 카드 정의는 보존하고, v0.56.0 기본 설명과 일치하는 카드만 새 기본값으로 교체한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const oldHaranTexts = new Map([
      ['emp-haran-victory-road', '프로젝트. 착수 후 아군이 5회 공격하면 완료: 덱 또는 무덤에서 검객 하란을 찾아 손으로 가져오고 수월검 1장을 손에 생성한다.'],
      ['emp-haran-page', '소환 시 장비가 장착된 아군 하수인이 있다면 카드 1장을 뽑는다.'],
      ['emp-haran-escort', '도발. 장비가 장착된 다른 아군이 있다면 소환 시 생명력 +1.'],
      ['emp-sheathed-momentum', '선택한 아군 하수인에게 장착한다. 장착된 하수인은 +2/+2.'],
      ['emp-single-stroke-challenge', '선택한 아군 하수인에게 공격력 +2. 이번 턴에 아군이 공격했다면 생명력 +2도 부여한다.'],
      ['emp-haran-retainer', '속공. 연계: 카드 1장을 뽑는다.'],
      ['emp-moonlit-final-duel', '선택한 아군 하수인에게 공격력 +4. 장비가 장착되어 있다면 카드 1장을 뽑는다.'],
      ['emp-haran', '유일. 속공. 소환 시 황실 친위대 둘을 소환하고 수월검 1장을 손에 생성한다. 다른 아군 황실 친위대가 있다면 공격력 +2.'],
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const [cardId, oldText] of oldHaranTexts) {
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      const template = templates.get(cardId);
      if (index < 0 && template) migrated.cards.push(deepClone(template));
      else if (index >= 0 && template && migrated.cards[index]?.text === oldText) migrated.cards[index] = deepClone(template);
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
  }


  if (version < 51) {
    // v0.59.4: 트릭스터 한나 하수인의 파괴 시 유폐 규칙과 신규 초반 카드군을 반영한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const existingIds = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const template of DEFAULT_DATA.cards.filter(card => (card.tags || []).includes('set-v0594'))) {
      if (!existingIds.has(template.id)) migrated.cards.push(deepClone(template));
    }
    for (const card of migrated.cards) {
      if (card?.type === 'unit' && (card.tags || []).includes('hanna')) {
        card.deathReplacement = 'exile';
        if (!String(card.text || '').includes('파괴되면 유폐된다.')) card.text = `${card.text || ''}${card.text ? ' ' : ''}파괴되면 유폐된다.`;
      }
    }
    const hannaBalanceIds = new Set([
      'hanna-escape-act', 'hanna-lockpick-familiar', 'hanna-false-bottom', 'hanna-prison-merchant',
      'hanna-empty-cell-warden', 'hanna-cell-exchange', 'hanna-doomed-standin', 'hanna-cell-magician',
      'hanna-grand-disappearance',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const card of migrated.cards) {
      if (!hannaBalanceIds.has(card?.id)) continue;
      const template = templates.get(card.id);
      if (!template) continue;
      card.cost = template.cost;
      if (template.type === 'unit') {
        card.attack = template.attack;
        card.health = template.health;
      }
      card.effects = deepClone(template.effects || []);
      card.text = template.text;
      card.tags = deepClone(template.tags || []);
      if (template.deathReplacement) card.deathReplacement = template.deathReplacement;
    }
  }


  if (version < 52) {
    // v0.59.5: 덱 정체성을 유지하면서 구조적으로 과도하거나 함정이던 7개 카드만 조정한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const balanceIds = new Set([
      'neutral-rift',
      'suwume-god',
      'principia-parts-cache',
      'principia-field-welder',
      'association-sanction',
      'bloodline-bloodmoon-executor',
      'neutral-starsteel-colossus',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of balanceIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 53) {
    // v0.59.6: 지나친 약세를 보인 감사국·마탑 연구단·중장기계 공성단의 시동 구조를 보완한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const balanceIds = new Set([
      'association-task-supervisor',
      'tower-analysis',
      'tower-measuring-golem',
      'principia-siege-operation',
      'principia-field-welder',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of balanceIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 54) {
    // v0.59.7: 직접적인 상위호환에 밀리던 범용 카드 6종을 역할이 다른 선택지로 리메이크한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const reworkIds = new Set([
      'neutral-mercenary',
      'neutral-colossus',
      'neutral-reinforcement',
      'neutral-dismantle',
      'neutral-purification',
      'neutral-sever-link',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of reworkIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }


  if (version < 55) {
    // v0.59.8: 구형 '마탑 방벽 연구반'을 모험시대 비밀결사로 교정한다.
    // 카드 ID와 효과는 유지해 기존 덱·일러스트·프레이밍 연결을 보존한다.
    // 푸른 늑대·검은 뱀·붉은 호랑이는 특정 덱 전용이 아닌 마탑 세력 공용 소환수다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const worldbuildingIds = new Set([
      'tower-warder',
      'tower-measuring-golem',
      'tower-archive-golem',
      'tower-resonance-researcher',
      'tower-bloom-observer',
      'tower-layered-barrier-golem',
      'tower-miriam-call',
      'tower-ward',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of worldbuildingIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) {
        migrated.cards.push(deepClone(template));
        continue;
      }
      // 설정 교정 패치는 이름·표시 문구·정체성 태그만 갱신하며 수치와 효과는 건드리지 않는다.
      migrated.cards[index].name = template.name;
      migrated.cards[index].text = template.text;
      migrated.cards[index].tags = deepClone(template.tags || []);
    }
  }


  if (version < 56) {
    // v0.59.9: 비밀결사 금단마도 패키지와 엔진 규칙 10을 적용한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const forbiddenMagicIds = new Set([
      'tower-miriam-call',
      'tower-resonance-researcher',
      'tower-bloom-observer',
      'tower-abyss-project',
      'tower-abyss-gatekeeper',
      'tower-imperfect-familiar',
      'tower-forbidden-black-flame',
      'tower-forbidden-opening',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of forbiddenMagicIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 57) {
    // v0.60.0: 후공 보상을 실험 옵션이 아닌 공식 규칙으로 확정한다.
    // 일반 대전의 후공은 멀리건 종료 뒤 생성 전용 마나 결정 1장을 받는다.
    migrated.settings ||= {};
    migrated.settings.secondPlayerBonus = 'manaToken';
    const bonusCard = DEFAULT_DATA.cards.find(card => card.id === 'system-second-mana');
    if (bonusCard && Array.isArray(migrated.cards)) {
      const index = migrated.cards.findIndex(card => card?.id === bonusCard.id);
      if (index < 0) migrated.cards.push(deepClone(bonusCard));
      else migrated.cards[index] = deepClone(bonusCard);
    }
  }

  if (version < 58) {
    // v0.60.1: 비밀결사의 착수 템포와 초중반 생존력을 보완한다.
    // 대상 카드만 최신 공식 정의로 교체하며 카드 ID와 일러스트 연결 키는 유지한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const secretSocietyBalanceIds = new Set([
      'tower-abyss-project',
      'tower-layered-barrier-golem',
      'tower-overload-release',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of secretSocietyBalanceIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }


  if (version < 59) {
    // v0.62.2: 표시 이름만 정리한다.
    // 카드 ID, 효과 참조, 덱 레시피와 일러스트 연결 키는 바꾸지 않는다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const renamedCardIds = new Set([
      'tower-grand-thesis',
      'tower-virgil',
      'tower-moses',
      'tower-virgil-call',
      'tower-moses-call',
      'tower-spark',
      'tower-analysis',
      'tower-imperfect-familiar',
      'tower-perpetual-engine',
      'hanna-stolen-key',
      'hanna-backstage-prison',
      'hanna-prison-merchant',
      'hanna-empty-cell-warden',
      'hanna-cell-exchange',
      'hanna-cell-magician',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of renamedCardIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else {
        migrated.cards[index].name = template.name;
        // 이름을 직접 언급하는 프로젝트 설명도 함께 최신화한다.
        if (cardId === 'hanna-backstage-prison') migrated.cards[index].text = template.text;
      }
    }
  }


  if (version < 60) {
    // v0.62.3: 카드 표시 이름과 일부 실제 효과를 정리하고, 퇴역 카드 3종을 안전하게 제거한다.
    // 살아 있는 카드의 ID는 유지하므로 일러스트·서치·생성·덱 참조가 끊어지지 않는다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    if (!Array.isArray(migrated.decks)) migrated.decks = [];

    const retiredCardIds = new Set([
      'neutral-purification',
      'neutral-reorganize-links',
      'neutral-unbinder',
    ]);
    migrated.cards = migrated.cards.filter(card => !retiredCardIds.has(card?.id));

    const renamedCardIds = new Set([
      'neutral-starsteel-colossus',
      'neutral-colossus',
      'association-lifetime-member',
      'neutral-coalition-commander',
      'neutral-dawn-pilgrim',
      'neutral-warden',
      'association-review-chief',
      'neutral-field-healer',
      'neutral-revival',
      'neutral-salvager',
      'association-specialist',
      'neutral-suppression-wave',
      'neutral-purifier',
      'neutral-disjunction',
      'neutral-dismantler',
      'neutral-martial-scribe',
      'neutral-evidence-locker',
      'neutral-rupture',
      'association-initiate',
      'neutral-ward-apprentice',
      'neutral-hunter-spear',
      'neutral-field-mender',
      'neutral-archivist',
      'neutral-private-eye',
      'association-examiner',
      'association-training',
      'neutral-iron-talisman',
      'neutral-missile',
      'association-arakin-call',
      'neutral-shieldbearer',
      'tower-variable-adjustment',
      'tower-overload-release',
      'tower-backflow',
    ]);
    const fullRefreshIds = new Set([
      'association-emergency-call',
      'neutral-cleansing-breath',
      'neutral-private-eye',
    ]);
    const relatedTextIds = new Set([
      'association-arakin',
      'association-general-assembly',
      'neutral-colossus',
      'neutral-coalition-commander',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of new Set([...renamedCardIds, ...fullRefreshIds, ...relatedTextIds])) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) {
        migrated.cards.push(deepClone(template));
        continue;
      }
      if (fullRefreshIds.has(cardId)) migrated.cards[index] = deepClone(template);
      else {
        if (renamedCardIds.has(cardId)) migrated.cards[index].name = template.name;
        if (relatedTextIds.has(cardId) || cardId === 'neutral-colossus' || cardId === 'neutral-coalition-commander') {
          migrated.cards[index].text = template.text;
        }
      }
    }

    // 삭제 카드나 새 유일 제한 때문에 빠지는 장수는 같은 역할의 중립 카드로 보충한다.
    const preferredReplacements = {
      'neutral-purification': ['neutral-cleansing-breath', 'neutral-first-aid', 'neutral-field-mender'],
      'neutral-reorganize-links': ['neutral-sever-link', 'neutral-disjunction', 'neutral-insight'],
      'neutral-unbinder': ['neutral-ward-apprentice', 'neutral-shieldbearer', 'neutral-archivist'],
      'neutral-private-eye': ['neutral-scene-reconstruction', 'neutral-witness-interview', 'neutral-street-informant'],
    };
    const genericReplacements = [
      'neutral-insight', 'neutral-first-aid', 'neutral-archivist', 'neutral-shieldbearer',
      'neutral-ward-apprentice', 'neutral-field-healer', 'neutral-pursuer', 'neutral-battlemage',
    ];
    const cardById = new Map(migrated.cards.map(card => [card.id, card]));
    const addReplacement = (deck, sourceId) => {
      const rows = Array.isArray(deck.cards) ? deck.cards : (deck.cards = []);
      const counts = new Map(rows.map(row => [row.cardId, Number(row.count) || 0]));
      const neutralFallbacks = [...cardById.values()]
        .filter(card => card?.faction === 'neutral' && card.collectible !== false && !retiredCardIds.has(card.id))
        .map(card => card.id);
      const candidates = [...new Set([...(preferredReplacements[sourceId] || []), ...genericReplacements, ...neutralFallbacks])];
      for (const candidateId of candidates) {
        const card = cardById.get(candidateId);
        if (!card || card.collectible === false || retiredCardIds.has(candidateId)) continue;
        const limit = (card.tags || []).includes('unique') ? DEFAULT_DATA.settings.uniqueCopies : DEFAULT_DATA.settings.maxCopies;
        const current = counts.get(candidateId) || 0;
        if (current >= limit) continue;
        const row = rows.find(item => item.cardId === candidateId);
        if (row) row.count += 1;
        else rows.push({ cardId: candidateId, count: 1 });
        return candidateId;
      }
      return null;
    };

    for (const deck of migrated.decks) {
      if (!Array.isArray(deck?.cards)) continue;
      const removals = [];
      for (const row of deck.cards) {
        if (retiredCardIds.has(row.cardId)) removals.push([row.cardId, Number(row.count) || 0]);
        if (row.cardId === 'neutral-private-eye' && Number(row.count) > 1) {
          removals.push(['neutral-private-eye', Number(row.count) - 1]);
          row.count = 1;
        }
      }
      deck.cards = deck.cards.filter(row => !retiredCardIds.has(row.cardId) && Number(row.count) > 0);
      for (const [sourceId, amount] of removals) {
        for (let count = 0; count < amount; count += 1) addReplacement(deck, sourceId);
      }
    }
  }

  if (version < 61) {
    // v0.62.4: 냉각 상태이상과 신규 냉각 카드 4종을 카드 풀에 추가한다.
    // 기존 카드 ID와 일러스트 연결은 건드리지 않는다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const coolingCardIds = new Set([
      'neutral-clarification-cooling',
      'neutral-lupon-storm',
      'neutral-targash-belimore',
      'tower-sample-freezer',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of coolingCardIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }


  if (version < 62) {
    // v0.62.5: 천하대장군과 지하여장군의 상호 지속 강화 효과를 적용한다.
    // 카드 ID와 일러스트 연결 키는 유지하고 두 카드 정의만 최신화한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const pairedGeneralIds = new Set(['emp-cheonha-general', 'emp-jiha-general']);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of pairedGeneralIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 63) {
    // v0.62.6: 대장군 연계 보너스를 역할별 비대칭 능력치로 조정한다.
    // 천하대장군은 공격력 +3/생명력 +1, 지하여장군은 공격력 +1/생명력 +3을 얻는다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const pairedGeneralIds = new Set(['emp-cheonha-general', 'emp-jiha-general']);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of pairedGeneralIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 64) {
    // v0.63.0: 전장을 6칸으로 확장하고 마탑 용어 및 밤의 연회를 최신 정의로 갱신한다.
    // 카드 ID와 일러스트 연결 키는 유지한다.
    migrated.settings ||= {};
    migrated.settings.boardSlots = 6;
    migrated.engineRulesVersion = 12;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const refreshedCardIds = new Set([
      'tower-apprentice',
      'tower-theorist',
      'tower-formula-review',
      'tower-catalyst-stone',
      'bloodline-night-banquet',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of refreshedCardIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }


  if (version < 65) {
    // v0.65.0: 제국 영웅과 아라킨의 영웅 능력을 최신 밸런스로 갱신한다.
    // 영웅 ID는 유지하므로 덱 선택과 일러스트 연결은 바뀌지 않는다.
    if (!Array.isArray(migrated.heroes)) migrated.heroes = [];
    const refreshedHeroIds = new Set(['hero-pyeonggang', 'hero-emperor', 'hero-arakin']);
    const templates = new Map(DEFAULT_DATA.heroes.map(hero => [hero.id, hero]));
    for (const heroId of refreshedHeroIds) {
      const template = templates.get(heroId);
      if (!template) continue;
      const index = migrated.heroes.findIndex(hero => hero?.id === heroId);
      if (index < 0) migrated.heroes.push(deepClone(template));
      else migrated.heroes[index] = deepClone(template);
    }
  }

  if (version < 66) {
    // v0.65.1: 아라킨의 직접 드로우에는 영웅 피해 2를 부여하고,
    // 버질의 마나 회복은 이번 턴에 다른 주문을 먼저 사용했을 때만 적용한다.
    migrated.engineRulesVersion = 13;
    if (!Array.isArray(migrated.heroes)) migrated.heroes = [];
    const refreshedHeroIds = new Set(['hero-arakin', 'hero-virgil']);
    const templates = new Map(DEFAULT_DATA.heroes.map(hero => [hero.id, hero]));
    for (const heroId of refreshedHeroIds) {
      const template = templates.get(heroId);
      if (!template) continue;
      const index = migrated.heroes.findIndex(hero => hero?.id === heroId);
      if (index < 0) migrated.heroes.push(deepClone(template));
      else migrated.heroes[index] = deepClone(template);
    }
  }

  if (version < 67) {
    // v0.73.2: 광역 피해는 연결 분산을 무시하고, 세리아의 반복 봉합 범위를 직접 연결 대상으로 제한한다.
    // 사용되지 않던 돌진을 일부 공격형 하수인과 수월검에 실제 배정한다.
    migrated.engineRulesVersion = 14;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const refreshedCardIds = new Set([
      'seria-goddess',
      'emp-rider',
      'emp-flowing-step-swordswoman',
      'bloodline-bloodmoon-executor',
      'krapadila-flame-eater',
      'emp-blade',
    ]);
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of refreshedCardIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 68) {
    // v0.73.3: 수월검이 부여하는 즉발 공격 권한을 돌진에서 속공으로 낮춘다.
    // 비용 2와 공격력 +2는 유지하며 수월검 카드 정의만 최신화한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card.id === 'emp-blade');
    if (template) {
      const index = migrated.cards.findIndex(card => card?.id === 'emp-blade');
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 69) {
    // v0.74.0: 세리아의 반복 봉합 너프는 철회하되 광역 피해 연결 분산 수정은 유지한다.
    // 전투 연출 지연 기본값을 늘리고 저장된 세리아 정의를 최신 카드로 교체한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card.id === 'seria-goddess');
    if (template) {
      const index = migrated.cards.findIndex(card => card?.id === 'seria-goddess');
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.settings = migrated.settings || {};
    migrated.settings.presentationDelays = { ...DEFAULT_DATA.settings.presentationDelays };
  }

  if (version < 70) {
    // v0.74.3: 제국식 일제사격의 카드 문구와 실제 피해를 3으로 일치시킨다.
    // 구형 저장에서 해당 공식 카드 정의만 최신 템플릿으로 교체한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card.id === 'emp-volley');
    if (template) {
      const index = migrated.cards.findIndex(card => card?.id === 'emp-volley');
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 71) {
    // v0.74.4: 카드 표기 감사에서 확인한 공식 문구 4건을 실제 효과와 일치시킨다.
    // 사용자가 직접 수정한 카드 정의는 보존하고, 구형 공식 문구와 효과 구조가 그대로인 경우에만 text를 갱신한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const textPatches = [
      {
        id: 'neutral-balanced-blade',
        oldText: '선택한 아군 하수인에게 장착한다. 장착된 하수인은 +2/+2.',
        matches: card => Number(card?.equip?.attack) === 1 && Number(card?.equip?.health) === 2,
      },
      {
        id: 'emp-haran-victory-road',
        oldText: '프로젝트. 아군 하수인이 홀로 있는 상태에서 공격한 기록을 소급해 합계 2회가 되면 완료: 덱 또는 무덤에서 검객 하란을 찾아 손으로 가져오고 월하의 결전 1장을 손에 생성한다.',
        matches: card => (card?.effects || []).some(effect => effect?.type === 'searchCard' && effect?.cardId === 'emp-haran' && Number(effect?.fallbackDraw) === 1),
      },
      {
        id: 'neutral-case-board',
        oldText: '프로젝트. 착수 후 카드 5장을 뽑으면 완료: 덱 또는 무덤에서 닐스 보어를 찾아 손으로 가져오고 단서 기록 1장을 생성한다.',
        matches: card => (card?.effects || []).some(effect => effect?.type === 'searchCard' && effect?.cardId === 'neutral-niels-bohr' && Number(effect?.fallbackDraw) === 1),
      },
      {
        id: 'tower-forbidden-opening',
        oldText: '유일. 개문 효과 7종 중 하나를 독립적으로 5회 발동한다. 같은 효과가 여러 번 나올 수 있다.',
        matches: card => {
          const randomEffect = (card?.effects || []).find(effect => effect?.type === 'randomEffect');
          return Number(randomEffect?.amount) === 5 && Array.isArray(randomEffect?.options) && randomEffect.options.length === 7;
        },
      },
    ];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const patch of textPatches) {
      const card = migrated.cards.find(candidate => candidate?.id === patch.id);
      const template = templates.get(patch.id);
      if (!template) continue;
      if (!card) {
        migrated.cards.push(deepClone(template));
        continue;
      }
      if (card.text === patch.oldText && patch.matches(card)) card.text = template.text;
    }
  }


  if (version < 72) {
    // v0.75.2: 순회하는 별고래, 한나 유폐 패키지, 연결 해제 카드 2종을 보정한다.
    // 구형 공식 정의와 일치하는 카드만 교체하여 제작 도구의 사용자 수정 카드는 보존한다.
    migrated.engineRulesVersion = 15;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const legacyMatchers = {
      'neutral-warden': card => Number(card?.cost) === 4 && Number(card?.attack) === 3 && Number(card?.health) === 6 && /도발/.test(card?.text || '') && /보호막/.test(card?.text || ''),
      'hanna-escape-act': card => Number(card?.cost) === 2 && (card?.effects || []).some(effect => effect?.type === 'moveCard' && effect?.target === 'chosenFriendlyExileCard' && effect?.nextUseCostReduction === undefined),
      'hanna-backstage-prison': card => Number(card?.project?.goal) === 3 && card?.project?.stat === 'cardsExiledByPlayer',
      'hanna-cell-exchange': card => Number(card?.cost) === 5 && (card?.effects || []).some(effect => effect?.type === 'exile' && effect?.target === 'chosenEnemyUnit'),
      'seria-unravel': card => (card?.effects || []).some(effect => effect?.type === 'disconnect'),
      'neutral-sever-link': card => (card?.effects || []).some(effect => effect?.type === 'chooseOne' && (effect?.options || []).some(option => (option?.effects || []).some(nested => nested?.type === 'disconnect'))),
    };
    for (const [cardId, matchesLegacy] of Object.entries(legacyMatchers)) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else if (matchesLegacy(migrated.cards[index])) migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 73) {
    // v0.76.3: 구형 공식 기록 마법만 2비용에서 3비용으로 보정한다.
    // 사용자가 직접 수정한 카드 정의는 덮어쓰지 않는다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card.id === 'neutral-insight');
    const index = migrated.cards.findIndex(card => card?.id === 'neutral-insight');
    if (template && index < 0) {
      migrated.cards.push(deepClone(template));
    } else if (template && index >= 0) {
      const card = migrated.cards[index];
      const effects = Array.isArray(card?.effects) ? card.effects : [];
      const isLegacyOfficial = Number(card?.cost) === 2
        && card?.text === '카드 2장을 뽑는다.'
        && effects.length === 1
        && effects[0]?.trigger === 'onPlay'
        && effects[0]?.type === 'draw'
        && Number(effects[0]?.amount) === 2;
      if (isLegacyOfficial) card.cost = template.cost;
    }
  }



  if (version < 74) {
    // v0.77.0: 회원 자격 박탈을 무덤 이동으로 분리하고, 트릭스터 한나 카드군을
    // 임시 유폐 템포와 비용 절감 귀환 중심으로 재구성한다. 구형 공식 정의와
    // 핵심 수치·문구가 일치하는 카드만 갱신해 사용자의 직접 수정 카드는 보존한다.
    migrated.engineRulesVersion = 16;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const legacy = {
      'association-sanction': { cost: 4, text: '선택한 적 하수인을 유폐한다. 이번 게임에서 적 하수인을 2체 이상 파괴했다면 카드 1장을 뽑는다.' },
      'hanna-escape-act': { cost: 1, text: '생성 전용. 내 유폐 공간의 카드 하나를 손으로 가져온다. 그 카드는 다음에 사용할 때 비용이 1 감소한다. 최소 1.' },
      'hanna-stolen-key': { cost: 0, text: '생성 전용. 내 유폐 공간의 카드 하나를 손으로 가져오고 카드 1장을 뽑는다.' },
      'hanna-backstage-prison': { cost: 2, text: '프로젝트. 착수 후 카드 2장을 유폐하면 완료: 축제의 비밀 초대장 1장을 손에 생성한다.' },
      'hanna-backstage-runner': { cost: 1, attack: 1, health: 3, text: '이 하수인이 유폐되면 탈출 연기 1장을 손에 생성한다. 파괴되면 유폐된다.' },
      'hanna-lockpick-familiar': { cost: 2, attack: 2, health: 2, text: '소환 시 내 유폐 공간의 무작위 카드 하나를 손으로 가져올 수 있다. 파괴되면 유폐된다.' },
      'hanna-stage-door': { cost: 1, text: '선택한 아군 하수인을 유폐하고 카드 1장을 뽑는다.' },
      'hanna-false-bottom': { cost: 3, text: '선택한 아군 하수인을 유폐하고 탈출 연기 1장을 손에 생성한다.' },
      'hanna-prison-merchant': { cost: 3, attack: 2, health: 3, text: '이번 게임에서 카드를 유폐했다면 소환 시 카드 1장을 뽑는다. 파괴되면 유폐된다.' },
      'hanna-vanishing-trick': { cost: 3, text: '선택한 적 하수인을 유폐한다.' },
      'hanna-empty-cell-warden': { cost: 5, attack: 3, health: 5, text: '도발. 소환 시 내 유폐 공간의 무작위 카드 하나를 손으로 가져올 수 있다. 파괴되면 유폐된다.' },
      'hanna-cell-exchange': { cost: 4, text: '내 유폐 공간의 카드 하나를 손으로 가져올 수 있다. 그 후 선택한 적 하수인을 유폐한다.' },
      'hanna-backstage-scout': { cost: 1, attack: 1, health: 2, text: '이번 게임에서 카드를 유폐했다면 소환 시 +1/+1. 파괴되면 유폐된다.' },
      'hanna-doomed-standin': { cost: 3, attack: 1, health: 3, text: '죽음: 이 하수인을 처치한 적 하수인을 유폐한다. 파괴되면 유폐된다.' },
      'hanna-cell-magician': { cost: 4, attack: 2, health: 4, text: '이 하수인이 유폐되면 카드 1장을 뽑는다. 파괴되면 유폐된다.' },
      'hanna-grand-disappearance': { cost: 7, text: '선택한 아군 하수인과 적 하수인을 하나씩 유폐하고 카드 2장을 뽑는다.' },
      'hanna-trickster': { cost: 6, attack: 5, health: 6, text: '유일. 은신. 소환 시 적 하수인 하나를 유폐할 수 있고, 내 유폐 공간의 카드 하나를 손으로 가져올 수 있다. 자신이 유폐되면 탈출 연기 1장을 손에 생성한다. 파괴되면 유폐된다.' },
    };
    for (const [cardId, signature] of Object.entries(legacy)) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) {
        migrated.cards.push(deepClone(template));
        continue;
      }
      const card = migrated.cards[index];
      const matches = Number(card?.cost) === signature.cost
        && card?.text === signature.text
        && (signature.attack === undefined || Number(card?.attack) === signature.attack)
        && (signature.health === undefined || Number(card?.health) === signature.health);
      if (matches) migrated.cards[index] = deepClone(template);
    }
  }


  if (version < 75) {
    // v0.77.1: 임시 유폐는 대상 조종자의 다음 턴을 한 번 건너뛰고
    // 그 다음 조종자 턴 시작에 복귀한다. 카드 정의와 사용자 편집 데이터는 건드리지 않는다.
    migrated.engineRulesVersion = 17;
  }

  if (version < 76) {
    // v0.78.2: 검객 하란을 기본 1/1의 단독 결투자로 재설계한다.
    // 구형 공식 정의만 교체하고, 하란 테마의 혼동되는 문구는 공식 문구일 때만 보정한다.
    migrated.engineRulesVersion = 18;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const oldHaranText = '유일. 속공. 소환 시 수월검 1장을 생성한다. 이 하수인이 내 유일한 아군 하수인이라면 모든 적 하수인에게 3 피해를 주고 내 영웅을 3 회복하며 +2/+2. 양쪽 전장에 하수인이 정확히 하나씩이면 추가로 +2/+1.';
    const haranIndex = migrated.cards.findIndex(card => card?.id === 'emp-haran');
    const haranTemplate = templates.get('emp-haran');
    if (haranTemplate && haranIndex < 0) migrated.cards.push(deepClone(haranTemplate));
    else if (haranTemplate && haranIndex >= 0) {
      const card = migrated.cards[haranIndex];
      const isLegacyOfficial = Number(card?.cost) === 5
        && Number(card?.attack) === 6
        && Number(card?.health) === 8
        && card?.text === oldHaranText
        && (card?.effects || []).some(effect => effect?.type === 'createCard' && effect?.cardId === 'emp-blade')
        && (card?.effects || []).some(effect => effect?.type === 'damage' && effect?.target === 'allEnemyUnits' && Number(effect?.amount) === 3);
      if (isLegacyOfficial) migrated.cards[haranIndex] = deepClone(haranTemplate);
    }

    const textPatches = {
      'emp-haran-victory-road': '프로젝트. 아군 하수인이 홀로 있는 상태에서 공격한 기록을 소급해 합계 2회가 되면 완료: 덱 또는 무덤에서 검객 하란을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다. 그 후 월하의 결전 1장을 손에 생성한다.',
      'emp-haran-page': '소환 후 이 하수인이 내 유일한 아군 하수인이라면 카드 1장을 뽑는다.',
      'emp-haran-escort': '이 하수인이 내 유일한 아군 하수인인 동안 +2/+2.',
      'emp-sheathed-momentum': '선택한 아군 하수인에게 장착한다. 장착된 하수인은 +1/+2. 그 하수인이 내 유일한 아군 하수인이라면 추가로 +1/+1.',
      'emp-single-stroke-challenge': '내 하수인이 정확히 하나라면 모든 적 하수인에게 2 피해를 주고 그 하수인에게 +1/+2. 적 하수인도 정확히 하나라면 공격력 +2를 추가로 부여한다.',
      'emp-haran-retainer': '속공. 소환 후 이 하수인이 내 유일한 아군 하수인이라면 +2/+1. 양쪽 전장에 하수인이 정확히 하나씩이라면 추가로 +1/+1.',
      'emp-moonlit-final-duel': '내 하수인이 정확히 하나라면 그 하수인에게 +3/+3을 부여하고 모든 적 하수인에게 3 피해. 적 하수인도 정확히 하나라면 내 하수인에게 공격력 +3을 추가로 부여한다.',
    };
    for (const [cardId, oldText] of Object.entries(textPatches)) {
      const card = migrated.cards.find(candidate => candidate?.id === cardId);
      const template = templates.get(cardId);
      if (!template) continue;
      if (!card) migrated.cards.push(deepClone(template));
      else if (card.text === oldText) card.text = template.text;
    }
  }


  if (version < 77) {
    // v0.78.3: 검객 하란 덱에 지옥도 프로젝트와 붉은 꽃밭 생성 주문을 추가한다.
    // 공식 덱 레시피는 normalize 단계에서 최신판으로 동기화되며, 사용자의 기존 편집본은 별도 사용자 덱으로 보존한다.
    migrated.engineRulesVersion = 19;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of ['emp-haran-hellscape', 'emp-red-flower-field']) {
      if (!migrated.cards.some(card => card?.id === cardId) && templates.has(cardId)) {
        migrated.cards.push(deepClone(templates.get(cardId)));
      }
    }

    // 지옥도와 동시에 사용할 수 없던 옛 프로젝트 「검객의 승부행」은
    // 하란 확보용 주문으로 전환한다. 공식 정의가 그대로 남은 경우에만 갱신해
    // 사용자가 직접 수정한 카드 정의는 보존한다.
    const victoryRoadTemplate = templates.get('emp-haran-victory-road');
    const victoryRoadIndex = migrated.cards.findIndex(card => card?.id === 'emp-haran-victory-road');
    if (victoryRoadTemplate && victoryRoadIndex < 0) {
      migrated.cards.push(deepClone(victoryRoadTemplate));
    } else if (victoryRoadTemplate && victoryRoadIndex >= 0) {
      const legacy = migrated.cards[victoryRoadIndex];
      const isLegacyOfficial = legacy?.type === 'project'
        && Number(legacy?.cost) === 1
        && legacy?.text === '프로젝트. 내 전장에 아군 하수인이 정확히 하나 있는 상태에서 공격한 기록을 소급해 합계 2회가 되면 완료: 덱 또는 무덤에서 검객 하란을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다. 그 후 월하의 결전 1장을 손에 생성한다.'
        && legacy?.project?.stat === 'solitaryAttacks'
        && Number(legacy?.project?.goal) === 2
        && (legacy?.effects || []).some(effect => effect?.trigger === 'onProjectComplete' && effect?.type === 'searchCard' && effect?.cardId === 'emp-haran')
        && (legacy?.effects || []).some(effect => effect?.trigger === 'onProjectComplete' && effect?.type === 'createCard' && effect?.cardId === 'emp-moonlit-final-duel');
      if (isLegacyOfficial) migrated.cards[victoryRoadIndex] = deepClone(victoryRoadTemplate);
    }
  }


  if (version < 78) {
    // v0.78.4: 「검객의 승부행」을 프로젝트에서 일반 주문으로 바꾸는 과정에서
    // 일부 저장 데이터에 프로젝트의 유일 태그가 남아 공식 덱의 2장 구성이
    // 대전 시작 검사를 통과하지 못하던 문제를 복구한다.
    // 현재 공식 주문과 동일한 정의에 낡은 프로젝트 표식만 남은 경우, 또는
    // 과거 공식 프로젝트 구조인 경우에만 교체하여 사용자 정의 카드는 보존한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const victoryRoadTemplate = DEFAULT_DATA.cards.find(card => card?.id === 'emp-haran-victory-road');
    const victoryRoadIndex = migrated.cards.findIndex(card => card?.id === 'emp-haran-victory-road');
    if (victoryRoadTemplate && victoryRoadIndex < 0) {
      migrated.cards.push(deepClone(victoryRoadTemplate));
    } else if (victoryRoadTemplate && victoryRoadIndex >= 0) {
      const card = migrated.cards[victoryRoadIndex];
      const tags = Array.isArray(card?.tags) ? card.tags : [];
      const searchEffect = (card?.effects || []).find(effect => effect?.type === 'searchCard' && effect?.cardId === 'emp-haran');
      const currentSpellWithStaleProjectMarker = card?.type === 'spell'
        && Number(card?.cost) === 2
        && card?.text === victoryRoadTemplate.text
        && searchEffect?.trigger === 'onPlay'
        && searchEffect?.to === 'hand'
        && Number(searchEffect?.fallbackDraw) === 1
        && (tags.includes('unique') || tags.includes('project') || tags.includes('engine') || card?.project);
      const knownLegacyProject = card?.type === 'project'
        && Number(card?.cost) === 1
        && searchEffect?.trigger === 'onProjectComplete'
        && searchEffect?.to === 'hand'
        && Number(searchEffect?.fallbackDraw) === 1
        && card?.project?.stat === 'solitaryAttacks'
        && Number(card?.project?.goal) === 2
        && tags.includes('haran')
        && tags.includes('duelist');
      if (currentSpellWithStaleProjectMarker || knownLegacyProject) {
        migrated.cards[victoryRoadIndex] = deepClone(victoryRoadTemplate);
      }
    }
  }

  if (version < 79) {
    // v0.78.5: 공식 하란 덱을 기존 고독·일기토 구성에 지옥도를 더한 형태로 복구한다.
    // 공식 레시피는 normalize 단계에서 최신판으로 동기화되며 사용자 덱은 그대로 보존한다.
    // 한글 검색 입력 수정은 UI 동작만 바꾸므로 저장 데이터 변환은 필요하지 않다.
  }

  if (version < 82) {
    // v0.79.0: 크라파딜라 카드 풀에 아브라함·사생아·잿더미의 잉태·용신의 아이를 추가하고
    // 꺼지지 않는 불씨에 공양 선택지를 더한다. 기존 공식 크라파딜라 덱 레시피는 변경하지 않는다.
    migrated.engineRulesVersion = 21;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const cardId of [
      'krapadila-defiled-bastard',
      'krapadila-dragon-child',
      'krapadila-ash-womb',
      'krapadila-cardinal-abraham',
    ]) {
      if (!migrated.cards.some(card => card?.id === cardId) && templates.has(cardId)) {
        migrated.cards.push(deepClone(templates.get(cardId)));
      }
    }

    const emberTemplate = templates.get('krapadila-undying-ember');
    const emberIndex = migrated.cards.findIndex(card => card?.id === 'krapadila-undying-ember');
    if (emberTemplate && emberIndex < 0) migrated.cards.push(deepClone(emberTemplate));
    else if (emberTemplate && emberIndex >= 0) {
      const card = migrated.cards[emberIndex];
      const isLegacyOfficial = Number(card?.cost) === 1
        && card?.type === 'spell'
        && card?.text === '생성 전용. 턴마다 한 번만 사용할 수 있다. 적 하수인 하나에게 2 피해를 주고 꺼지지 않는 불씨 1장을 손에 생성한다.'
        && (card?.effects || []).some(effect => effect?.type === 'damage' && effect?.target === 'chosenEnemyUnit' && Number(effect?.amount) === 2)
        && (card?.effects || []).some(effect => effect?.type === 'createCard' && effect?.cardId === 'krapadila-undying-ember');
      if (isLegacyOfficial) migrated.cards[emberIndex] = deepClone(emberTemplate);
    }
  }


  if (version < 83) {
    // v0.79.1: 일반 하수인의 손 직접 사용 효과를 「출전」으로 명문화하고,
    // 모든 경로의 전장 진입 효과를 「등장」으로 분리한다.
    migrated.engineRulesVersion = 22;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const sameRecordV83 = (left, right) => {
      if (!left || !right) return false;
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) return false;
      return leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
    };
    const legacyTextOverrides = {
      'emp-emperor-arcane': '생성 전용. 속공. 소환될 때 모든 적 하수인에게 1 피해.',
      'suwume-fragment': '생성 전용. 뽑을 때 자동으로 소환되고 카드를 1장 더 뽑는다. 소환 시 소환자 필드의 모든 하수인에게 중독과 흡혈 중독을 부여한다. 이 중독 피해만큼 분신을 섞은 상대 영웅이 회복한다.',
      'association-specialist': '이번 게임에서 주문을 1회 이상 사용했다면 소환할 수 있다. 소환될 때 무작위 적에게 2 피해.',
      'association-review-chief': '이번 게임에서 협회 카드를 2장 이상 사용했다면 소환할 수 있다. 소환될 때 카드 1장을 뽑는다.',
      'krapadila-ash-keeper': '이번 게임에서 꺼지지 않는 불씨를 사용했다면 소환 시 공격력 +1.',
      'krapadila-flame-bearer': '이번 게임에서 불씨를 사용했다면 소환 시 상대 영웅에게 1 피해.',
      'krapadila-scale-priest': '도발. 이번 게임에서 불씨를 2회 이상 사용했다면 소환 시 내 영웅을 2 회복한다.',
      'krapadila-flame-eater': '돌진. 이번 게임에서 불씨를 3회 이상 사용했다면 소환 시 공격력 +1.',
    };
    for (const template of DEFAULT_DATA.cards.filter(card => card?.type === 'unit')) {
      const index = migrated.cards.findIndex(card => card?.id === template.id);
      if (index < 0) continue;
      const legacy = deepClone(template);
      legacy.text = legacyTextOverrides[template.id]
        || String(template.text || '').replaceAll('출전:', '소환 시').replaceAll('등장:', '소환 시');
      if (['emp-emperor-arcane', 'suwume-fragment'].includes(template.id)) {
        for (const effect of legacy.effects || []) if (effect.trigger === 'onEnter') effect.trigger = 'onSummon';
      }
      if (['association-specialist', 'association-review-chief'].includes(template.id)) {
        for (const effect of legacy.effects || []) if (effect.trigger === 'onPlay') effect.trigger = 'onSummon';
      }
      if (sameRecordV83(migrated.cards[index], legacy)) migrated.cards[index] = deepClone(template);
    }
  }


  if (version < 84) {
    // v0.79.2: 드로우·탐색·회수 카드의 가치 기준을 통일하고,
    // 현장 재구성의 추가 드로우를 같은 턴의 단서 기록 사용 조건으로 변경한다.
    migrated.engineRulesVersion = 23;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const sameRecordV84 = (left, right) => {
      if (!left || !right) return false;
      const leftKeys = Object.keys(left).sort();
      const rightKeys = Object.keys(right).sort();
      if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) return false;
      return leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(right[key]));
    };
    const templateById = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const legacyV84 = cardId => {
      const current = templateById.get(cardId);
      if (!current) return null;
      const legacy = deepClone(current);
      if (cardId === 'association-clerk') legacy.attack = 2;
      if (cardId === 'association-recommendation') legacy.cost = 1;
      if (cardId === 'association-report') {
        legacy.cost = 3;
        legacy.text = '카드 2장을 뽑는다. 이번 게임에서 협회 카드를 5장 이상 사용했다면 1장 더 뽑는다.';
        legacy.effects = [
          { trigger: 'onPlay', type: 'draw', amount: 2 },
          { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
        ];
      }
      if (cardId === 'association-lifetime-member') {
        legacy.text = '도발. 출전: 카드 1장을 뽑는다. 이번 게임에서 협회 카드를 5장 이상 사용했다면 내 영웅을 3 회복하고 카드 1장을 추가로 뽑는다.';
        legacy.effects = [
          { trigger: 'onPlay', type: 'draw', amount: 1 },
          { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 3, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
          { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
        ];
      }
      if (cardId === 'association-general-assembly') {
        legacy.text = '현장 파견 마법사와 협회 전투원을 입회 조건을 무시하고 하나씩 소환한다. 현장 파견 인원 하나를 소환하고 카드 2장을 뽑는다.';
        legacy.effects = [
          { trigger: 'onPlay', type: 'summon', cardId: 'association-field-agent', amount: 1, bypassAdmission: true, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true },
          { trigger: 'onPlay', type: 'summon', cardId: 'association-specialist', amount: 1, bypassAdmission: true, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true },
          { trigger: 'onPlay', type: 'summon', cardId: 'association-field-staff-token', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true },
          { trigger: 'onPlay', type: 'draw', amount: 2 },
        ];
      }
      if (cardId === 'tower-assistant') legacy.attack = 2;
      if (cardId === 'tower-analysis') {
        legacy.text = '카드 1장을 뽑는다. 이번 게임에서 주문을 1회 이상 사용했다면 1장 더 뽑는다.';
        legacy.effects = [
          { trigger: 'onPlay', type: 'draw', amount: 1 },
          { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 1 }] },
        ];
      }
      if (cardId === 'bloodline-blood-oath') {
        legacy.text = '내 영웅에게 2 피해를 주고 카드 2장을 뽑는다.';
        legacy.effects = [
          { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 2 },
          { trigger: 'onPlay', type: 'draw', amount: 2 },
        ];
      }
      if (cardId === 'principia-field-welder') legacy.attack = 3;
      if (cardId === 'neutral-street-informant') legacy.cost = 1;
      if (cardId === 'neutral-witness-interview') legacy.cost = 2;
      if (cardId === 'neutral-tail-suspect') legacy.cost = 2;
      if (cardId === 'neutral-scene-reconstruction') {
        legacy.text = '내 무덤의 하수인 하나를 손으로 가져오고 카드 1장을 뽑는다.';
        legacy.effects = [
          { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'hand' },
          { trigger: 'onPlay', type: 'draw', amount: 1 },
        ];
      }
      if (cardId === 'suwume-venom-offering') {
        legacy.cost = 1;
        legacy.text = '선택한 아군 하수인에게 중독을 부여하고 카드 2장을 뽑는다.';
        legacy.effects = [
          { trigger: 'onPlay', type: 'applyStatus', target: 'chosenFriendlyUnit', targetKey: 'offering', status: 'poison', stacks: 1, duration: 2 },
          { trigger: 'onPlay', type: 'draw', amount: 2 },
        ];
      }
      return legacy;
    };
    const changedIds = [
      'association-clerk', 'association-recommendation', 'association-report',
      'association-lifetime-member', 'association-general-assembly',
      'tower-assistant', 'tower-analysis', 'bloodline-blood-oath',
      'principia-field-welder', 'neutral-street-informant',
      'neutral-witness-interview', 'neutral-tail-suspect',
      'neutral-scene-reconstruction', 'suwume-venom-offering',
    ];
    for (const cardId of changedIds) {
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      const current = templateById.get(cardId);
      const legacy = legacyV84(cardId);
      if (index >= 0 && current && legacy && sameRecordV84(migrated.cards[index], legacy)) migrated.cards[index] = deepClone(current);
    }
  }


  if (version < 85) {
    // v0.79.3: 대상 소실 마술의 비용을 3에서 2로 조정한다.
    // 구형 공식 정의와 정확히 일치하는 카드만 갱신해 사용자 수정본은 보존한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'hanna-vanishing-trick');
    const index = migrated.cards.findIndex(card => card?.id === 'hanna-vanishing-trick');
    if (template && index >= 0) {
      const legacy = deepClone(template);
      legacy.cost = 3;
      const left = migrated.cards[index];
      const leftKeys = Object.keys(left || {}).sort();
      const rightKeys = Object.keys(legacy).sort();
      const matchesLegacy = JSON.stringify(leftKeys) === JSON.stringify(rightKeys)
        && leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(legacy[key]));
      if (matchesLegacy) migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 86) {
    // v0.79.4: 루폰의 창의 표시 명칭을 루폰의 도끼로 변경한다.
    // 카드 ID와 기능은 유지하며, 구형 공식 명칭 그대로인 카드만 갱신한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'neutral-hunter-spear');
    const index = migrated.cards.findIndex(card => card?.id === 'neutral-hunter-spear');
    if (template && index >= 0) {
      const legacy = deepClone(template);
      legacy.name = '루폰의 창';
      const left = migrated.cards[index];
      const leftKeys = Object.keys(left || {}).sort();
      const rightKeys = Object.keys(legacy).sort();
      const matchesLegacy = JSON.stringify(leftKeys) === JSON.stringify(rightKeys)
        && leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(legacy[key]));
      if (matchesLegacy) migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 87) {
    // v0.79.5: 입회 추천서와 뒷골목 정보원의 비용을 2에서 1로 되돌린다.
    // 비용 2의 구형 공식 정의와 정확히 일치하는 카드만 갱신해 사용자 수정본은 보존한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of ['association-recommendation', 'neutral-street-informant']) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (!template || index < 0) continue;
      const legacy = deepClone(template);
      legacy.cost = 2;
      const left = migrated.cards[index];
      const leftKeys = Object.keys(left || {}).sort();
      const rightKeys = Object.keys(legacy).sort();
      const matchesLegacy = JSON.stringify(leftKeys) === JSON.stringify(rightKeys)
        && leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(legacy[key]));
      if (matchesLegacy) migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 88) {
    // v0.79.6: 트릭스터 한나의 광역 영구 유폐를 서로 다른 적 최대 둘의 임시 유폐로 변경한다.
    // 구형 공식 정의와 정확히 일치하는 카드만 갱신해 사용자 수정본은 보존한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'hanna-trickster');
    const index = migrated.cards.findIndex(card => card?.id === 'hanna-trickster');
    if (template && index >= 0) {
      const legacy = deepClone(template);
      legacy.text = '주역. 유일. 은신. 출전: 비용이 5보다 낮은 모든 적 하수인을 유폐한다.';
      legacy.tags = (legacy.tags || []).filter(tag => tag !== 'temporary-exile');
      legacy.effects = [
        { trigger: 'onPlay', type: 'exile', target: 'allEnemyUnits', filter: { maxCost: 4 } },
      ];
      const left = migrated.cards[index];
      const leftKeys = Object.keys(left || {}).sort();
      const rightKeys = Object.keys(legacy).sort();
      const matchesLegacy = JSON.stringify(leftKeys) === JSON.stringify(rightKeys)
        && leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(legacy[key]));
      if (matchesLegacy) migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 89) {
    // v0.79.7: 트릭스터 한나의 임시 유폐 효과를 출전에서 등장으로 변경한다.
    // v0.79.6 공식 정의와 정확히 일치하는 카드만 갱신해 사용자 수정본은 보존한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'hanna-trickster');
    const index = migrated.cards.findIndex(card => card?.id === 'hanna-trickster');
    if (template && index >= 0) {
      const legacy = deepClone(template);
      legacy.text = '주역. 유일. 은신. 출전: 비용이 4 이하인 서로 다른 적 하수인을 최대 둘까지 임시 유폐한다.';
      legacy.effects = (legacy.effects || []).map(effect => (
        effect?.type === 'exile' && effect?.targetKey === 'hannaFirstVictim'
          ? { ...effect, trigger: 'onPlay' }
          : effect
      ));
      const left = migrated.cards[index];
      const leftKeys = Object.keys(left || {}).sort();
      const rightKeys = Object.keys(legacy).sort();
      const matchesLegacy = JSON.stringify(leftKeys) === JSON.stringify(rightKeys)
        && leftKeys.every(key => JSON.stringify(left[key]) === JSON.stringify(legacy[key]));
      if (matchesLegacy) migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 90) {
    // v0.79.8: 덱별 초반 기믹을 담당하는 1코스트 하수인 6종을 추가한다.
    // 신규 카드는 기존 저장 데이터에 없으므로 공식 정의를 그대로 추가한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const newCardIds = [
      'emp-formation-trainee',
      'emp-arms-bearer',
      'emp-following-disciple',
      'seria-knotclaw-spiderling',
      'hanna-backstage-double',
      'principia-advance-armor-carrier',
    ];
    const existing = new Set(migrated.cards.map(card => card?.id).filter(Boolean));
    for (const cardId of newCardIds) {
      if (existing.has(cardId)) continue;
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (template) migrated.cards.push(deepClone(template));
    }
  }

  if (version < 91) {
    // v0.79.9: 공식 덱 표시 이름과 추천·AI 노출 정책을 분리한다.
    // 공식 덱 ID와 카드 구성은 유지하며, synchronizeOfficialRecipes에서
    // 구형 공식 이름은 새 이름으로 갱신하고 사용자 편집본은 별도 덱으로 보존한다.
  }

  if (version < 92) {
    // v0.80.0: 중복 공식 덱을 통합한다.
    // v0.79.9 공식 구성과 이름이 그대로인 덱만 새 통합 레시피로 교체하거나
    // 추천 목록에서 제거한다. 카드 구성 또는 이름을 수정한 덱은 synchronizeOfficialRecipes가
    // 사용자 편집본으로 보존하도록 그대로 둔다.
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
    const normalizedCounts = cards => JSON.stringify((cards || [])
      .map(row => ({ cardId: String(row?.cardId || ''), count: Number(row?.count || 0) }))
      .filter(row => row.cardId && row.count > 0)
      .sort((a, b) => a.cardId.localeCompare(b.cardId)));
    const legacyRecipes = {
      'deck-suwume': {
        names: ['극소신의 숭배자들', '극소신'],
        cards: [
          ['suwume-larva',2], ['suwume-viper',1], ['suwume-inoculator',2], ['suwume-alchemist',2], ['suwume-explosive-hunter',1],
          ['suwume-blightguard',2], ['suwume-plaguecaller',2], ['suwume-serpentia',1], ['suwume-god',1], ['suwume-drop',2],
          ['suwume-spread',2], ['suwume-burst',2], ['suwume-venom-reflux',2], ['suwume-apostle-omen',1], ['suwume-divine-revelation',1],
          ['neutral-warden',2], ['suwume-great-cycle',1], ['suwume-plague-matriarch',1], ['suwume-venom-bramble',1], ['suwume-toxic-ecosystem',1],
        ],
        replacementId: 'deck-suwume',
      },
      'deck-suwume-burst': {
        names: ['폭독 사냥단', '폭독 사냥'],
        cards: [
          ['suwume-larva',2], ['suwume-cultist',1], ['suwume-viper',1], ['suwume-inoculator',2], ['suwume-alchemist',2],
          ['suwume-venom-bramble',2], ['suwume-plaguecaller',2], ['suwume-serpentia',1], ['suwume-god',1], ['suwume-poison-vessel',1],
          ['suwume-explosive-hunter',2], ['suwume-drop',2], ['suwume-spread',2], ['suwume-burst',2], ['suwume-divine-revelation',1],
          ['suwume-apostle-omen',1], ['neutral-warden',2], ['suwume-plague-matriarch',1], ['suwume-venom-reflux',1], ['suwume-toxic-ecosystem',1],
        ],
        retired: true,
      },
      'deck-bloodline': {
        names: ['검은 장미의 혈족', '검은 장미'],
        cards: [
          ['bloodline-house-servant',2], ['bloodline-invitation',2], ['bloodline-blood-oath',1], ['bloodline-herald',2], ['bloodline-physician',2],
          ['bloodline-night-stalker',2], ['bloodline-rose-guard',2], ['bloodline-crimson-rite',2], ['bloodline-crimson-duelist',2], ['bloodline-coffin-keeper',2],
          ['bloodline-rose-thorn',2], ['neutral-rift',1], ['bloodline-natalia',1], ['bloodline-bloodmoon-executor',1], ['bloodline-night-banquet',1],
          ['bloodline-return',2], ['bloodline-grand-duke',1], ['bloodline-blood-eclipse',1], ['bloodline-succession-rite',1],
        ],
        replacementId: 'deck-bloodline',
      },
      'deck-bloodline-hunt': {
        names: ['혈월 사냥대', '혈월 사냥'],
        cards: [
          ['bloodline-house-servant',2], ['bloodline-herald',1], ['bloodline-physician',1], ['bloodline-night-stalker',2], ['bloodline-rose-guard',2],
          ['bloodline-tax-collector',2], ['bloodline-crimson-duelist',2], ['bloodline-natalia',1], ['bloodline-bloodmoon-executor',2], ['bloodline-night-heir',2],
          ['bloodline-coffin-executor',2], ['bloodline-invitation',1], ['bloodline-hunt-muster',2], ['bloodline-crimson-rite',2], ['bloodline-night-banquet',1],
          ['bloodline-red-procession',1], ['bloodline-return',1], ['bloodline-blood-eclipse',1], ['neutral-dawn-pilgrim',1], ['bloodline-succession-rite',1],
        ],
        retired: true,
      },
    };
    const templates = new Map(DEFAULT_DATA.decks.map(deck => [deck.id, deck]));
    const nextDecks = [];
    for (const deck of migrated.decks) {
      const legacy = legacyRecipes[deck?.id];
      if (!legacy) {
        nextDecks.push(deck);
        continue;
      }
      const legacyCards = legacy.cards.map(([cardId, count]) => ({ cardId, count }));
      const unchanged = legacy.names.includes(String(deck?.name || ''))
        && normalizedCounts(deck?.cards) === normalizedCounts(legacyCards);
      if (!unchanged) {
        nextDecks.push(deck);
        continue;
      }
      if (legacy.retired) continue;
      const template = templates.get(legacy.replacementId);
      if (template) nextDecks.push(deepClone(template));
    }
    migrated.decks = nextDecks;
  }

  if (version < 94) {
    // v0.80.3: 그림달의 여주교 개편, 트릭스터의 대소동 추가, 카드 명칭 정리.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const refreshIds = new Set([
      'neutral-dawn-pilgrim',
      'principia-chief-blueprint',
      'system-second-mana',
      'tower-trickster-rabbit',
      'tower-trickster-commotion',
    ]);
    for (const cardId of refreshIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 95) {
    // v0.80.4: 한나 프로젝트 확정 탐색, 한나 하수인 능력치 및 등장 효과 개편.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const refreshIds = new Set([
      'hanna-backstage-prison',
      'hanna-backstage-double',
      'hanna-backstage-runner',
      'hanna-lockpick-familiar',
      'hanna-prison-merchant',
      'hanna-empty-cell-warden',
      'hanna-backstage-scout',
      'hanna-doomed-standin',
      'hanna-cell-magician',
      'hanna-trickster',
    ]);
    for (const cardId of refreshIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 96) {
    // v0.80.5: 전장 비용 표시, 한나 능력치 롤백·대역 효과 변경,
    // 지옥불 아브라함 덱의 탐색·드로우 보강, 누락된 개별 주역 표식 복구.
    migrated.engineRulesVersion = 25;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const refreshIds = new Set([
      'hanna-backstage-prison',
      'hanna-backstage-double',
      'hanna-backstage-runner',
      'hanna-lockpick-familiar',
      'hanna-prison-merchant',
      'hanna-empty-cell-warden',
      'hanna-backstage-scout',
      'hanna-doomed-standin',
      'hanna-cell-magician',
      'hanna-trickster',
      'krapadila-dragon-revelation',
    ]);
    for (const cardId of refreshIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }

    // 주역은 세력·유일 여부로 자동 결정하지 않는다. 아래 개별 지정 카드만 복구한다.
    const officialLeadIds = new Set([
      'emp-pyeonggang',
      'emp-emperor-incarnate',
      'emp-haran',
      'suwume-serpentia',
      'suwume-god',
      'seria-goddess',
      'association-sigmund',
      'association-arakin',
      'tower-virgil',
      'tower-miriam',
      'tower-moses',
      'bloodline-natalia',
      'krapadila-high-priest',
      'krapadila-dragon-god',
      'krapadila-cardinal-abraham',
      'hanna-trickster',
      'neutral-fate-broker',
      'neutral-niels-bohr'
    ]);
    for (const cardId of officialLeadIds) {
      const template = templates.get(cardId);
      let card = migrated.cards.find(candidate => candidate?.id === cardId);
      if (!card && template) {
        card = deepClone(template);
        migrated.cards.push(card);
      }
      if (!card) continue;
      if (!Array.isArray(card.tags)) card.tags = [];
      if (!card.tags.includes('lead')) card.tags.push('lead');
      if (!String(card.text || '').startsWith('주역.')) card.text = `주역. ${String(card.text || '').replace(/^주역\.\s*/, '')}`.trim();
    }
  }

  if (version < 97) {
    // v0.80.6: 크라파딜라 카드군 전면 보강, 선택형 화로 개방,
    // 영구 유폐 비용 재조정, 크라파딜라의 사망·유폐 화신 발동을 적용한다.
    migrated.engineRulesVersion = 26;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const refreshIds = new Set([
      'krapadila-undying-ember',
      'krapadila-eternal-brazier',
      'krapadila-ash-keeper',
      'krapadila-rekindle',
      'krapadila-open-brazier',
      'krapadila-flame-bearer',
      'krapadila-scale-priest',
      'krapadila-wildfire',
      'krapadila-dragon-revelation',
      'krapadila-high-priest',
      'krapadila-dragon-god',
      'krapadila-cardinal-abraham',
      'hanna-cell-exchange',
      'hanna-doomed-standin',
      'neutral-rift'
    ]);
    for (const cardId of refreshIds) {
      const template = templates.get(cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }

    // 손대지 않은 v0.80.5 공식/지옥불 덱은 새 조합으로 교체한다.
    // 사용자가 카드를 바꾼 공식 덱은 공식 레시피 동기화 단계에서 사용자 편집본으로 보존된다.
    const recipeKey = rows => (rows || []).map(row => `${row.cardId}:${row.count}`).sort().join('|');
    const refreshDeckIfUnchanged = (deckId, knownNames, legacyRows) => {
      const index = migrated.decks.findIndex(deck => deck?.id === deckId);
      const template = DEFAULT_DATA.decks.find(deck => deck.id === deckId);
      if (index < 0 || !template) return;
      const deck = migrated.decks[index];
      if (!knownNames.includes(String(deck?.name || ''))) return;
      if (recipeKey(deck.cards) !== recipeKey(legacyRows.map(([cardId, count]) => ({ cardId, count })))) return;
      migrated.decks[index] = deepClone(template);
    };
    refreshDeckIfUnchanged('deck-krapadila', ['용신 크라파딜라: 불씨 공양'], [
      ['krapadila-eternal-brazier',1], ['krapadila-ember-acolyte',2], ['krapadila-ash-keeper',2], ['krapadila-kindling',2],
      ['krapadila-rekindle',2], ['krapadila-open-brazier',2], ['krapadila-flame-bearer',2], ['krapadila-scale-priest',2],
      ['krapadila-wildfire',2], ['krapadila-flame-eater',2], ['krapadila-high-priest',1], ['krapadila-dragon-god',1],
      ['neutral-warden',2], ['neutral-rupture',2], ['neutral-insight',2], ['neutral-field-mender',2], ['neutral-library-golem',1],
    ]);
    refreshDeckIfUnchanged('hellfire-abraham', ['추기경 아브라함: 잿더미의 용신'], [
      ['krapadila-eternal-brazier',1], ['krapadila-ember-acolyte',2], ['krapadila-kindling',2], ['krapadila-rekindle',2],
      ['krapadila-dragon-revelation',2], ['krapadila-open-brazier',1], ['krapadila-ash-womb',1], ['krapadila-scale-priest',2],
      ['krapadila-wildfire',2], ['krapadila-flame-eater',1], ['krapadila-high-priest',1], ['krapadila-dragon-god',1],
      ['krapadila-cardinal-abraham',1], ['neutral-archivist',2], ['neutral-rupture',2], ['neutral-insight',2],
      ['neutral-field-healer',2], ['neutral-warden',2], ['neutral-suppression-wave',1],
    ]);
  }

  if (version < 98) {
    // v0.80.8: 출전·등장 용어가 확립되기 전에 저장된 공식 카드 문구를 정리하고,
    // 임시 유폐에서 돌아온 속공 하수인을 새로 소환된 하수인으로 판정하지 않는다.
    migrated.engineRulesVersion = 27;
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    const staleTriggerText = /소환\s*시|소환\s*후|소환될\s*때|소환되면|전장에\s*(?:나오면|들어오면)|출전\s*시|등장\s*시/;
    for (const card of migrated.cards) {
      const template = templates.get(card?.id);
      if (!template) continue;
      const hasStaleText = staleTriggerText.test(String(card.text || ''));
      const hasLegacyTrigger = Array.isArray(card.effects) && card.effects.some(effect => effect?.trigger === 'onSummon');
      if (!hasStaleText && !hasLegacyTrigger) continue;

      // 카드의 능력치나 사용자 일러스트 설정은 건드리지 않고 공식 설명 문구만 동기화한다.
      card.text = template.text;
      if (hasLegacyTrigger && Array.isArray(template.effects) && Array.isArray(card.effects)) {
        for (let index = 0; index < Math.min(card.effects.length, template.effects.length); index += 1) {
          const currentEffect = card.effects[index];
          const templateEffect = template.effects[index];
          if (currentEffect?.trigger === 'onSummon' && currentEffect?.type === templateEffect?.type) {
            currentEffect.trigger = templateEffect.trigger;
          }
        }
      }
    }
  }

  if (version < 99) {
    // v0.80.11: 카드 ID와 효과는 유지한 채 대규모 실종극의 표시 이름만 변경한다.
    // 사용자 덱, 리플레이, 일러스트 연결은 카드 ID를 사용하므로 그대로 보존된다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'hanna-grand-disappearance');
    if (template) {
      const index = migrated.cards.findIndex(card => card?.id === template.id);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index].name = template.name;
    }
  }

  if (version < 102) {
    // v0.82.8 HF1: 극소신 스우메가 상대 덱에 섞는 분신을 1장에서 7장으로 늘린다.
    // 독가시 번데기와 다른 스우메 카드의 정의는 변경하지 않는다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'suwume-god');
    if (template) {
      const index = migrated.cards.findIndex(card => card?.id === template.id);
      if (index < 0) migrated.cards.push(deepClone(template));
      else {
        const card = migrated.cards[index];
        card.text = template.text;
        if (!Array.isArray(card.effects)) card.effects = deepClone(template.effects);
        else {
          const effectIndex = card.effects.findIndex(effect => effect?.type === 'createCard'
            && effect?.cardId === 'suwume-fragment'
            && effect?.zone === 'deck'
            && effect?.side === 'enemy');
          if (effectIndex < 0) card.effects = deepClone(template.effects);
          else card.effects[effectIndex].amount = 7;
        }
      }
    }
  }

  if (version < 103) {
    // v0.82.8 HF2: 폭독을 모든 적 하수인에게 사용할 수 있게 한다.
    // 대상이 이미 중독 상태면 폭독, 아니라면 중독을 부여한 뒤 2 피해를 준다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'suwume-burst');
    if (template) {
      const index = migrated.cards.findIndex(card => card?.id === template.id);
      if (index < 0) migrated.cards.push(deepClone(template));
      else {
        migrated.cards[index].cost = template.cost;
        migrated.cards[index].text = template.text;
        migrated.cards[index].effects = deepClone(template.effects);
      }
    }
  }


  if (version < 104) {
    // v0.82.10: 크라파딜라 덱의 초반 안정성과 꺼지지 않는 불씨의 직접 대상 조작을 개선한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of ['krapadila-undying-ember', 'krapadila-ash-keeper']) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
    const deckTemplate = DEFAULT_DATA.decks.find(deck => deck?.id === 'deck-krapadila');
    if (deckTemplate) {
      const index = migrated.decks.findIndex(deck => deck?.id === deckTemplate.id);
      if (index < 0) migrated.decks.push(deepClone(deckTemplate));
      else if (migrated.decks[index]?.official !== false) migrated.decks[index] = deepClone(deckTemplate);
    }
  }

  if (version < 105) {
    // v0.82.13: 하란 덱의 단독 조건을 강화하고 월하의 결전을 지옥도 착수 보상으로 제한한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of ['emp-haran-escort', 'emp-moonlit-final-duel']) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 106) {
    // v0.82.14: 극소신 스우메의 마나 환급을 제거하고 자동인형 공장장의 본체 능력치를 낮춘다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of ['suwume-god', 'principia-factory-director']) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }

  if (version < 107) {
    // v0.82.15: 지옥도 착수 이후 모든 아군 하수인에게 도발을 부여한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    const template = DEFAULT_DATA.cards.find(card => card?.id === 'emp-haran-hellscape');
    if (template) {
      const index = migrated.cards.findIndex(card => card?.id === template.id);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
  }


  if (version < 108) {
    // v0.83.0: 미검 프리실라와 해적신 칼라딘의 생성 전용 카드군을 추가한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of [
      'neutral-priscilla',
      'neutral-noblesse-oblige',
      'neutral-la-vie-en-rose',
      'neutral-kaladin',
      'neutral-wandering-para',
      'neutral-mercator-skull',
      'neutral-golden-sword-gehenna',
    ]) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.engineRulesVersion = 34;
  }


  if (version < 109) {
    // v0.84.0: 선교사 조슈아와 탈출한 요괴 개조체 진화군을 추가한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of [
      'principia-missionary-joshua',
      'principia-escaped-yokai-subject',
      'principia-starving-yokai-subject',
      'principia-regenerating-yokai-subject',
      'principia-rampaging-yokai-subject',
      'principia-completed-yokai-subject',
    ]) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.engineRulesVersion = 35;
  }

  if (version < 110) {
    // v0.84.1: 협회 긴급 소집·말단 직원 K·마탑의 유능한 일꾼을 조정하고 임시 유폐 귀환 규칙을 수정한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of [
      'association-examiner',
      'association-emergency-call',
      'tower-perpetual-engine',
    ]) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.engineRulesVersion = 36;
  }

  if (version < 111) {
    // v0.85.0: 프린키피아 신규 위치 편성 덱 엔지니어 하트를 추가한다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of [
      'principia-engineer-heart-stage',
      'principia-engineer-heart-neon',
      'principia-engineer-heart-spark',
      'principia-engineer-heart-anchor',
      'principia-engineer-heart-beat',
      'principia-engineer-heart-code',
      'principia-engineer-heart-rose',
      'principia-engineer-heart-united-star',
      'principia-engineer-heart-busking',
      'principia-engineer-heart-reunion',
      'principia-engineer-heart-jacket',
      'principia-engineer-heart-one-heart',
      'principia-engineer-heart-roar',
    ]) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.engineRulesVersion = 37;
  }

  if (version < 112) {
    // v0.85.1: 검은 장미 공식 덱에 나탈리아를 복구하고, 검토 대상 공식 레시피를 추천 목록에서 은퇴시킨다.
    const template = DEFAULT_DATA.decks.find(deck => deck?.id === 'deck-bloodline');
    const current = (migrated.decks || []).find(deck => deck?.id === 'deck-bloodline');
    if (template && current) {
      const oldRows = [
        ['bloodline-house-servant',2], ['bloodline-invitation',2], ['bloodline-herald',1], ['bloodline-physician',2],
        ['bloodline-night-stalker',2], ['bloodline-rose-guard',2], ['bloodline-tax-collector',1], ['bloodline-crimson-rite',2],
        ['bloodline-crimson-duelist',2], ['bloodline-bloodmoon-executor',2], ['bloodline-night-heir',2], ['bloodline-coffin-keeper',1],
        ['bloodline-rose-thorn',2], ['bloodline-hunt-muster',1], ['bloodline-night-banquet',1], ['bloodline-red-procession',1],
        ['bloodline-return',1], ['bloodline-grand-duke',1], ['bloodline-blood-eclipse',1], ['neutral-rift',1],
      ];
      const key = rows => (rows || []).map(row => `${row.cardId}:${row.count}`).sort().join('|');
      const oldKey = key(oldRows.map(([cardId, count]) => ({ cardId, count })));
      if (key(current.cards) === oldKey) {
        const index = migrated.decks.indexOf(current);
        migrated.decks[index] = deepClone(template);
      }
    }
  }


  if (version < 113) {
    // v0.85.2: 엔지니어 하트 공식 AI 덱을 슬롯 비점유형 지원 구성으로 갱신한다.
    const template = DEFAULT_DATA.decks.find(deck => deck?.id === 'deck-principia-engineer-heart');
    const current = (migrated.decks || []).find(deck => deck?.id === 'deck-principia-engineer-heart');
    if (template && current) {
      const oldRows = [
        ['principia-engineer-heart-stage',1],
        ['principia-engineer-heart-neon',2], ['principia-engineer-heart-spark',2], ['principia-engineer-heart-anchor',2],
        ['principia-engineer-heart-beat',2], ['principia-engineer-heart-code',2], ['principia-engineer-heart-rose',2],
        ['principia-engineer-heart-busking',2], ['principia-engineer-heart-reunion',2], ['principia-engineer-heart-jacket',2],
        ['principia-engineer-heart-one-heart',2], ['principia-engineer-heart-roar',2],
        ['principia-calibration',2], ['principia-prototype-drone',2], ['principia-field-test',2], ['principia-modular-frame',1],
      ];
      const key = rows => (rows || []).map(row => `${row.cardId}:${row.count}`).sort().join('|');
      const oldKey = key(oldRows.map(([cardId, count]) => ({ cardId, count })));
      if (key(current.cards) === oldKey) {
        const index = migrated.decks.indexOf(current);
        migrated.decks[index] = deepClone(template);
      }
    }
  }


  if (version < 114) {
    // v0.85.3: 공개 규칙에 없던 내부 고가치 카드 1장 제한을 폐기한다.
  }

  if (version < 115) {
    // v0.85.6: 중립 부가 드로우를 고유 보상으로 교체하고 지그문트 영웅 능력을 상향한다.
    const patchedCardIds = new Set([
      'association-general-assembly-project', 'association-sigmund', 'association-arakin',
      'association-field-order', 'association-sanction', 'association-rapid-dispatch',
      'association-audit-notice', 'association-lifetime-member', 'association-general-assembly',
      'neutral-martial-scribe', 'neutral-library-golem', 'neutral-reinforcement',
      'neutral-disjunction', 'neutral-dismantle', 'neutral-kingless-crown',
      'neutral-case-board', 'neutral-private-eye', 'neutral-witness-interview',
      'neutral-tail-suspect', 'neutral-scene-reconstruction', 'neutral-survival-101',
      'neutral-niels-bohr',
    ]);
    for (const cardId of patchedCardIds) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.heroes = deepClone(DEFAULT_DATA.heroes);
    migrated.engineRulesVersion = 39;
  }

  if (version < 116) {
    // v0.85.7: 효과 소환·소생 하수인의 정확한 배치 칸을 매 소환마다 선택한다.
    migrated.engineRulesVersion = 40;
  }


  if (version < 117) {
    // v0.86.5: 하나된 별 엔지니어 하트를 수집 가능한 주역·유일 카드로 복구하고,
    // 메인 스테이지의 완료 보상을 새 카드 생성이 아닌 덱/무덤 탐색으로 바로잡는다.
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of ['principia-engineer-heart-stage', 'principia-engineer-heart-united-star']) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    const deckTemplate = DEFAULT_DATA.decks.find(deck => deck?.id === 'deck-principia-engineer-heart');
    const current = (migrated.decks || []).find(deck => deck?.id === 'deck-principia-engineer-heart');
    if (deckTemplate && current) {
      const previousRows = [
        ['principia-engineer-heart-stage',1],
        ['principia-engineer-heart-neon',2], ['principia-engineer-heart-spark',2], ['principia-engineer-heart-anchor',2],
        ['principia-engineer-heart-beat',2], ['principia-engineer-heart-code',2], ['principia-engineer-heart-rose',2],
        ['principia-engineer-heart-busking',2], ['principia-engineer-heart-reunion',2], ['principia-engineer-heart-jacket',2],
        ['principia-engineer-heart-one-heart',2], ['principia-engineer-heart-roar',2],
        ['principia-calibration',2], ['principia-field-test',2], ['principia-accelerator-cannon',2], ['principia-modular-frame',1],
      ];
      const key = rows => (rows || []).map(row => `${row.cardId}:${row.count}`).sort().join('|');
      if (key(current.cards) === key(previousRows.map(([cardId, count]) => ({ cardId, count })))) {
        const index = migrated.decks.indexOf(current);
        migrated.decks[index] = deepClone(deckTemplate);
      }
    }
  }


  if (version < 118) {
    // v0.86.7: 혈족을 자해 고효율 초반, 회복·흡혈 중반, 실제 영웅 회복량 기반 후반으로 재설계한다.
    // 나탈리아는 유폐를 파괴로 바꾸고 죽을 때마다 재초대장을 남기며, 재초대장은 아군 혈족을 제물로 요구한다.
    const bloodlineIds = new Set(DEFAULT_DATA.cards.filter(card => card?.id?.startsWith('bloodline-')).map(card => card.id));
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of bloodlineIds) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    const deckTemplate = DEFAULT_DATA.decks.find(deck => deck?.id === 'deck-bloodline');
    const currentDeck = (migrated.decks || []).find(deck => deck?.id === 'deck-bloodline');
    if (deckTemplate && currentDeck) {
      const index = migrated.decks.indexOf(currentDeck);
      migrated.decks[index] = deepClone(deckTemplate);
    } else if (deckTemplate && Array.isArray(migrated.decks)) migrated.decks.push(deepClone(deckTemplate));
    migrated.engineRulesVersion = 42;
  }

  if (version < 119) {
    // v0.86.8: 범용 채용 위험이 큰 혈족 하수인의 자해 비용을 높이고,
    // 흡혈은 공격을 선언한 하수인의 직접 공격 피해에만 발동하도록 수정한다.
    const patchedCardIds = new Set([
      'bloodline-rose-page',
      'bloodline-herald',
      'bloodline-tax-collector',
      'bloodline-crimson-duelist',
    ]);
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of patchedCardIds) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.engineRulesVersion = 43;
  }


  if (version < 120) {
    // v0.86.9: 플레이어에게 노출되는 카드 문구와 용어를 정리한다.
    // 사용자가 수정한 카드 문구는 보존하고, 기존 공식 문구와 같은 카드만 갱신한다.
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const card of migrated.cards || []) {
      const template = templates.get(card?.id);
      if (!template) continue;
      const normalizedText = normalizePlayerFacingText(card.text, { cardId: card.id, cardText: true });
      if (normalizedText === template.text) {
        card.text = template.text;
        if (template.collectible === false && !(card.tags || []).includes('generated')) card.tags = [...(card.tags || []), 'generated'];
      }
    }
  }


  if (version < 121) {
    // v0.86.10: 트릭스터 카드군의 파괴 후 유폐 문구를 간결하게 통일한다.
    // 사용자가 직접 수정한 카드 문구는 보존하고, 기존 공식 문구와 같은 카드만 갱신한다.
    const templates = new Map(DEFAULT_DATA.cards.map(card => [card.id, card]));
    for (const card of migrated.cards || []) {
      const template = templates.get(card?.id);
      if (!template) continue;
      const normalizedText = normalizePlayerFacingText(card.text, { cardId: card.id, cardText: true });
      if (normalizedText === template.text) card.text = template.text;
    }
  }


  if (version < 122) {
    // v0.86.11: 엔지니어 하트의 준비 속도, 지속 자원, 광역 강화와 복구력을 하향한다.
    const patchedCardIds = new Set([
      'principia-engineer-heart-stage',
      'principia-engineer-heart-anchor',
      'principia-engineer-heart-beat',
      'principia-engineer-heart-code',
      'principia-engineer-heart-rose',
      'principia-engineer-heart-busking',
      'principia-engineer-heart-reunion',
      'principia-engineer-heart-one-heart',
      'principia-engineer-heart-roar',
    ]);
    if (!Array.isArray(migrated.cards)) migrated.cards = [];
    for (const cardId of patchedCardIds) {
      const template = DEFAULT_DATA.cards.find(card => card?.id === cardId);
      if (!template) continue;
      const index = migrated.cards.findIndex(card => card?.id === cardId);
      if (index < 0) migrated.cards.push(deepClone(template));
      else migrated.cards[index] = deepClone(template);
    }
    migrated.engineRulesVersion = 44;
  }


  if (version < 123) {
    // v0.86.12: 지옥불 한나를 유폐·혈족 템포 구성으로 갱신한다.
    // 시스템 전용 상대 덱은 사용자가 편집할 수 없으므로 기존 레시피를 최신판으로 교체한다.
    if (!Array.isArray(migrated.decks)) migrated.decks = [];
    const template = DEFAULT_DATA.decks.find(deck => deck?.id === 'hellfire-hanna');
    const index = migrated.decks.findIndex(deck => deck?.id === 'hellfire-hanna');
    if (template && index < 0) migrated.decks.push(deepClone(template));
    else if (template) migrated.decks[index] = deepClone(template);
  }

  // 일러스트 매니페스트는 데이터 버전과 무관하게 매 실행 시 반영한다.
  // 이미지 추가·교체만으로 스키마 버전을 올릴 필요가 없다.
  applyArtManifest(migrated);

  migrated.version = DEFAULT_DATA.version;
  return migrated;
}

export function normalizeData(data) {
  if (!data || typeof data !== 'object') throw new Error('데이터는 객체여야 합니다.');
  const migrated = migrateData(data);
  const repairReport = [];
  // 공식 영웅은 사용자 저장이나 구형 데이터에서 가져오지 않고 항상 현재 10종 카탈로그를 사용한다.
  const normalizedHeroes = DEFAULT_DATA.heroes.map(deepClone);
  const normalized = {
    version: DEFAULT_DATA.version,
    engineRulesVersion: DEFAULT_DATA.engineRulesVersion,
    settings: {
      ...DEFAULT_DATA.settings,
      ...(migrated.settings || {}),
      presentationDelays: {
        ...DEFAULT_DATA.settings.presentationDelays,
        ...(migrated.settings?.presentationDelays || {}),
      },
    },
    cards: Array.isArray(migrated.cards) ? migrated.cards : [],
    heroes: normalizedHeroes,
    decks: [],
  };
  // 후공 보상은 v0.60.0부터 일반 대전의 고정 규칙이다. 이전 버전에서
  // 저장된 실험값이나 사용자 설정이 실제 매치 규칙을 비활성화하지 못하게 한다.
  normalized.settings.secondPlayerBonus = 'manaToken';
  // v0.63.0부터 전장 크기는 사용자 저장값으로 되돌릴 수 없는 공식 6칸 규칙이다.
  normalized.settings.boardSlots = 6;
  normalized.decks = synchronizeOfficialRecipes(migrated.decks, repairReport);
  for (const deck of normalized.decks) {
    if (deck.official) {
      deck.official = true;
      delete deck.recoveryCards;
      delete deck.sourceRecipeId;
      continue;
    }
    repairUserDeck(deck, normalized, repairReport);
  }
  validateData(normalized);
  return attachRepairReport(normalized, repairReport);
}

export function validateCard(card) {
  const errors = [];
  if (!card || typeof card !== 'object') return ['카드가 객체가 아닙니다.'];
  if (!card.id || typeof card.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(card.id)) errors.push('id는 영문·숫자·하이픈 조합이어야 합니다.');
  if (!card.name || typeof card.name !== 'string') errors.push('name은 비어 있지 않은 문자열이어야 합니다.');
  if (card.text !== undefined && typeof card.text !== 'string') errors.push('text는 문자열이어야 합니다.');
  if (card.tags !== undefined && (!Array.isArray(card.tags) || card.tags.some(tag => typeof tag !== 'string' || !tag))) errors.push('tags는 비어 있지 않은 문자열 배열이어야 합니다.');
  if (!['unit','spell','equipment','project'].includes(card.type)) errors.push('type은 unit, spell, equipment 또는 project여야 합니다.');
  if (!Number.isInteger(card.cost) || card.cost < 0) errors.push('cost는 0 이상의 정수여야 합니다.');
  if (card.token !== undefined && typeof card.token !== 'boolean') errors.push('token은 boolean이어야 합니다.');
  if (card.collectible !== undefined && typeof card.collectible !== 'boolean') errors.push('collectible은 boolean이어야 합니다.');
  if (card.exileReplacement !== undefined && card.exileReplacement !== 'destroy') errors.push('exileReplacement는 destroy만 지원합니다.');
  if (card.deathReplacement !== undefined && card.deathReplacement !== 'exile') errors.push('deathReplacement는 exile만 지원합니다.');
  if (card.forcedPlayFromHand !== undefined && typeof card.forcedPlayFromHand !== 'boolean') errors.push('forcedPlayFromHand는 boolean이어야 합니다.');
  if (card.evolvesOnDeathTo !== undefined && (typeof card.evolvesOnDeathTo !== 'string' || !card.evolvesOnDeathTo)) errors.push('evolvesOnDeathTo는 비어 있지 않은 카드 ID 문자열이어야 합니다.');
  if (card.faction !== undefined && !SUPPORTED_FACTIONS.has(card.faction)) errors.push('faction은 empire, tower, cult, principia, neutral, system 중 하나여야 합니다.');
  if (card.type === 'unit') {
    if (!Number.isInteger(card.attack) || card.attack < 0) errors.push('unit의 attack은 0 이상의 정수여야 합니다.');
    if (!Number.isInteger(card.health) || card.health < 1) errors.push('unit의 health는 1 이상의 정수여야 합니다.');
  }
  if (card.type === 'equipment') {
    errors.push(...validateEquipDefinition(card.equip, 'equip'));
  } else if (card.equip !== undefined) {
    errors.push('equip은 장비 카드에만 사용할 수 있습니다.');
  }
  if (card.type === 'project') {
    if (!card.project || typeof card.project !== 'object' || Array.isArray(card.project)) errors.push('project 카드에는 project 정의가 필요합니다.');
    else {
      if (!SUPPORTED_GAME_STATS.has(card.project.stat)) errors.push(`project.stat "${card.project.stat ?? ''}"은 지원하지 않습니다.`);
      if (!Number.isInteger(card.project.goal) || card.project.goal < 1) errors.push('project.goal은 1 이상의 정수여야 합니다.');
      if (typeof card.project.progressLabel !== 'string' || !card.project.progressLabel) errors.push('project.progressLabel은 비어 있지 않은 문자열이어야 합니다.');
      if (card.project.retroactive !== undefined && typeof card.project.retroactive !== 'boolean') errors.push('project.retroactive는 boolean이어야 합니다.');
      if (card.project.cardId !== undefined && (typeof card.project.cardId !== 'string' || !card.project.cardId)) errors.push('project.cardId는 비어 있지 않은 문자열이어야 합니다.');
      if (card.project.cardId !== undefined && card.project.stat !== 'unitsSummoned') errors.push('project.cardId는 unitsSummoned 진행 조건에서만 사용할 수 있습니다.');
      if (card.project.boardUnitLimit !== undefined && (!Number.isInteger(card.project.boardUnitLimit) || card.project.boardUnitLimit < 0)) errors.push('project.boardUnitLimit은 0 이상의 정수여야 합니다.');
      if (card.project.grantTagsToFriendlyUnits !== undefined
        && (!Array.isArray(card.project.grantTagsToFriendlyUnits)
          || card.project.grantTagsToFriendlyUnits.some(tag => typeof tag !== 'string' || !tag))) {
        errors.push('project.grantTagsToFriendlyUnits는 비어 있지 않은 문자열 배열이어야 합니다.');
      }
    }
  } else if (card.project !== undefined) {
    errors.push('project 정의는 프로젝트 카드에만 사용할 수 있습니다.');
  }
  if (card.effects && !Array.isArray(card.effects)) errors.push('effects는 배열이어야 합니다.');
  if (Array.isArray(card.effects)) {
    card.effects.forEach((effect, index) => errors.push(...validateEffect(effect, `effects[${index}]`)));
  }
  if (card.conditions !== undefined && !Array.isArray(card.conditions)) errors.push('conditions는 배열이어야 합니다.');
  if (Array.isArray(card.conditions)) {
    card.conditions.forEach((condition, index) => errors.push(...validateCondition(condition, `conditions[${index}]`)));
  }
  if (card.admissionConditions !== undefined && !Array.isArray(card.admissionConditions)) errors.push('admissionConditions는 배열이어야 합니다.');
  if (Array.isArray(card.admissionConditions)) {
    card.admissionConditions.forEach((condition, index) => errors.push(...validateCondition(condition, `admissionConditions[${index}]`)));
  }
  if (card.additionalCosts !== undefined && !Array.isArray(card.additionalCosts)) errors.push('additionalCosts는 배열이어야 합니다.');
  if (Array.isArray(card.additionalCosts)) {
    card.additionalCosts.forEach((cost, index) => errors.push(...validateAdditionalCost(cost, `additionalCosts[${index}]`)));
  }
  if (card.auras !== undefined && !Array.isArray(card.auras)) errors.push('auras는 배열이어야 합니다.');
  if (Array.isArray(card.auras)) {
    if (card.type !== 'unit') errors.push('auras는 하수인 카드에만 사용할 수 있습니다.');
    card.auras.forEach((aura, index) => errors.push(...validateAura(aura, `auras[${index}]`)));
  }
  if (card.costModifiers !== undefined && !Array.isArray(card.costModifiers)) errors.push('costModifiers는 배열이어야 합니다.');
  if (Array.isArray(card.costModifiers)) {
    if (!['unit', 'equipment'].includes(card.type)) errors.push('costModifiers는 하수인 또는 장비 카드에만 사용할 수 있습니다.');
    card.costModifiers.forEach((modifier, index) => errors.push(...validateCostModifier(modifier, `costModifiers[${index}]`)));
  }
  return errors;
}

export function validateData(data) {
  if (!data.settings || typeof data.settings !== 'object') throw new Error('settings 구조가 올바르지 않습니다.');
  if (!Array.isArray(data.cards)) throw new Error('cards는 배열이어야 합니다.');
  if (!Array.isArray(data.heroes)) throw new Error('heroes는 배열이어야 합니다.');
  if (!Array.isArray(data.decks)) throw new Error('decks는 배열이어야 합니다.');
  const legacyEngineRules = Number(data.engineRulesVersion || 2) < 2;
  const positiveSettings = legacyEngineRules
    ? ['boardSlots', 'minDeckSize', 'maxDeckSize', 'maxCopies', 'uniqueCopies', 'maxKeystoneCards', 'maxLeadCards', 'maxEventsPerAction']
    : ['boardSlots', 'minDeckSize', 'maxDeckSize', 'maxCopies', 'uniqueCopies', 'maxKeystoneCards', 'maxLeadCards', 'maxLinksPerUnit', 'maxEquipmentPerUnit', 'maxEventsPerAction'];
  for (const field of positiveSettings) {
    if (!Number.isInteger(data.settings[field]) || data.settings[field] < 1) {
      throw new Error(`settings.${field}는 1 이상의 정수여야 합니다.`);
    }
  }
  if (legacyEngineRules) {
    if (data.settings.minDeckSize > data.settings.maxDeckSize) throw new Error('settings.minDeckSize는 maxDeckSize보다 클 수 없습니다.');
  } else {
    if (data.settings.minDeckSize !== 30 || data.settings.maxDeckSize !== 30) throw new Error('기본 대전 덱 크기는 정확히 30장이어야 합니다.');
    if (typeof data.settings.allowExileRecovery !== 'boolean') throw new Error('settings.allowExileRecovery는 boolean이어야 합니다.');
  }
  if (!Number.isInteger(data.settings.turnTimeSeconds) || data.settings.turnTimeSeconds < 0 || data.settings.turnTimeSeconds > 600) {
    throw new Error('settings.turnTimeSeconds는 0~600 사이의 정수여야 합니다.');
  }
  if (!Number.isInteger(data.settings.maxMatchTurns) || data.settings.maxMatchTurns < 0 || data.settings.maxMatchTurns > 10000) {
    throw new Error('settings.maxMatchTurns는 0~10000 사이의 정수여야 합니다. 0은 제한 없음입니다.');
  }
  if (!['none', 'manaToken', 'heroPowerDiscount', 'maxManaAdjustment'].includes(data.settings.secondPlayerBonus)) {
    throw new Error('settings.secondPlayerBonus는 none, manaToken, heroPowerDiscount, maxManaAdjustment 중 하나여야 합니다.');
  }
  if (!data.settings.presentationDelays || typeof data.settings.presentationDelays !== 'object') {
    throw new Error('settings.presentationDelays 구조가 올바르지 않습니다.');
  }
  for (const field of ['turn', 'card', 'effect', 'damage', 'attack', 'death', 'aiThink', 'aiStep']) {
    const value = data.settings.presentationDelays[field];
    if (!Number.isInteger(value) || value < 0 || value > 10000) {
      throw new Error(`settings.presentationDelays.${field}는 0~10000 사이의 정수여야 합니다.`);
    }
  }

  const ids = new Set();
  for (const card of data.cards) {
    const errors = validateCard(card);
    if (errors.length) throw new Error(`${card?.id || '알 수 없는 카드'}: ${errors.join(' ')}`);
    if (ids.has(card.id)) throw new Error(`중복 카드 ID: ${card.id}`);
    ids.add(card.id);
  }
  const validateConditionReferences = (conditions, label) => {
    for (const [index, condition] of (conditions || []).entries()) {
      if (condition.filter?.cardId && !ids.has(condition.filter.cardId)) {
        throw new Error(`${label}[${index}].filter가 존재하지 않는 카드 ${condition.filter.cardId}을(를) 참조합니다.`);
      }
      if (condition.cardId && !ids.has(condition.cardId)) {
        throw new Error(`${label}[${index}].cardId가 존재하지 않는 카드 ${condition.cardId}을(를) 참조합니다.`);
      }
    }
  };
  for (const card of data.cards) {
    for (const [index, effect] of (card.effects || []).entries()) {
      const referencedCardIds = effect.type === 'searchCard'
        ? (Array.isArray(effect.cardIds) ? effect.cardIds : [effect.cardId])
        : (['summon', 'createCard', 'createCardIfTargetSurvives', 'consumeHandCard', 'consumeHandCardsForDamage'].includes(effect.type)
          ? [effect.cardId]
          : effect.type === 'consumeHandFuelForDamage'
            ? (effect.cardIds || [])
            : effect.type === 'transformZoneCards' ? [effect.toCardId] : []);
      if (effect.type === 'searchCard' && effect.filter?.cardId && !ids.has(effect.filter.cardId)) {
        throw new Error(`${card.name}: effects[${index}].filter가 존재하지 않는 카드 ${effect.filter.cardId}을(를) 참조합니다.`);
      }
      for (const referencedCardId of referencedCardIds.filter(Boolean)) {
        if (!ids.has(referencedCardId)) {
          throw new Error(`${card.name}: effects[${index}]가 존재하지 않는 카드 ${referencedCardId}을(를) 참조합니다.`);
        }
      }
      if (effect.type === 'summon' && data.cards.find(candidate => candidate.id === effect.cardId)?.type !== 'unit') {
        throw new Error(`${card.name}: effects[${index}].summon은 하수인 카드만 참조할 수 있습니다.`);
      }
      if (!legacyEngineRules && effect.type === 'moveCard'
          && ['chosenFriendlyExileCard', 'randomFriendlyExileCard'].includes(effect.target)
          && effect.allowExileRecovery !== true) {
        throw new Error(`${card.name}: effects[${index}]의 유폐 공간 회수에는 allowExileRecovery: true가 필요합니다.`);
      }
    }
    validateConditionReferences(card.conditions, `${card.name}: conditions`);
    validateConditionReferences(card.admissionConditions, `${card.name}: admissionConditions`);
    for (const [index, effect] of (card.effects || []).entries()) {
      validateConditionReferences(effect.conditions, `${card.name}: effects[${index}].conditions`);
    }
    for (const [index, aura] of (card.auras || []).entries()) {
      if (aura.filter?.cardId && !ids.has(aura.filter.cardId)) {
        throw new Error(`${card.name}: auras[${index}].filter가 존재하지 않는 카드 ${aura.filter.cardId}을(를) 참조합니다.`);
      }
      validateConditionReferences(aura.conditions, `${card.name}: auras[${index}].conditions`);
    }
    for (const [index, modifier] of (card.costModifiers || []).entries()) {
      if (modifier.filter?.cardId && !ids.has(modifier.filter.cardId)) {
        throw new Error(`${card.name}: costModifiers[${index}].filter가 존재하지 않는 카드 ${modifier.filter.cardId}을(를) 참조합니다.`);
      }
    }
  }
  assertNoAttackCopyAuraCycles(data.cards);

  const validatePower = (power, label) => {
    if (!power || typeof power !== 'object') throw new Error(`${label}: 영웅 능력 구조가 올바르지 않습니다.`);
    if (!power.name || typeof power.name !== 'string') throw new Error(`${label}: 영웅 능력 name 오류`);
    if (!Number.isInteger(power.cost) || power.cost < 0) throw new Error(`${label}: 영웅 능력 cost 오류`);
    if (!Array.isArray(power.effects)) throw new Error(`${label}: 영웅 능력 effects는 배열이어야 합니다.`);
    const powerErrors = [];
    power.effects.forEach((effect, index) => powerErrors.push(...validateEffect(effect, `power.effects[${index}]`)));
    if (power.conditions !== undefined && !Array.isArray(power.conditions)) powerErrors.push('power.conditions는 배열이어야 합니다.');
    if (Array.isArray(power.conditions)) power.conditions.forEach((condition, index) => powerErrors.push(...validateCondition(condition, `power.conditions[${index}]`)));
    if (power.additionalCosts !== undefined && !Array.isArray(power.additionalCosts)) powerErrors.push('power.additionalCosts는 배열이어야 합니다.');
    if (Array.isArray(power.additionalCosts)) power.additionalCosts.forEach((cost, index) => powerErrors.push(...validateAdditionalCost(cost, `power.additionalCosts[${index}]`)));
    if (powerErrors.length) throw new Error(`${label}: ${powerErrors.join(' ')}`);
    validateConditionReferences(power.conditions, `${label}: power.conditions`);
    for (const [index, effect] of power.effects.entries()) {
      validateConditionReferences(effect.conditions, `${label}: power.effects[${index}].conditions`);
      const referencedCardIds = effect.type === 'searchCard'
        ? (Array.isArray(effect.cardIds) ? effect.cardIds : [effect.cardId])
        : (['summon', 'createCard'].includes(effect.type) ? [effect.cardId] : []);
      if (effect.type === 'searchCard' && effect.filter?.cardId && !ids.has(effect.filter.cardId)) {
        throw new Error(`${label}: power.effects[${index}].filter가 존재하지 않는 카드 ${effect.filter.cardId}을(를) 참조합니다.`);
      }
      for (const referencedCardId of referencedCardIds.filter(Boolean)) {
        if (!ids.has(referencedCardId)) {
          throw new Error(`${label}: power.effects[${index}]가 존재하지 않는 카드 ${referencedCardId}을(를) 참조합니다.`);
        }
      }
      if (effect.type === 'summon' && data.cards.find(candidate => candidate.id === effect.cardId)?.type !== 'unit') {
        throw new Error(`${label}: power.effects[${index}].summon은 하수인 카드만 참조할 수 있습니다.`);
      }
      if (!legacyEngineRules && effect.type === 'moveCard'
          && ['chosenFriendlyExileCard', 'randomFriendlyExileCard'].includes(effect.target)
          && effect.allowExileRecovery !== true) {
        throw new Error(`${label}: power.effects[${index}]의 유폐 공간 회수에는 allowExileRecovery: true가 필요합니다.`);
      }
    }
  };

  const heroIds = new Set();
  for (const hero of data.heroes) {
    if (!hero || !hero.id || typeof hero.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(hero.id)) throw new Error('영웅 id 구조가 올바르지 않습니다.');
    if (heroIds.has(hero.id)) throw new Error(`중복 영웅 ID: ${hero.id}`);
    heroIds.add(hero.id);
    if (!hero.name || typeof hero.name !== 'string') throw new Error(`${hero.id}: 영웅 name 오류`);
    if (!Number.isInteger(hero.maxHealth) || hero.maxHealth < 1) throw new Error(`${hero.name}: 영웅 maxHealth 오류`);
    if (!SUPPORTED_FACTIONS.has(hero.faction) || hero.faction === 'system') throw new Error(`${hero.name}: 영웅 faction 오류`);
    if (hero.allowedFactions !== undefined) throw new Error(`${hero.name}: allowedFactions는 v0.51.0부터 사용하지 않습니다.`);
    validatePower(hero.power, hero.name);
  }

  const deckIds = new Set();
  for (const deck of data.decks) {
    if (!deck.id || typeof deck.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(deck.id) || !deck.name || typeof deck.name !== 'string' || !Array.isArray(deck.cards)) throw new Error('덱 구조가 올바르지 않습니다.');
    if (deckIds.has(deck.id)) throw new Error(`중복 덱 ID: ${deck.id}`);
    deckIds.add(deck.id);
    if ((!SUPPORTED_FACTIONS.has(deck.faction) || deck.faction === 'system') && !legacyEngineRules) throw new Error(`${deck.name}: 덱 faction 오류`);
    if (!deck.heroId || typeof deck.heroId !== 'string' || !heroIds.has(deck.heroId)) throw new Error(`${deck.name}: 선택 영웅 heroId 오류`);
    if (deck.defaultHeroId !== undefined || deck.allowedHeroIds !== undefined || deck.allowedFactionIds !== undefined) {
      throw new Error(`${deck.name}: 구형 영웅 허용 목록 필드는 v0.51.0부터 사용할 수 없습니다.`);
    }
    if (deck.archetypeTags !== undefined && (!Array.isArray(deck.archetypeTags) || deck.archetypeTags.some(tag => typeof tag !== 'string' || !tag))) {
      throw new Error(`${deck.name}: archetypeTags는 비어 있지 않은 문자열 배열이어야 합니다.`);
    }
    if (deck.official !== undefined && typeof deck.official !== 'boolean') throw new Error(`${deck.name}: official은 boolean이어야 합니다.`);
    if (deck.sourceRecipeId !== undefined && (typeof deck.sourceRecipeId !== 'string' || !deck.sourceRecipeId)) throw new Error(`${deck.name}: sourceRecipeId 구조가 올바르지 않습니다.`);
    if (deck.recoveryCards !== undefined) {
      if (!Array.isArray(deck.recoveryCards)) throw new Error(`${deck.name}: recoveryCards는 배열이어야 합니다.`);
      for (const row of deck.recoveryCards) {
        if (!row || typeof row.cardId !== 'string' || !Number.isInteger(row.count) || row.count < 1 || typeof row.reason !== 'string') {
          throw new Error(`${deck.name}: recoveryCards 행 구조가 올바르지 않습니다.`);
        }
      }
    }
    const selectedHero = data.heroes.find(hero => hero.id === deck.heroId);
    if (!heroAllowedInDeck(selectedHero, deck)) throw new Error(`${deck.name}: ${selectedHero.name}은(는) ${deck.faction} 세력 영웅이 아닙니다.`);
    const rowIds = new Set();
    for (const row of deck.cards) {
      if (!ids.has(row.cardId)) throw new Error(`${deck.name}: 존재하지 않는 카드 ${row.cardId}`);
      if (!Number.isInteger(row.count) || row.count < 1) throw new Error(`${deck.name}: 카드 수량 오류`);
      if (rowIds.has(row.cardId)) throw new Error(`${deck.name}: 카드 ${row.cardId}가 여러 행에 중복되어 있습니다.`);
      rowIds.add(row.cardId);
    }
  }
  return true;
}

export function validateDeck(deck, data) {
  const errors = [];
  if (!deck || !Array.isArray(deck.cards)) return ['덱 구조가 올바르지 않습니다.'];
  const selectedHero = (data?.heroes || []).find(hero => hero.id === canonicalHeroId(deck?.heroId));
  if (!selectedHero) errors.push('선택한 영웅이 존재하지 않습니다.');
  else if (!heroAllowedInDeck(selectedHero, deck)) errors.push(`${selectedHero.name}: ${inferDeckFaction(deck)} 세력 덱에서 사용할 수 없는 영웅입니다.`);
  const total = deck.cards.reduce((sum, row) => sum + (Number.isInteger(row?.count) ? row.count : 0), 0);
  const legacyEngineRules = Number(data.engineRulesVersion || 2) < 2;
  const requiredSize = data.settings.minDeckSize;
  if (legacyEngineRules) {
    if (total < data.settings.minDeckSize) errors.push(`덱은 최소 ${data.settings.minDeckSize}장이어야 합니다. 현재 ${total}장입니다.`);
    if (total > data.settings.maxDeckSize) errors.push(`덱은 최대 ${data.settings.maxDeckSize}장입니다. 현재 ${total}장입니다.`);
  } else if (total !== requiredSize) errors.push(`덱은 정확히 ${requiredSize}장이어야 합니다. 현재 ${total}장입니다.`);
  const totals = new Map();
  for (const row of deck.cards) {
    if (!row || typeof row.cardId !== 'string' || !Number.isInteger(row.count) || row.count < 1) {
      errors.push('카드 수량 행의 구조가 올바르지 않습니다.');
      continue;
    }
    totals.set(row.cardId, (totals.get(row.cardId) || 0) + row.count);
  }
  let leadTotal = 0;
  for (const [cardId, count] of totals) {
    const card = data.cards.find(c => c.id === cardId);
    if (!card) { errors.push(`없는 카드: ${cardId}`); continue; }
    if (card.collectible === false) {
      errors.push(`${card.name}: 생성 전용 카드는 덱에 넣을 수 없습니다.`);
      continue;
    }
    if (!legacyEngineRules && !cardAllowedInDeck(card, deck)) {
      errors.push(`${card.name}: ${inferDeckFaction(deck)} 세력 덱에는 ${inferCardFaction(card)} 세력 카드를 넣을 수 없습니다.`);
      continue;
    }
    const limit = (card.tags || []).includes('unique') ? data.settings.uniqueCopies : data.settings.maxCopies;
    if (count > limit) errors.push(`${card.name}: 전체 합계 ${count}장입니다. 최대 ${limit}장까지 넣을 수 있습니다.`);
    if ((card.tags || []).includes('lead')) leadTotal += count;
  }
  if (leadTotal > data.settings.maxLeadCards) {
    errors.push(`주역 카드는 덱에 최대 ${data.settings.maxLeadCards}장만 넣을 수 있습니다. 현재 ${leadTotal}장입니다. 유일 제한과 별도로 계산됩니다.`);
  }
  return errors;
}
