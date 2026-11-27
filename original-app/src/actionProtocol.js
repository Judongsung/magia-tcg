export const ACTION_PROTOCOL_VERSION = 3;

const BOARD_KINDS = new Set(['unit', 'hero', 'slot']);
const CHOICE_CONTEXT_KIND_MAP = Object.freeze({
  chooseOne: 'choose-mode',
  discoverCard: 'discover-card',
  handFuel: 'choose-resource',
  equipmentHost: 'choose-unit',
  additionalCost: 'pay-additional-cost',
  effect: 'choose-target',
});

const SOURCE_KIND_LABELS = Object.freeze({
  card: 'card',
  unit: 'unit',
  heroPower: 'hero-power',
  hero: 'hero',
  system: 'system',
});

const ACTION_LAYOUTS = Object.freeze({
  'choose-mode': 'mode-grid',
  'discover-card': 'discover-grid',
  'choose-resource': 'resource-grid',
  'choose-slot': 'board-banner',
  'choose-card': 'zone-list',
  'choose-equipment': 'zone-list',
  'choose-unit': 'board-banner',
  'choose-board-target': 'board-banner',
  'pay-additional-cost': 'resource-grid',
  'choose-target': 'context-list',
});

export function actionSourceKey(source = null) {
  const normalized = normalizeActionSource(source);
  return [normalized.kind, normalized.owner ?? 'x', normalized.instanceId || normalized.cardId || normalized.zone || 'system'].join(':');
}

export function normalizeActionSource(source = null, choiceContext = null) {
  const raw = source || choiceContext?.source || null;
  if (!raw) return Object.freeze({ kind: 'system', owner: null, instanceId: null, cardId: null, zone: null });
  const owner = Number.isInteger(raw.owner) ? raw.owner : null;
  const instanceId = raw.instanceId ? String(raw.instanceId) : null;
  const cardId = raw.cardId ? String(raw.cardId) : null;
  let kind = 'card';
  if (raw.hero === true || raw.kind === 'heroPower' || raw.kind === 'hero-power' || String(instanceId || '').startsWith('hero-')) kind = 'hero-power';
  else if (raw.kind === 'hero') kind = 'hero';
  else if (raw.zone === 'board' || raw.zone === 'pending' || raw.attack !== undefined || raw.health !== undefined || raw.kind === 'unit') kind = 'unit';
  else if (!cardId && !instanceId) kind = 'system';
  return Object.freeze({
    kind: SOURCE_KIND_LABELS[kind] || kind,
    owner,
    instanceId,
    cardId,
    zone: raw.zone || null,
  });
}

export function inferActionRequestKind(candidates = [], metadata = {}) {
  const contextKind = metadata?.choiceContext?.kind || null;
  // Explicit choice contexts define a true modal step. The generic `effect`
  // context must not override the actual candidate shape: exile/graveyard
  // cards, board units and empty slots each need their dedicated layout.
  if (contextKind && contextKind !== 'effect' && CHOICE_CONTEXT_KIND_MAP[contextKind]) return CHOICE_CONTEXT_KIND_MAP[contextKind];
  const kinds = new Set((candidates || []).map(candidate => candidate?.kind).filter(Boolean));
  if (kinds.size === 1 && kinds.has('choice')) return 'choose-mode';
  if (kinds.size === 1 && kinds.has('slot')) return 'choose-slot';
  if (kinds.size === 1 && kinds.has('equipment')) return 'choose-equipment';
  if (kinds.size === 1 && kinds.has('card')) return 'choose-card';
  if (kinds.size > 0 && [...kinds].every(kind => BOARD_KINDS.has(kind))) return 'choose-board-target';
  if (contextKind && CHOICE_CONTEXT_KIND_MAP[contextKind]) return CHOICE_CONTEXT_KIND_MAP[contextKind];
  return 'choose-target';
}

export function actionPresentationFor(kind, candidates = []) {
  if (kind === 'choose-mode' || kind === 'discover-card' || kind === 'choose-resource' || kind === 'pay-additional-cost') return 'context-popover';
  if (kind === 'choose-card' || kind === 'choose-equipment') return 'context-list';
  if (kind === 'choose-slot' || kind === 'choose-board-target' || kind === 'choose-unit') return 'board-highlight';
  if (kind === 'choose-target') {
    const kinds = new Set((candidates || []).map(candidate => candidate?.kind).filter(Boolean));
    return kinds.size > 0 && [...kinds].every(candidateKind => BOARD_KINDS.has(candidateKind))
      ? 'board-highlight'
      : 'context-list';
  }
  return candidates.length > 4 ? 'context-list' : 'context-popover';
}

export function actionLayoutFor(kind, presentation = null, candidates = []) {
  if (ACTION_LAYOUTS[kind]) return ACTION_LAYOUTS[kind];
  if (presentation === 'board-highlight') return 'board-banner';
  if (presentation === 'context-list') return 'context-list';
  if (presentation === 'context-popover') return candidates.some(candidate => candidate?.cardId) ? 'discover-grid' : 'mode-grid';
  return 'context-list';
}

export function actionStageLabel(kind) {
  return ({
    'choose-mode': '효과 선택',
    'discover-card': '카드 선택',
    'choose-resource': '자원 선택',
    'choose-slot': '소환 위치',
    'choose-card': '카드 선택',
    'choose-equipment': '장비 선택',
    'choose-unit': '대상 선택',
    'choose-board-target': '대상 선택',
    'pay-additional-cost': '추가 비용',
    'choose-target': '대상 선택',
  })[kind] || '선택 중';
}

export function normalizeActionCandidate(candidate = {}, index = 0) {
  const entry = candidate.entry || null;
  const kind = candidate.kind || 'choice';
  const cardId = candidate.cardId || entry?.cardId || candidate.host?.cardId || null;
  const zone = candidate.zone || entry?.zone || null;
  const owner = Number.isInteger(candidate.owner) ? candidate.owner : Number.isInteger(entry?.owner) ? entry.owner : null;
  const description = String(candidate.description || '');
  return Object.freeze({
    ...candidate,
    id: String(candidate.id ?? `candidate-${index}`),
    kind,
    label: String(candidate.label || `선택 ${index + 1}`),
    description,
    cardId: cardId ? String(cardId) : null,
    zone,
    owner,
    slotIndex: Number.isInteger(candidate.slotIndex) ? candidate.slotIndex : null,
    display: Object.freeze({
      title: String(candidate.label || `선택 ${index + 1}`),
      description,
      cardId: cardId ? String(cardId) : null,
      zone,
      emphasis: kind === 'choice' ? 'primary' : kind === 'card' || kind === 'equipment' ? 'card' : 'target',
    }),
  });
}

export function createActionRequest({ id = null, candidates = [], message = '', metadata = {}, source = null, cancelable = null } = {}) {
  const safeCandidates = Array.isArray(candidates) ? candidates.map(normalizeActionCandidate) : [];
  const kind = inferActionRequestKind(safeCandidates, metadata);
  const normalizedSource = normalizeActionSource(source || metadata?.source, metadata?.choiceContext);
  const candidateKinds = [...new Set(safeCandidates.map(candidate => candidate?.kind).filter(Boolean))];
  const presentation = actionPresentationFor(kind, safeCandidates);
  const layout = actionLayoutFor(kind, presentation, safeCandidates);
  const canCancel = cancelable === null ? metadata?.cancelable !== false : cancelable !== false;
  return Object.freeze({
    protocolVersion: ACTION_PROTOCOL_VERSION,
    id: id || null,
    kind,
    stage: 'awaiting-choice',
    label: actionStageLabel(kind),
    message: String(message || ''),
    source: normalizedSource,
    sourceKey: actionSourceKey(normalizedSource),
    presentation,
    layout,
    anchorPolicy: normalizedSource.kind === 'system' ? 'center' : 'source',
    cancelable: canCancel,
    cancelScope: canCancel ? 'request' : 'none',
    candidateKinds: Object.freeze(candidateKinds),
    candidateCount: safeCandidates.length,
    candidates: Object.freeze(safeCandidates),
    metadata: metadata || {},
  });
}

export function createActionFlow({ id = null, source = null, stage = 'selected', request = null, steps = [], anchor = null } = {}) {
  const requestSource = request?.source || source;
  return {
    protocolVersion: ACTION_PROTOCOL_VERSION,
    id: id || request?.id || null,
    stage,
    kind: request?.kind || null,
    label: request?.label || null,
    source: requestSource || normalizeActionSource(null),
    sourceKey: request?.sourceKey || actionSourceKey(requestSource),
    request: request || null,
    steps: Array.isArray(steps) ? [...steps] : [],
    anchor: anchor || null,
  };
}
