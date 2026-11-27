import { deepClone, inferCardFaction, inferDeckFaction, inferHeroFaction, validateDeck } from './storage.js';

export const OFFICIAL_FACTIONS = Object.freeze(['empire', 'tower', 'cult', 'principia', 'neutral']);

export function identityTagForCardId(cardId = '') {
  const id = String(cardId);
  if (id.startsWith('emp-')) return 'empire';
  if (id.startsWith('suwume-')) return 'suwume';
  if (id.startsWith('seria-')) return 'seria';
  if (id.startsWith('krapadila-')) return 'krapadila';
  if (id.startsWith('hanna-')) return 'hanna';
  if (id.startsWith('tower-')) return 'tower';
  if (id.startsWith('bloodline-')) return 'bloodline';
  if (id.startsWith('principia-')) return 'principia';
  if (id.startsWith('association-')) return 'association';
  if (id.startsWith('system-')) return 'system';
  return 'neutral';
}

function addCount(record, key, amount = 1) {
  record[key] = (record[key] || 0) + amount;
}

export function auditFactionCardPool(data) {
  const errors = [];
  const warnings = [];
  const cardCounts = {};
  const identityCounts = {};
  const deckCounts = {};
  const heroCounts = {};
  const cardsById = new Map((data.cards || []).map(card => [card.id, card]));

  for (const card of data.cards || []) {
    const faction = inferCardFaction(card);
    const identity = identityTagForCardId(card.id);
    addCount(cardCounts, faction);
    addCount(identityCounts, identity);
    if (!(card.tags || []).includes(identity)) errors.push(`${card.id}: 정체성 태그 ${identity} 누락`);
    if (card.faction !== faction) errors.push(`${card.id}: 저장 세력 ${card.faction} / 판정 세력 ${faction} 불일치`);
  }

  for (const hero of data.heroes || []) {
    const faction = inferHeroFaction(hero);
    addCount(heroCounts, faction || 'invalid');
    if (!OFFICIAL_FACTIONS.includes(faction)) errors.push(`${hero.id}: 영웅 세력이 올바르지 않습니다.`);
  }

  for (const deck of data.decks || []) {
    const faction = inferDeckFaction(deck);
    addCount(deckCounts, faction);
    const deckErrors = validateDeck(deck, data);
    if (deckErrors.length) errors.push(`${deck.id}: ${deckErrors.join(' ')}`);
    for (const row of deck.cards || []) {
      const card = cardsById.get(row.cardId);
      if (!card) continue;
      const cardFaction = inferCardFaction(card);
      const legal = faction === 'neutral' ? cardFaction === 'neutral' : cardFaction === faction || cardFaction === 'neutral';
      if (!legal) errors.push(`${deck.id}: ${row.cardId}는 ${faction} 덱에서 사용할 수 없습니다.`);
    }
  }

  if ((data.cards || []).length !== 324) warnings.push(`카드 수가 기준 324장과 다릅니다: ${(data.cards || []).length}`);
  if ((data.heroes || []).length !== 10) errors.push(`공식 영웅은 10명이어야 합니다: ${(data.heroes || []).length}`);
  if ((data.decks || []).length !== 18) errors.push(`공식 덱은 18종이어야 합니다: ${(data.decks || []).length}`);

  return { errors, warnings, cardCounts, identityCounts, deckCounts, heroCounts };
}

function swapCards(cards, removals, additions) {
  const counts = new Map(cards.map(row => [row.cardId, Number(row.count) || 0]));
  for (const [cardId, count] of removals) {
    const next = (counts.get(cardId) || 0) - count;
    if (next < 0) throw new Error(`혼합 덱에서 제거할 카드가 부족합니다: ${cardId}`);
    if (next === 0) counts.delete(cardId);
    else counts.set(cardId, next);
  }
  for (const [cardId, count] of additions) counts.set(cardId, (counts.get(cardId) || 0) + count);
  return [...counts.entries()].map(([cardId, count]) => ({ cardId, count }));
}

export function createMixedArchetypeDecks(data) {
  const towerBase = deepClone(data.decks.find(deck => deck.id === 'deck-tower'));
  const cultBase = deepClone(data.decks.find(deck => deck.id === 'deck-suwume'));
  if (!towerBase || !cultBase) throw new Error('혼합 덱 기준 공식 덱을 찾을 수 없습니다.');

  const towerHybrid = {
    ...towerBase,
    id: 'diagnostic-tower-bloodline-hybrid',
    name: '진단용 연구·혈족 혼합 덱',
    official: false,
    heroId: 'hero-moses',
    archetypeTags: ['연구', '혈족', '혼합'],
    cards: swapCards(towerBase.cards,
      [['tower-warder', 2], ['tower-safety-officer', 1], ['tower-overload-release', 2], ['tower-backflow', 1]],
      [['bloodline-house-servant', 2], ['bloodline-night-stalker', 2], ['bloodline-rose-guard', 1], ['bloodline-rose-thorn', 1]]),
  };

  const cultHybrid = {
    ...cultBase,
    id: 'diagnostic-suwume-seria-hybrid',
    name: '진단용 스우메·세리아 혼합 덱',
    official: false,
    heroId: 'hero-serpentia',
    archetypeTags: ['스우메', '세리아', '혼합'],
    cards: swapCards(cultBase.cards,
      [['suwume-viper', 1], ['suwume-alchemist', 2], ['suwume-explosive-hunter', 1], ['suwume-burst', 2]],
      [['seria-threadling', 2], ['seria-stitcher', 2], ['seria-mending', 1], ['seria-mother-hatching', 1]]),
  };
  return [towerHybrid, cultHybrid];
}
