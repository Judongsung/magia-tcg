const DIRECT_REFERENCE_EFFECT_TYPES = new Set([
  'createCard',
  'summon',
  'searchCard',
  'discoverCard',
  'transformZoneCards',
]);

function normalizeText(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s+/g, ' ').trim();
}

function addReference(target, value) {
  if (Array.isArray(value)) {
    for (const entry of value) addReference(target, entry);
    return;
  }
  const id = String(value || '').trim();
  if (id) target.add(id);
}

function walkEffectNode(node, references, visited) {
  if (!node || typeof node !== 'object') return;
  if (visited.has(node)) return;
  visited.add(node);

  if (DIRECT_REFERENCE_EFFECT_TYPES.has(String(node.type || ''))) {
    addReference(references, node.cardId);
    addReference(references, node.cardIds);
    addReference(references, node.toCardId);
  }

  for (const [key, value] of Object.entries(node)) {
    if (['cardId', 'cardIds'].includes(key) && DIRECT_REFERENCE_EFFECT_TYPES.has(String(node.type || ''))) continue;
    if (Array.isArray(value)) {
      for (const entry of value) walkEffectNode(entry, references, visited);
    } else if (value && typeof value === 'object') walkEffectNode(value, references, visited);
  }
}

export function referencedCardIds(card) {
  const references = new Set();
  const visited = new WeakSet();
  walkEffectNode(card?.effects, references, visited);
  walkEffectNode(card?.project, references, visited);
  return [...references].filter(id => id !== card?.id);
}

export function createCardReferenceIndex(cards = []) {
  const cardMap = new Map((cards || []).map(card => [card.id, card]));
  const outgoing = new Map();
  const incoming = new Map();

  for (const card of cards || []) {
    const ids = referencedCardIds(card).filter(id => cardMap.has(id));
    outgoing.set(card.id, ids);
    for (const id of ids) {
      if (!incoming.has(id)) incoming.set(id, []);
      incoming.get(id).push(card.id);
    }
  }

  for (const ids of incoming.values()) ids.sort();
  return { cardMap, outgoing, incoming };
}

export function createCardSearchIndex(cards = [], {
  tagLabels = {},
  factionLabel = () => '',
  typeLabels = {},
  referenceIndex = createCardReferenceIndex(cards),
} = {}) {
  const index = new Map();
  for (const card of cards || []) {
    const referencedNames = (referenceIndex.outgoing.get(card.id) || [])
      .map(id => referenceIndex.cardMap.get(id)?.name || id);
    const tagText = (card.tags || []).flatMap(tag => [tag, tagLabels[tag] || '']);
    const parts = [
      card.name,
      card.id,
      card.text,
      card.type,
      typeLabels[card.type],
      factionLabel(card),
      ...tagText,
      ...referencedNames,
    ];
    index.set(card.id, normalizeText(parts.filter(Boolean).join(' ')));
  }
  return index;
}

export function cardMatchesSearch(card, rawTerm = '', searchIndex = null) {
  const term = normalizeText(rawTerm);
  if (!term) return true;
  const haystack = searchIndex?.get?.(card?.id) || normalizeText([card?.name, card?.id, card?.text, ...(card?.tags || [])].join(' '));
  return haystack.includes(term);
}

export function cardReferenceDetails(card, referenceIndex) {
  if (!card || !referenceIndex) return { outgoing: [], incoming: [] };
  return {
    outgoing: (referenceIndex.outgoing.get(card.id) || []).map(id => referenceIndex.cardMap.get(id)).filter(Boolean),
    incoming: (referenceIndex.incoming.get(card.id) || []).map(id => referenceIndex.cardMap.get(id)).filter(Boolean),
  };
}
