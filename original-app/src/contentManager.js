import { deepClone, validateData, validateDeck, canonicalHeroId, inferDeckFaction, heroAllowedInDeck, availableHeroesForDeck } from './storage.js';

export const DECK_PACKAGE_FORMAT = 'magia-tcg-deck-package';
export const DECK_PACKAGE_VERSION = 4;

const normalizeIdBase = (value, fallback) => String(value || fallback)
  .toLowerCase()
  .replace(/[^a-z0-9-]/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-|-$/g, '') || fallback;

export function uniqueContentId(items, base, fallback = 'item') {
  const normalized = normalizeIdBase(base, fallback);
  const used = new Set((items || []).map(item => item.id));
  let candidate = normalized;
  let suffix = 2;
  while (used.has(candidate)) candidate = `${normalized}-${suffix++}`;
  return candidate;
}

export function createDeckPackage(data, deckId, { createdAt = new Date().toISOString() } = {}) {
  validateData(data);
  const deck = data.decks.find(candidate => candidate.id === deckId);
  if (!deck) throw new Error(`내보낼 덱을 찾을 수 없습니다: ${deckId}`);
  const errors = validateDeck(deck, data);
  if (errors.length) throw new Error(`덱을 저장할 수 없습니다: ${errors.join(' ')}`);
  return {
    format: DECK_PACKAGE_FORMAT,
    packageVersion: DECK_PACKAGE_VERSION,
    createdAt,
    sourceDataVersion: data.version,
    deck: deepClone(deck),
  };
}

export function importDeckPackage(data, packageData) {
  validateData(data);
  if (!packageData || packageData.format !== DECK_PACKAGE_FORMAT) throw new Error('마기의 나라 TCG 덱 파일이 아닙니다.');
  if (![1, 2, 3, DECK_PACKAGE_VERSION].includes(packageData.packageVersion)) {
    throw new Error(`지원하지 않는 덱 파일 버전입니다: ${packageData.packageVersion}`);
  }
  if (!packageData.deck || !Array.isArray(packageData.deck.cards)) throw new Error('덱 파일 구조가 올바르지 않습니다.');

  const importedDeck = deepClone(packageData.deck);
  const missingCards = [...new Set(importedDeck.cards.map(row => row.cardId))]
    .filter(cardId => !data.cards.some(card => card.id === cardId));
  if (missingCards.length) {
    throw new Error(`현재 고정 카드 풀에 없는 카드가 있습니다: ${missingCards.join(', ')}`);
  }
  const requestedHeroId = canonicalHeroId(importedDeck.heroId || importedDeck.defaultHeroId || importedDeck.hero?.id);
  if (packageData.packageVersion === DECK_PACKAGE_VERSION && requestedHeroId && !data.heroes.some(hero => hero.id === requestedHeroId)) {
    throw new Error(`현재 고정 영웅 목록에 없는 영웅이 있습니다: ${requestedHeroId}`);
  }
  importedDeck.faction = inferDeckFaction(importedDeck);
  importedDeck.heroId = requestedHeroId;
  if (importedDeck.official) importedDeck.sourceRecipeId ||= importedDeck.id;
  importedDeck.official = false;
  delete importedDeck.hero;
  delete importedDeck.defaultHeroId;
  delete importedDeck.allowedHeroIds;
  delete importedDeck.allowedFactionIds;
  if (!Array.isArray(importedDeck.archetypeTags)) importedDeck.archetypeTags = [];
  const selectedHero = data.heroes.find(hero => hero.id === importedDeck.heroId);
  if (packageData.packageVersion === DECK_PACKAGE_VERSION && selectedHero && !heroAllowedInDeck(selectedHero, importedDeck)) {
    throw new Error(`${selectedHero.name}: ${importedDeck.faction} 세력 덱에서 사용할 수 없는 영웅입니다.`);
  }
  if (!selectedHero || !heroAllowedInDeck(selectedHero, importedDeck)) importedDeck.heroId = availableHeroesForDeck(importedDeck, data)[0]?.id;
  if (!importedDeck.heroId) throw new Error('가져온 덱의 세력에 사용할 수 있는 공식 영웅이 없습니다.');

  const next = deepClone(data);
  const originalId = importedDeck.id;
  importedDeck.id = uniqueContentId(next.decks, importedDeck.id, 'deck-import');
  if (importedDeck.id !== originalId) importedDeck.name = `${importedDeck.name} 가져온 덱`;
  next.decks.push(importedDeck);
  validateData(next);
  const errors = validateDeck(importedDeck, next);
  if (errors.length) throw new Error(`가져온 덱이 유효하지 않습니다: ${errors.join(' ')}`);
  return { data: next, deckId: importedDeck.id, renamed: importedDeck.id !== originalId };
}
