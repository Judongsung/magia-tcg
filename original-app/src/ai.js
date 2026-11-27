import { isNegativeStatus } from './status.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));


const DEFAULT_STRATEGY_PROFILE = Object.freeze({
  id: 'balanced',
  label: '균형 운영',
  aggression: 0.5,
  control: 0.5,
  engine: 0.5,
  resource: 0.5,
  swarm: 0.4,
  preservation: 0.5,
  mulligan: {},
});

/**
 * 공식 덱별 전략 프로필.
 * 카드 효과를 하드코딩하는 대신 기믹의 우선순위와 멀리건 패키지만 정의한다.
 */
export const AI_STRATEGY_PROFILES = Object.freeze({
  'deck-empire': {
    id: 'empire-line', label: '전열 확장', aggression: 0.72, control: 0.42, engine: 0.48, resource: 0.25, swarm: 0.9, preservation: 0.5,
    mulligan: {
      keepIds: ['emp-recruit', 'emp-guard', 'emp-smith', 'emp-rider', 'emp-standard', 'emp-royal-summons'],
      softKeepIds: ['emp-princess-escort', 'emp-command'], coreIds: ['emp-pyeonggang'], maxKeepCost: 3,
    },
  },
  'deck-empire-arsenal': {
    id: 'empire-arsenal', label: '장비 연계', aggression: 0.78, control: 0.35, engine: 0.72, resource: 0.35, swarm: 0.45, preservation: 0.42,
    mulligan: {
      keepIds: ['emp-smith', 'emp-rider', 'emp-armorer', 'emp-supply-quartermaster', 'emp-arsenal-ledger'],
      softKeepIds: ['emp-guard', 'emp-blade', 'neutral-balanced-blade'], coreIds: ['emp-pyeonggang'], maxKeepCost: 3,
      equipmentNeedsHost: true,
    },
  },
  'deck-empire-martial': {
    id: 'empire-martial', label: '무인 연계', aggression: 0.82, control: 0.5, engine: 0.68, resource: 0.34, swarm: 0.58, preservation: 0.5,
    mulligan: {
      keepIds: ['emp-martial-disciple', 'emp-needle-adept', 'emp-iron-body-practitioner', 'emp-flowing-step-swordswoman', 'emp-incheok-fist', 'emp-stance-transition'],
      softKeepIds: ['emp-martial-instructor', 'neutral-martial-scribe'], coreIds: ['emp-martial-instructor'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['emp-martial-disciple', 'emp-flowing-step-swordswoman', 'emp-rider'], payoffs: ['emp-needle-adept', 'emp-incheok-fist', 'emp-watermoon-swordmaster', 'neutral-martial-scribe'] },
      ],
    },
  },
  'deck-haran-duel': {
    id: 'haran-solitude', label: '고독한 일기토', aggression: 0.74, control: 0.72, engine: 0.66, resource: 0.48, swarm: 0.06, preservation: 0.82,
    mulligan: {
      keepIds: ['emp-haran-hellscape', 'emp-haran-victory-road', 'emp-haran-page', 'emp-haran-escort', 'emp-single-stroke-challenge', 'neutral-tactical-pivot'],
      softKeepIds: ['emp-sheathed-momentum', 'emp-haran-retainer', 'neutral-insight', 'neutral-first-aid'], coreIds: ['emp-haran'], maxKeepCost: 3,
      equipmentNeedsHost: true,
      comboGroups: [
        { enablers: ['emp-haran-page', 'emp-haran-escort', 'emp-haran-retainer'], payoffs: ['emp-sheathed-momentum', 'emp-single-stroke-challenge', 'emp-moonlit-final-duel', 'emp-haran'] },
      ],
    },
  },
  'deck-suwume': {
    id: 'suwume-cycle', label: '중독 순환', aggression: 0.46, control: 0.62, engine: 0.82, resource: 0.58, swarm: 0.32, preservation: 0.7,
    mulligan: {
      keepIds: ['suwume-larva', 'suwume-viper', 'suwume-inoculator', 'suwume-drop', 'suwume-apostle-omen', 'suwume-divine-revelation'],
      softKeepIds: ['suwume-alchemist', 'suwume-venom-bramble'], coreIds: ['suwume-serpentia', 'suwume-god'], maxKeepCost: 3,
    },
  },
  'deck-suwume-burst': {
    id: 'suwume-burst', label: '폭독 압박', aggression: 0.84, control: 0.5, engine: 0.62, resource: 0.32, swarm: 0.35, preservation: 0.38,
    mulligan: {
      keepIds: ['suwume-larva', 'suwume-cultist', 'suwume-viper', 'suwume-inoculator', 'suwume-drop', 'suwume-spread'],
      softKeepIds: ['suwume-alchemist', 'suwume-venom-bramble', 'suwume-burst'], coreIds: ['suwume-serpentia'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['suwume-larva', 'suwume-cultist', 'suwume-inoculator', 'suwume-spread'], payoffs: ['suwume-burst', 'suwume-alchemist', 'suwume-explosive-hunter'] },
      ],
    },
  },
  'deck-seria': {
    id: 'seria-weave', label: '연결 유지', aggression: 0.34, control: 0.78, engine: 0.8, resource: 0.48, swarm: 0.7, preservation: 0.86,
    mulligan: {
      keepIds: ['seria-threadling', 'seria-stitcher', 'seria-broodkeeper', 'seria-duelist', 'seria-mother-thread'],
      softKeepIds: ['seria-silk-bastion', 'seria-mending'], coreIds: ['seria-goddess'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['seria-threadling', 'seria-duelist', 'seria-mother-thread'], payoffs: ['seria-stitcher', 'seria-broodkeeper', 'seria-mending'] },
      ],
    },
  },
  'deck-seria-duel': {
    id: 'seria-duel', label: '결투 제어', aggression: 0.58, control: 0.82, engine: 0.68, resource: 0.36, swarm: 0.45, preservation: 0.72,
    mulligan: {
      keepIds: ['seria-threadling', 'seria-knot-hunter', 'seria-duelist', 'seria-duel-web', 'seria-hunting-thread', 'seria-mother-thread'],
      softKeepIds: ['seria-cross-stitcher', 'seria-broodkeeper'], coreIds: ['seria-goddess'], maxKeepCost: 3,
    },
  },
  'deck-association': {
    id: 'association-admission', label: '입회 누적', aggression: 0.54, control: 0.48, engine: 0.86, resource: 0.68, swarm: 0.72, preservation: 0.58,
    mulligan: {
      keepIds: ['association-apprentice', 'association-clerk', 'association-examiner', 'association-recommendation', 'association-emergency-call', 'association-rapid-dispatch', 'association-chairman-call'],
      softKeepIds: ['association-initiate', 'association-training', 'association-field-order'], coreIds: ['association-sigmund'], maxKeepCost: 3,
    },
  },
  'deck-association-audit': {
    id: 'association-audit', label: '감사 제어', aggression: 0.34, control: 0.88, engine: 0.68, resource: 0.82, swarm: 0.32, preservation: 0.64,
    mulligan: {
      keepIds: ['association-apprentice', 'association-clerk', 'association-task-supervisor', 'association-rapid-dispatch', 'association-field-order', 'association-audit-notice', 'association-arakin-call'],
      softKeepIds: ['association-enforcement-officer', 'association-sanction', 'neutral-rift'], coreIds: ['association-arakin'], maxKeepCost: 3,
    },
  },
  'deck-tower': {
    id: 'tower-research', label: '주문 연구', aggression: 0.42, control: 0.72, engine: 0.9, resource: 0.86, swarm: 0.22, preservation: 0.76,
    mulligan: {
      keepIds: ['tower-apprentice', 'tower-assistant', 'tower-theorist', 'tower-spark', 'tower-analysis', 'tower-virgil-call'],
      softKeepIds: ['tower-warder', 'tower-variable-adjustment', 'tower-catalyst-stone'], coreIds: ['tower-virgil', 'tower-miriam', 'tower-moses'], maxKeepCost: 3,
    },
  },
  'deck-tower-ward': {
    id: 'tower-ward', label: '금단마도 제어', aggression: 0.24, control: 0.96, engine: 0.72, resource: 0.62, swarm: 0.25, preservation: 0.9,
    mulligan: {
      keepIds: ['tower-assistant', 'tower-warder', 'tower-theorist', 'tower-safety-officer', 'tower-spark', 'tower-ward'],
      softKeepIds: ['tower-layered-barrier-golem', 'tower-measuring-golem', 'tower-miriam-call'], coreIds: ['tower-miriam'], maxKeepCost: 4,
    },
  },
  'deck-bloodline': {
    id: 'bloodline-natalia', label: '나탈리아 엔진', aggression: 0.62, control: 0.58, engine: 1, resource: 0.62, swarm: 0.58, preservation: 0.94,
    mulligan: {
      keepIds: ['bloodline-house-servant', 'bloodline-invitation', 'bloodline-herald', 'bloodline-physician', 'bloodline-night-stalker'],
      softKeepIds: ['bloodline-rose-guard', 'bloodline-blood-oath'], coreIds: ['bloodline-natalia'], keepCore: true, maxKeepCost: 3,
    },
  },
  'deck-bloodline-hunt': {
    id: 'bloodline-hunt', label: '흡혈 속공', aggression: 0.9, control: 0.38, engine: 0.52, resource: 0.44, swarm: 0.58, preservation: 0.42,
    mulligan: {
      keepIds: ['bloodline-house-servant', 'bloodline-herald', 'bloodline-physician', 'bloodline-night-stalker', 'bloodline-tax-collector', 'bloodline-invitation', 'bloodline-hunt-muster', 'bloodline-crimson-rite'],
      softKeepIds: ['bloodline-rose-guard'], coreIds: ['bloodline-natalia'], maxKeepCost: 3,
    },
  },
  'deck-principia-automata': {
    id: 'principia-automata', label: '자동인형 양산', aggression: 0.72, control: 0.42, engine: 0.86, resource: 0.58, swarm: 1, preservation: 0.52,
    mulligan: {
      keepIds: ['principia-automaton-plan', 'principia-line-apprentice', 'principia-salvage-bot', 'principia-automaton-assembler', 'principia-parts-cache'],
      softKeepIds: ['principia-production-supervisor', 'principia-assembly-shift', 'neutral-salvage-merchant'], coreIds: ['principia-factory-director'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['principia-automaton-assembler', 'principia-assembly-shift', 'principia-mass-automata'], payoffs: ['principia-production-supervisor', 'principia-factory-director', 'principia-spare-part'] },
      ],
    },
  },
  'deck-principia-engineer-heart': {
    id: 'principia-engineer-heart', label: '엔지니어 하트 편성', aggression: 0.7, control: 0.7, engine: 0.96, resource: 0.74, swarm: 0.68, preservation: 0.94,
    mulligan: {
      keepIds: ['principia-engineer-heart-stage', 'principia-engineer-heart-neon', 'principia-engineer-heart-spark', 'principia-engineer-heart-busking', 'principia-calibration'],
      softKeepIds: ['principia-engineer-heart-anchor', 'principia-field-test', 'principia-engineer-heart-jacket'], coreIds: ['principia-engineer-heart-stage', 'principia-engineer-heart-united-star'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['principia-engineer-heart-stage', 'principia-calibration', 'principia-field-test'], payoffs: ['principia-engineer-heart-beat', 'principia-engineer-heart-code', 'principia-engineer-heart-rose', 'principia-engineer-heart-united-star', 'principia-engineer-heart-one-heart', 'principia-engineer-heart-roar'] },
      ],
    },
  },
  'deck-principia-siege': {
    id: 'principia-siege', label: '중장기계 공성', aggression: 0.38, control: 0.88, engine: 0.76, resource: 0.58, swarm: 0.22, preservation: 0.96,
    mulligan: {
      keepIds: ['principia-siege-operation', 'principia-armored-riveter', 'principia-boiler-golem', 'principia-field-welder', 'principia-heavy-plating', 'principia-overpressure-shot'],
      softKeepIds: ['principia-prototype-turret', 'principia-repair-engineer'], coreIds: ['principia-siege-colossus'], maxKeepCost: 3,
    },
  },
  'deck-principia-engineers': {
    id: 'principia-progress', label: '기술 진보', aggression: 0.54, control: 0.56, engine: 1, resource: 0.7, swarm: 0.68, preservation: 0.82,
    mulligan: {
      keepIds: ['principia-prototype-drone', 'principia-calibration', 'principia-prototype-turret', 'principia-field-test', 'principia-chief-blueprint'],
      softKeepIds: ['principia-modular-frame', 'principia-repair-engineer'], coreIds: ['principia-chief-engineer'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['principia-prototype-drone', 'principia-calibration', 'principia-prototype-turret', 'principia-field-test'], payoffs: ['principia-precision-walker', 'principia-assembly-line', 'principia-chief-engineer'] },
      ],
    },
  },
  'deck-niels-detective': {
    id: 'neutral-detective', label: '단서 수사', aggression: 0.48, control: 0.82, engine: 0.84, resource: 0.72, swarm: 0.42, preservation: 0.7,
    mulligan: {
      keepIds: ['neutral-case-board', 'neutral-street-informant', 'neutral-private-eye', 'neutral-witness-interview', 'neutral-tail-suspect'],
      softKeepIds: ['neutral-evidence-locker', 'neutral-survival-101', 'association-clerk'], coreIds: ['neutral-niels-bohr'], maxKeepCost: 3,
    },
  },
  'deck-krapadila': {
    id: 'krapadila-eternal-flame', label: '꺼지지 않는 불꽃', aggression: 0.7, control: 0.58, engine: 0.92, resource: 0.62, swarm: 0.32, preservation: 0.62,
    mulligan: {
      keepIds: ['krapadila-eternal-brazier', 'krapadila-ember-acolyte', 'krapadila-ash-keeper', 'krapadila-kindling', 'krapadila-rekindle'],
      softKeepIds: ['krapadila-flame-bearer', 'krapadila-scale-priest'], coreIds: ['krapadila-high-priest', 'krapadila-dragon-god'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['krapadila-ember-acolyte', 'krapadila-kindling', 'krapadila-rekindle', 'krapadila-undying-ember'], payoffs: ['krapadila-ash-keeper', 'krapadila-flame-eater', 'krapadila-high-priest'] },
      ],
    },
  },
  'hellfire-hanna': {
    id: 'hanna-exile', label: '환락의 윤회', aggression: 0.84, control: 0.86, engine: 0.98, resource: 0.78, swarm: 0.5, preservation: 0.68,
    mulligan: {
      keepIds: ['hanna-backstage-prison', 'hanna-backstage-double', 'hanna-backstage-runner', 'hanna-vanishing-trick', 'hanna-prison-merchant'],
      softKeepIds: ['hanna-lockpick-familiar', 'hanna-stage-door', 'neutral-tactical-pivot', 'neutral-warden'],
      coreIds: ['hanna-empty-cell-warden', 'hanna-doomed-standin', 'hanna-trickster'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['hanna-doomed-standin', 'hanna-prison-merchant', 'hanna-cell-magician'], payoffs: ['hanna-empty-cell-warden', 'hanna-stage-door', 'hanna-lockpick-familiar', 'hanna-grand-disappearance'] },
        { enablers: ['hanna-backstage-runner', 'hanna-vanishing-trick', 'hanna-trickster'], payoffs: ['neutral-mercenary', 'neutral-pursuer', 'neutral-kingless-crown'] },
      ],
    },
  },
  'hellfire-engineer-heart': {
    id: 'principia-engineer-heart', label: '일곱 번째 별', aggression: 0.76, control: 0.76, engine: 1, resource: 0.8, swarm: 0.7, preservation: 0.98,
    mulligan: {
      keepIds: ['principia-engineer-heart-stage', 'principia-engineer-heart-neon', 'principia-engineer-heart-spark', 'principia-engineer-heart-busking', 'principia-calibration', 'principia-field-test'],
      softKeepIds: ['principia-engineer-heart-anchor', 'principia-engineer-heart-jacket', 'principia-accelerator-cannon'],
      coreIds: ['principia-engineer-heart-stage', 'principia-engineer-heart-united-star', 'principia-missionary-joshua'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['principia-engineer-heart-stage', 'principia-calibration', 'principia-field-test'], payoffs: ['principia-engineer-heart-beat', 'principia-engineer-heart-code', 'principia-engineer-heart-rose', 'principia-engineer-heart-united-star'] },
        { enablers: ['principia-engineer-heart-beat', 'principia-engineer-heart-code', 'principia-engineer-heart-rose'], payoffs: ['principia-missionary-joshua', 'principia-engineer-heart-one-heart', 'principia-engineer-heart-roar'] },
      ],
    },
  },
  'hellfire-abraham': {
    id: 'hellfire-abraham', label: '잿더미의 계시', aggression: 0.52, control: 0.96, engine: 1, resource: 0.86, swarm: 0.28, preservation: 0.98,
    mulligan: {
      keepIds: ['krapadila-eternal-brazier', 'krapadila-ember-acolyte', 'krapadila-ash-keeper', 'krapadila-dragon-revelation', 'krapadila-kindling', 'krapadila-rekindle'],
      softKeepIds: ['krapadila-scale-priest', 'neutral-rupture', 'neutral-insight'], coreIds: ['krapadila-dragon-god', 'krapadila-cardinal-abraham'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['krapadila-eternal-brazier', 'krapadila-ember-acolyte', 'krapadila-kindling', 'krapadila-rekindle'], payoffs: ['krapadila-ash-womb', 'krapadila-open-brazier', 'krapadila-dragon-god', 'krapadila-cardinal-abraham'] },
      ],
    },
  },
  'deck-hanna-exile': {
    id: 'hanna-exile', label: '유폐극', aggression: 0.76, control: 0.82, engine: 0.9, resource: 0.72, swarm: 0.46, preservation: 0.56,
    mulligan: {
      keepIds: ['hanna-backstage-prison', 'hanna-backstage-runner', 'hanna-vanishing-trick', 'hanna-prison-merchant'],
      softKeepIds: ['hanna-lockpick-familiar', 'hanna-backstage-scout'], coreIds: ['hanna-trickster'], maxKeepCost: 3,
      comboGroups: [
        { enablers: ['hanna-backstage-runner', 'hanna-vanishing-trick', 'hanna-backstage-scout'], payoffs: ['hanna-trickster', 'hanna-cell-exchange', 'hanna-grand-disappearance'] },
        { enablers: ['hanna-prison-merchant', 'hanna-cell-magician', 'hanna-doomed-standin'], payoffs: ['hanna-false-bottom', 'hanna-lockpick-familiar', 'hanna-stage-door', 'hanna-empty-cell-warden'] },
      ],
    },
  },
});

const INFERRED_PROFILE_SOURCES = Object.freeze({
  empire: AI_STRATEGY_PROFILES['deck-empire'],
  equipment: AI_STRATEGY_PROFILES['deck-empire-arsenal'],
  martial: AI_STRATEGY_PROFILES['deck-empire-martial'],
  poison: AI_STRATEGY_PROFILES['deck-suwume'],
  burstPoison: AI_STRATEGY_PROFILES['deck-suwume-burst'],
  link: AI_STRATEGY_PROFILES['deck-seria'],
  duel: AI_STRATEGY_PROFILES['deck-seria-duel'],
  association: AI_STRATEGY_PROFILES['deck-association'],
  audit: AI_STRATEGY_PROFILES['deck-association-audit'],
  research: AI_STRATEGY_PROFILES['deck-tower'],
  defense: AI_STRATEGY_PROFILES['deck-tower-ward'],
  bloodline: AI_STRATEGY_PROFILES['deck-bloodline'],
  lifestealRush: AI_STRATEGY_PROFILES['deck-bloodline-hunt'],
  principia: AI_STRATEGY_PROFILES['deck-principia-engineers'],
  automata: AI_STRATEGY_PROFILES['deck-principia-automata'],
  eternalFlame: AI_STRATEGY_PROFILES['deck-krapadila'],
  exile: AI_STRATEGY_PROFILES['deck-hanna-exile'],
});

const SIGNAL_LABELS = Object.freeze({
  empire: '전열', equipment: '장비', martial: '무인 연계', poison: '중독', burstPoison: '폭독', link: '연결', duel: '결투',
  association: '입회', audit: '감사', research: '연구', defense: '방벽', bloodline: '혈족', lifestealRush: '흡혈 속공', principia: '기술 진보', automata: '자동인형', eternalFlame: '꺼지지 않는 불꽃', exile: '유폐극',
});

export function deckStrategySignals(game, playerIndex) {
  const snapshot = game?.deckSnapshots?.[playerIndex] || {};
  const rows = Array.isArray(snapshot.cards) ? snapshot.cards : [];
  const signals = Object.fromEntries(Object.keys(INFERRED_PROFILE_SOURCES).map(key => [key, 0]));
  for (const row of rows) {
    const card = game?.card?.(row.cardId);
    if (!card) continue;
    const count = Math.max(1, Number(row.count) || 1);
    const tags = new Set(card.tags || []);
    if (tags.has('empire')) signals.empire += count;
    if (card.type === 'equipment' || tags.has('equipment') || tags.has('branch-equipment')) signals.equipment += count * 1.3;
    if (tags.has('martial') || tags.has('combo') || tags.has('stance')) signals.martial += count * 1.25;
    if (tags.has('suwume') || tags.has('poison')) signals.poison += count;
    if (tags.has('explosive-poison') || (tags.has('suwume') && tags.has('tempo'))) signals.burstPoison += count * 1.2;
    if (tags.has('seria') || tags.has('link')) signals.link += count;
    if (tags.has('duel') || tags.has('duelist') || tags.has('branch-link-tempo')) signals.duel += count * 1.3;
    if (tags.has('association') || tags.has('admission')) signals.association += count;
    if (tags.has('audit') || tags.has('branch-removal') && tags.has('association')) signals.audit += count * 1.25;
    if (tags.has('tower') || tags.has('research') || tags.has('spell')) signals.research += count;
    if (tags.has('defense') || tags.has('taunt') || tags.has('shield')) signals.defense += count * 0.75;
    if (tags.has('bloodline')) signals.bloodline += count;
    if (tags.has('bloodline') && (tags.has('rush') || tags.has('lifesteal') || tags.has('midrange'))) signals.lifestealRush += count;
    if (tags.has('principia') || tags.has('progress') || tags.has('prototype') || tags.has('machine')) signals.principia += count;
    if (tags.has('automaton') || tags.has('part') || tags.has('swarm')) signals.automata += count * 1.25;
    if (tags.has('krapadila') || tags.has('eternal-flame')) signals.eternalFlame += count * 1.25;
    if (tags.has('hanna') || tags.has('exile') || tags.has('recovery')) signals.exile += count * 1.15;
  }
  return signals;
}

function inferredStrategyProfile(game, playerIndex) {
  const signals = deckStrategySignals(game, playerIndex);
  const ranked = Object.entries(signals).filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { ...DEFAULT_STRATEGY_PROFILE };
  const selected = ranked.slice(0, ranked[1]?.[1] >= ranked[0][1] * 0.42 ? 2 : 1);
  const totalWeight = selected.reduce((sum, [, weight]) => sum + weight, 0) || 1;
  const profile = { ...DEFAULT_STRATEGY_PROFILE };
  for (const field of ['aggression', 'control', 'engine', 'resource', 'swarm', 'preservation']) {
    profile[field] = selected.reduce((sum, [key, weight]) => sum + (INFERRED_PROFILE_SOURCES[key]?.[field] ?? DEFAULT_STRATEGY_PROFILE[field]) * weight, 0) / totalWeight;
  }
  profile.id = `adaptive-${selected.map(([key]) => key).join('-')}`;
  profile.label = `적응형 ${selected.map(([key]) => SIGNAL_LABELS[key]).join('·')}`;
  const snapshot = game?.deckSnapshots?.[playerIndex] || {};
  const rows = Array.isArray(snapshot.cards) ? snapshot.cards : [];
  const definitions = rows.map(row => game?.card?.(row.cardId)).filter(Boolean);
  profile.mulligan = {
    keepIds: definitions.filter(card => Number(card.cost || 0) <= 2 && (card.type === 'unit' || card.type === 'project' || (card.tags || []).some(tag => ['search', 'progress', 'prototype', 'admission'].includes(tag)))).map(card => card.id),
    softKeepIds: definitions.filter(card => Number(card.cost || 0) === 3).map(card => card.id),
    coreIds: definitions.filter(card => (card.tags || []).some(tag => ['core', 'engine'].includes(tag)) && Number(card.cost || 0) <= 5).map(card => card.id),
    maxKeepCost: profile.control > 0.8 ? 4 : 3,
    equipmentNeedsHost: selected.some(([key]) => key === 'equipment'),
  };
  return profile;
}

export function strategyProfileFor(game, playerIndex) {
  const player = game?.player?.(playerIndex);
  const deckId = player?.deckId || game?.deckSnapshots?.[playerIndex]?.id;
  const official = AI_STRATEGY_PROFILES[deckId];
  return official ? { ...DEFAULT_STRATEGY_PROFILE, ...official } : inferredStrategyProfile(game, playerIndex);
}

function currentDeckId(game, playerIndex) {
  return game?.player?.(playerIndex)?.deckId || game?.deckSnapshots?.[playerIndex]?.id || null;
}


const HELLFIRE_TRAIT_LABELS = Object.freeze({
  aggression: '공격적 전개', boardFlood: '다수 전개', directDamage: '직접 피해', equipment: '장비 집중',
  poison: '중독·폭독', link: '연결', exile: '유폐·귀환', resurrection: '무덤 재사용',
  areaRemoval: '광역 제압', project: '프로젝트 중심', machine: '기계 전술', spellControl: '주문 제어',
});

function ensureOpponentMemory(game) {
  if (!game.aiMemory || typeof game.aiMemory !== 'object') {
    game.aiMemory = {
      observations: [[], []],
      models: [null, null],
      announcedTraits: [new Set(), new Set()],
    };
  }
  for (let index = 0; index < 2; index += 1) {
    if (!Array.isArray(game.aiMemory.observations?.[index])) game.aiMemory.observations[index] = [];
    if (!(game.aiMemory.announcedTraits?.[index] instanceof Set)) game.aiMemory.announcedTraits[index] = new Set(game.aiMemory.announcedTraits?.[index] || []);
  }
  return game.aiMemory;
}

function cardTraitEvidence(card) {
  const tags = new Set(card?.tags || []);
  const traits = {
    aggression: 0, boardFlood: 0, directDamage: 0, equipment: 0, poison: 0, link: 0,
    exile: 0, resurrection: 0, areaRemoval: 0, project: 0, machine: 0, spellControl: 0,
  };
  if (tags.has('charge') || tags.has('rush') || tags.has('tempo') || tags.has('pressure') || tags.has('finisher')) traits.aggression += 1;
  if (tags.has('swarm') || tags.has('automaton') || tags.has('token') || tags.has('summon')) traits.boardFlood += 1;
  if (card?.type === 'equipment' || tags.has('equipment')) traits.equipment += 1.5;
  if (tags.has('poison') || tags.has('suwume') || tags.has('explosive-poison')) traits.poison += 1.4;
  if (tags.has('link') || tags.has('seria') || tags.has('duel')) traits.link += 1.2;
  if (tags.has('exile') || tags.has('hanna') || tags.has('temporary-exile')) traits.exile += 1.4;
  if (tags.has('recovery') || tags.has('resurrection')) traits.resurrection += 1.1;
  if (tags.has('area-removal')) traits.areaRemoval += 1.5;
  if (card?.type === 'project' || tags.has('project')) traits.project += 1.3;
  if (tags.has('machine') || tags.has('principia')) traits.machine += 1.1;
  if (card?.type === 'spell' || tags.has('research') || tags.has('forbidden-magic')) traits.spellControl += 0.45;
  const walk = effects => {
    for (const effect of effects || []) {
      if (effect.type === 'damage' && effect.target === 'enemyHero') traits.directDamage += 1.4;
      if (effect.type === 'damage' && effect.target === 'allEnemyUnits') traits.areaRemoval += 1.2;
      if (effect.type === 'summon') traits.boardFlood += 0.6;
      if (effect.type === 'moveCard' && ['hand', 'board'].includes(effect.to)) traits.resurrection += 0.6;
      if (effect.type === 'chooseOne') for (const option of effect.options || []) walk(option.effects);
    }
  };
  walk(card?.effects);
  return traits;
}

function rebuildPublicOpponentModel(game, subjectIndex) {
  const memory = ensureOpponentMemory(game);
  const traits = Object.fromEntries(Object.keys(HELLFIRE_TRAIT_LABELS).map(key => [key, 0]));
  const archetypeScores = {};
  const officialDecks = (game?.data?.decks || []).filter(deck => deck?.official === true && deck?.retiredOfficial !== true);
  const appearances = new Map();
  for (const deck of officialDecks) {
    for (const row of deck.cards || []) appearances.set(row.cardId, (appearances.get(row.cardId) || 0) + 1);
  }
  for (const observation of memory.observations[subjectIndex]) {
    const card = game.card(observation.cardId);
    if (!card) continue;
    const weight = Number(observation.weight || 0);
    const evidence = cardTraitEvidence(card);
    for (const [key, value] of Object.entries(evidence)) traits[key] += value * weight;
    for (const deck of officialDecks) {
      if (!(deck.cards || []).some(row => row.cardId === card.id)) continue;
      const rarityWeight = 1 + 2.2 / Math.max(1, appearances.get(card.id) || 1);
      archetypeScores[deck.id] = (archetypeScores[deck.id] || 0) + weight * rarityWeight;
    }
  }
  const rankedTraits = Object.entries(traits).sort((a, b) => b[1] - a[1]);
  const rankedArchetypes = Object.entries(archetypeScores).sort((a, b) => b[1] - a[1]);
  const topTrait = rankedTraits[0] || [null, 0];
  const totalTrait = rankedTraits.reduce((sum, [, value]) => sum + value, 0);
  const model = {
    traits,
    topTrait: topTrait[0],
    confidence: totalTrait > 0 ? clamp(topTrait[1] / Math.max(2.5, totalTrait * 0.48), 0, 1) : 0,
    archetypeScores,
    topArchetypeId: rankedArchetypes[0]?.[0] || null,
    observations: memory.observations[subjectIndex].length,
  };
  memory.models[subjectIndex] = model;
  return model;
}

export function observePublicCard(game, playerIndex, entry, card) {
  if (!game || !card) return null;
  const observer = game.player(1 - playerIndex);
  const observerDeck = (game.data?.decks || []).find(deck => deck.id === observer?.deckId);
  if (!observerDeck?.hellfireOpponent) return null;
  const memory = ensureOpponentMemory(game);
  const generated = Boolean(entry?.created || entry?.generatedBy || entry?.transformedFromCardId || entry?.transformedByCardId);
  const instanceId = String(entry?.instanceId || '');
  const replayedInstance = Boolean(instanceId && memory.observations[playerIndex].some(observation => observation.instanceId === instanceId));
  memory.observations[playerIndex].push({
    cardId: card.id,
    instanceId,
    weight: generated ? 0.18 : replayedInstance ? 0.12 : 1,
    generated,
    replayedInstance,
    turn: Number(game.state?.turn || 0),
  });
  const model = rebuildPublicOpponentModel(game, playerIndex);
  const trait = model.topTrait;
  const score = trait ? model.traits[trait] : 0;
  if (!trait || score < 3 || model.confidence < 0.58 || memory.announcedTraits[playerIndex].has(trait)) return null;
  memory.announcedTraits[playerIndex].add(trait);
  return `지옥불 AI가 상대의 ${HELLFIRE_TRAIT_LABELS[trait]} 전술을 간파했습니다.`;
}

export function publicOpponentModel(game, observerIndex) {
  const subjectIndex = 1 - observerIndex;
  const memory = ensureOpponentMemory(game);
  return memory.models[subjectIndex] || rebuildPublicOpponentModel(game, subjectIndex);
}

function cardHasEffect(card, type) {
  const walk = effects => (effects || []).some(effect => effect.type === type
    || (effect.type === 'chooseOne' && (effect.options || []).some(option => walk(option.effects))));
  return walk(card?.effects);
}

function openingCurveScore(cost) {
  if (cost <= 1) return 7;
  if (cost === 2) return 6.2;
  if (cost === 3) return 4.2;
  if (cost === 4) return 0.5;
  if (cost === 5) return -2.2;
  if (cost === 6) return -4;
  return -6 - Math.max(0, cost - 7) * 0.5;
}

function admissionMulliganPenalty(card) {
  let penalty = 0;
  for (const condition of card?.admissionConditions || []) {
    if (condition.type !== 'gameStat') continue;
    const min = Math.max(1, Number(condition.min) || 1);
    if (condition.stat === 'heroPowerUses') penalty += min <= 1 && Number(card.cost || 0) >= 3 ? 0 : 3.5 * min;
    else if (condition.stat === 'unitsDestroyed') penalty += 4.5 + Math.max(0, min - 1) * 2;
    else if (condition.stat === 'spellsPlayed') penalty += 3.5 + Math.max(0, min - 1) * 1.5;
    else if (condition.stat === 'cardsPlayed' || condition.stat === 'associationCardsPlayed') penalty += 2.5 + Math.max(0, min - 3) * 0.8;
    else penalty += 3;
  }
  return penalty;
}

export function scoreMulliganCard(game, playerIndex, entry, openingHand = game.player(playerIndex).hand) {
  const card = game.card(entry.cardId);
  if (!card) return -100;
  const profile = strategyProfileFor(game, playerIndex);
  const rules = profile.mulligan || {};
  const tags = new Set(card.tags || []);
  const cost = Number(card.cost || 0);
  let score = openingCurveScore(cost);

  if (card.type === 'unit' && cost <= 3) score += 1;
  if (card.type === 'project') score += 4.2 * profile.engine;
  if ((rules.keepIds || []).includes(card.id)) score += 5.5;
  if ((rules.softKeepIds || []).includes(card.id)) score += 2.5;
  if ((rules.coreIds || []).includes(card.id)) score += rules.keepCore ? 8 : (cost <= 4 ? 3.5 : -0.5);
  if (tags.has('search') || tags.has('progress') || tags.has('prototype')) score += 2.8 * profile.engine;
  if (tags.has('high-value') || tags.has('finisher')) score -= cost >= 7 ? 3.5 : 1;
  if (tags.has('admission') && cost >= 4) score -= 2;
  score -= admissionMulliganPenalty(card);

  const lowCostHosts = openingHand.some(other => {
    if (other.instanceId === entry.instanceId) return false;
    const definition = game.card(other.cardId);
    return definition?.type === 'unit' && (definition.cost || 0) <= 3;
  });
  if (card.type === 'equipment' && rules.equipmentNeedsHost) score += lowCostHosts ? 2.5 : -9.5;

  for (const group of rules.comboGroups || []) {
    const isEnabler = group.enablers.includes(card.id);
    const isPayoff = group.payoffs.includes(card.id);
    if (!isEnabler && !isPayoff) continue;
    const partners = isEnabler ? group.payoffs : group.enablers;
    if (openingHand.some(other => partners.includes(other.cardId))) score += 2.4;
    else if (isPayoff) score -= 1.8;
  }

  const same = openingHand.filter(other => other.cardId === card.id);
  const occurrence = same.findIndex(other => other.instanceId === entry.instanceId);
  const keepCopies = (tags.has('search') || tags.has('unique') || card.type === 'equipment') ? 1 : 2;
  if (occurrence >= keepCopies) score -= 6;

  const hasEarlyPlay = openingHand.some(other => (game.card(other.cardId)?.cost || 99) <= 2);
  if (!hasEarlyPlay && cost === 3) score += 1.5;
  if (cost > (rules.maxKeepCost ?? 3) && !(rules.coreIds || []).includes(card.id)) score -= 1.5;
  return score;
}

export function chooseStrategicMulligan(game, playerIndex = 1) {
  const hand = game.player(playerIndex).hand;
  return hand
    .filter(entry => scoreMulliganCard(game, playerIndex, entry, hand) < 1)
    .map(entry => entry.instanceId);
}

function strategicCardPreference(game, playerIndex, card) {
  const profile = strategyProfileFor(game, playerIndex);
  const player = game.player(playerIndex);
  const enemy = game.player(1 - playerIndex);
  const tags = new Set(card?.tags || []);
  let score = 0;
  if (tags.has('rush') || tags.has('charge') || tags.has('tempo')) score += 2.2 * profile.aggression;
  if (tags.has('taunt') || tags.has('shield') || tags.has('defense')) score += 2.1 * profile.control;
  if (tags.has('engine') || tags.has('core') || tags.has('progress') || tags.has('prototype') || tags.has('eternal-flame') || tags.has('recovery')) score += 2.5 * profile.engine;
  if (tags.has('draw') || tags.has('value') || cardHasEffect(card, 'draw') || cardHasEffect(card, 'searchCard')) score += 1.7 * profile.resource;
  if (tags.has('summon') || tags.has('token') || cardHasEffect(card, 'summon')) score += 1.5 * profile.swarm;
  if (tags.has('removal') || tags.has('exile') || cardHasEffect(card, 'exile')) score += 1.8 * profile.control;
  if (tags.has('finisher') || tags.has('high-value')) score += player.maxMana >= 7 ? 1.4 : -1.2;

  if (profile.id === 'association-audit') {
    const destroyed = Number(player.stats?.unitsDestroyed || 0);
    const heroPowerUses = Number(player.stats?.heroPowerUses || 0);
    if (destroyed === 0 && enemy.board.some(Boolean) && (tags.has('removal') || tags.has('exile') || cardHasEffect(card, 'damage'))) score += 2.2;
    if (destroyed >= 1 && card.id === 'association-enforcement-officer') score += 3.2;
    if (heroPowerUses >= 1 && ['association-task-supervisor', 'association-rapid-dispatch'].includes(card.id)) score += 1.8;
  }

  if (profile.id === 'tower-research') {
    const spellsPlayed = Number(player.stats?.spellsPlayed || 0);
    const cheapSpellInHand = player.hand.some(entry => {
      const definition = game.card(entry.cardId);
      return definition?.type === 'spell' && game.effectiveCardCost(playerIndex, entry) <= player.mana;
    });
    if (spellsPlayed === 0 && card.type === 'spell' && Number(card.cost || 0) <= 2) score += 1.7;
    if (spellsPlayed === 0 && cheapSpellInHand && ['tower-assistant', 'tower-theorist', 'tower-resonance-researcher'].includes(card.id)) score -= 1.6;
    if (['tower-catalyst-stone', 'tower-miriam'].includes(card.id) && player.hand.filter(entry => game.card(entry.cardId)?.type === 'spell').length >= 2) score += 2.4;
  }

  if (profile.id === 'principia-siege') {
    const activeProject = player.project && !player.project.completed && player.project.cardId === 'principia-siege-operation';
    const damagedMachine = player.board.some(unit => unit && unit.health < unit.maxHealth && (game.card(unit.cardId)?.tags || []).includes('machine'));
    if (activeProject && tags.has('repair')) score += damagedMachine ? 2.2 : 0.4;
    if (card.id === 'principia-siege-colossus' && player.maxMana >= 6) score += 2.4;
  }
  if (game.aiDifficulty === 'hellfire' && profile.id === 'hellfire-abraham') {
    const dragonSummoned = Number(player.stats?.unitsSummonedByCard?.['krapadila-dragon-god'] || 0) >= 1;
    const abrahamInHand = player.hand.some(entry => entry.cardId === 'krapadila-cardinal-abraham');
    const embers = player.hand.filter(entry => entry.cardId === 'krapadila-undying-ember').length;
    const model = publicOpponentModel(game, playerIndex);
    if (card.id === 'krapadila-eternal-brazier' && game.state.turn <= 4) score += 5.5;
    if (card.id === 'krapadila-dragon-revelation') {
      const dragonInHand = player.hand.some(entry => entry.cardId === 'krapadila-dragon-god');
      if (!dragonSummoned) score += dragonInHand ? -14 : 18;
      else score += abrahamInHand ? (player.hand.length <= 3 ? 5 : -2) : 20;
    }
    if (card.id === 'krapadila-dragon-god') score += abrahamInHand ? 14 : 8;
    if (card.id === 'krapadila-cardinal-abraham' && dragonSummoned) {
      const transformable = [...player.hand, ...player.deck].filter(entry => game.card(entry.cardId)?.type === 'unit').length;
      score += 18 + Math.min(12, transformable * 0.8);
    }
    if (card.id === 'krapadila-rekindle') score += Number(player.stats?.eternalFlamesCast || 0) >= 2 ? 3.2 : 0.8;
    if (card.id === 'krapadila-open-brazier') {
      const bastards = player.hand.filter(entry => entry.cardId === 'krapadila-defiled-bastard').length;
      const potential = 4 + (embers + bastards) * 3;
      score += potential >= enemy.hero.health ? 40 : enemy.board.some(unit => unit && unit.health <= 4) ? 4 : -3;
      if (player.hero.health <= 8 && embers <= 2) score -= 4;
    }
    if (['krapadila-scale-priest', 'neutral-shieldbearer', 'neutral-warden', 'neutral-field-healer'].includes(card.id)) {
      score += model.traits.aggression * 0.55 + model.traits.directDamage * 0.75;
    }
    if (['krapadila-wildfire', 'neutral-suppression-wave'].includes(card.id)) {
      score += model.traits.boardFlood * 0.65 + Math.max(0, enemy.board.filter(Boolean).length - 1) * 1.2;
    }
    if (['neutral-rupture', 'krapadila-kindling'].includes(card.id)) {
      score += model.traits.equipment * 0.35 + model.traits.machine * 0.25;
    }
  }
  return score;
}

function sequencingBonus(game, playerIndex, card, cost) {
  const player = game.player(playerIndex);
  const remaining = player.mana - cost;
  if (remaining <= 0) return 0;
  const others = player.hand.map(entry => ({ entry, card: game.card(entry.cardId), cost: game.effectiveCardCost(playerIndex, entry) }))
    .filter(item => item.card && item.card.id !== card.id && item.cost <= remaining);
  let bonus = 0;
  const tags = new Set(card.tags || []);
  const summons = card.type === 'unit' || cardHasEffect(card, 'summon');
  if (summons && others.some(item => item.card.type === 'equipment')) bonus += 1.4;
  if (summons && others.some(item => (item.card.effects || []).some(effect => effect.type === 'buff' && effect.target === 'allFriendlyUnits'))) bonus += 1.2;
  if ((tags.has('progress') || tags.has('prototype')) && others.some(item => item.card.tags?.includes('payoff'))) bonus += 2;
  if (cardHasEffect(card, 'applyStatus') && others.some(item => item.card.tags?.includes('removal') || item.card.id.includes('burst'))) bonus += 1.5;

  const profile = strategyProfileFor(game, playerIndex);
  if (profile.id === 'tower-research' && Number(player.stats?.spellsPlayed || 0) === 0) {
    const conditionalUnits = new Set(['tower-assistant', 'tower-theorist', 'tower-resonance-researcher']);
    if (card.type === 'spell' && others.some(item => conditionalUnits.has(item.card.id))) bonus += 3.2;
    if (conditionalUnits.has(card.id) && player.hand.some(entry => {
      const definition = game.card(entry.cardId);
      return definition?.type === 'spell' && game.effectiveCardCost(playerIndex, entry) <= player.mana;
    })) bonus -= 3.4;
  }
  return bonus;
}

function redundantCoreSearchPenalty(game, playerIndex, card) {
  if (!cardHasEffect(card, 'searchCard')) return 0;
  const search = (card.effects || []).find(effect => effect.type === 'searchCard');
  const ids = (Array.isArray(search?.cardIds) ? search.cardIds : [search?.cardId]).filter(Boolean);
  if (!ids.length) return 0;
  const player = game.player(playerIndex);
  const alreadyAccessible = [...player.hand, ...player.board.filter(Boolean)].some(entry => ids.includes(entry.cardId));
  return alreadyAccessible ? -6 : 0;
}

function publicAttackValues(game, playerIndex) {
  return game.player(1 - playerIndex).board
    .filter(unit => unit && unit.health > 0 && unit.attack > 0)
    .map(unit => Math.max(0, unit.attack));
}

function targetableTaunts(game, playerIndex) {
  return game.player(playerIndex).board.filter(unit => unit
    && unit.health > 0
    && (typeof game.hasActiveTaunt === 'function'
      ? game.hasActiveTaunt(unit)
      : unit.tags?.includes('taunt') && !unit.tags?.includes('stealth')));
}

/**
 * 공개된 전장만으로 상대의 다음 턴 얼굴 피해를 대략 추정한다.
 * 상대는 가능한 한 약한 공격을 도발 제거에 사용한다고 가정한다.
 * 손패, 생성 예정 카드와 숨겨진 직접 피해는 읽지 않는다.
 */
export function estimateIncomingFaceDamage(game, playerIndex) {
  const attacks = publicAttackValues(game, playerIndex).sort((a, b) => a - b);
  if (!attacks.length) return 0;

  const taunts = targetableTaunts(game, playerIndex)
    .map(unit => ({
      health: Math.max(1, unit.health),
      shield: unit.tags?.includes('shield'),
    }))
    .sort((a, b) => b.health - a.health || Number(b.shield) - Number(a.shield));
  if (!taunts.length) return attacks.reduce((sum, attack) => sum + attack, 0);

  const remaining = [...attacks];
  const consumeAttackAt = index => remaining.splice(index, 1)[0] || 0;

  for (const taunt of taunts) {
    if (taunt.shield) {
      if (!remaining.length) return 0;
      consumeAttackAt(0);
    }

    let health = taunt.health;
    while (health > 0) {
      if (!remaining.length) return 0;
      // 과잉 피해를 최소화할 수 있는 가장 약한 공격을 먼저 찾는다.
      const lethalIndex = remaining.findIndex(attack => attack >= health);
      const index = lethalIndex >= 0 ? lethalIndex : remaining.length - 1;
      health -= consumeAttackAt(index);
    }
  }

  return remaining.reduce((sum, attack) => sum + attack, 0);
}

export function assessDefensePressure(game, playerIndex) {
  const heroHealth = Math.max(0, game.player(playerIndex).hero.health);
  const incomingDamage = estimateIncomingFaceDamage(game, playerIndex);
  const buffer = heroHealth - incomingDamage;
  if (incomingDamage <= 0 || heroHealth <= 0) {
    return { heroHealth, incomingDamage, buffer, urgency: 0, lethalThreat: false };
  }

  let urgency = clamp((incomingDamage / Math.max(1, heroHealth)) * 0.45, 0, 0.5);
  if (buffer <= 0) urgency = 1;
  else if (buffer <= 2) urgency = Math.max(urgency, 0.8);
  else if (buffer <= 4) urgency = Math.max(urgency, 0.6);
  else if (buffer <= 7) urgency = Math.max(urgency, 0.4);
  else if (buffer <= 10) urgency = Math.max(urgency, 0.25);
  if (heroHealth <= 10) urgency = Math.max(urgency, 0.25);

  return {
    heroHealth,
    incomingDamage,
    buffer,
    urgency: clamp(urgency, 0, 1),
    lethalThreat: buffer <= 0,
  };
}

function cardOf(game, entity) {
  return entity?.cardId ? game.card(entity.cardId) : null;
}

export function equipmentValue(game, entry) {
  const card = cardOf(game, entry);
  if (!card?.equip) return 0;
  const grantTags = card.equip.grantTags || [];
  const attackPermissionValue = grantTags.includes('charge') ? 3.2 : grantTags.includes('rush') ? 1.8 : 0;
  return (card.equip.attack || 0) * 2.4 + (card.equip.health || 0) * 1.8 + attackPermissionValue + (card.effects?.length || 0) * 1.2;
}

export function unitValue(game, unit) {
  if (!unit) return 0;
  const card = cardOf(game, unit) || {};
  const statusPenalty = game.statusStacks(unit.statuses, 'poison') * 0.8;
  const explosivePenalty = game.statusStacks(unit.statuses, 'explosivePoison') > 0 ? 1.5 : 0;
  const coolingPenalty = game.statusStacks(unit.statuses, 'cooling') > 0 ? Math.max(1.5, unit.attack * 0.7) : 0;
  const tagValue = (unit.tags || []).reduce((score, tag) => score + ({
    taunt: 2.5,
    shield: 3.2,
    stealth: 2.4,
    lifesteal: 2.1,
    immune: 5,
    rush: 0.8,
    charge: 2,
  }[tag] || 0), 0);
  const equipment = (unit.equipment || []).reduce((sum, entry) => sum + equipmentValue(game, entry), 0);
  const links = (unit.links || []).length * 0.7;
  const readiness = game.canUnitAttack(unit) ? Math.max(0, unit.attack) * 0.55 : 0;
  const unique = card.tags?.includes('unique') ? 2 : 0;
  return Math.max(0.1,
    Math.max(0, unit.attack) * 2.05
    + Math.max(0, unit.health) * 1.25
    + Math.max(0, unit.maxHealth - unit.health) * 0.15
    + tagValue + equipment + links + readiness + unique
    - statusPenalty - explosivePenalty - coolingPenalty);
}

function effectiveDamageToTarget(game, target, amount) {
  if (!target || amount <= 0) return 0;
  if (target.kind === 'hero') return Math.min(amount, Math.max(0, game.player(target.owner).hero.health));
  const unit = target.unit;
  if (!unit || unit.health <= 0 || unit.tags?.includes('immune')) return 0;
  if (unit.tags?.includes('shield')) return 0;
  return Math.min(amount, unit.health);
}

function damageTargetScore(game, target, amount, sourceOwner, lethalMode = false) {
  if (!target) return -1000;
  const defense = assessDefensePressure(game, sourceOwner);
  if (target.kind === 'hero') {
    const health = game.player(target.owner).hero.health;
    const lethal = amount >= health;
    if (target.owner === sourceOwner) {
      if (lethal) return -100000 - amount;
      return -amount * 1.9 - Math.max(0, 10 - health) * 1.2 - defense.urgency * amount * 1.4;
    }
    const pressurePenalty = lethalMode || lethal
      ? 0
      : defense.urgency * (5 + defense.incomingDamage * 0.35);
    return lethal
      ? 100000 + amount
      : (lethalMode ? 500 : 2) + amount * 1.25 + Math.max(0, 12 - health) * 0.9 - pressurePenalty;
  }
  if (target.kind !== 'unit') return -1000;
  const unit = target.unit;
  const applied = effectiveDamageToTarget(game, target, amount);
  const shieldBreak = unit.tags?.includes('shield') ? 4.5 : 0;
  const kill = !unit.tags?.includes('shield') && !unit.tags?.includes('immune') && amount >= unit.health;
  const overkillPenalty = kill ? Math.max(0, amount - unit.health) * 0.35 : 0;
  const sourceEnemy = unit.owner !== sourceOwner;
  const direction = sourceEnemy ? 1 : -1;
  const defenseBonus = sourceEnemy && !lethalMode
    ? defense.urgency * (
      Math.max(0, unit.attack) * 1.8
      + (kill ? 4 : Math.min(1, applied / Math.max(1, unit.health)) * Math.max(0, unit.attack) * 0.9)
      + (unit.tags?.includes('lifesteal') ? 1.5 : 0)
    )
    : 0;
  return direction * (
    applied * 2.1
    + shieldBreak
    + (kill ? 8 + unitValue(game, unit) * 0.72 : 0)
    + unit.attack * 0.8
    - overkillPenalty
  ) + defenseBonus;
}

function healTargetScore(game, target, amount, sourceOwner) {
  if (!target || target.owner !== sourceOwner) return -1000;
  if (target.kind === 'hero') {
    const hero = game.player(target.owner).hero;
    const missing = Math.max(0, hero.maxHealth - hero.health);
    if (!missing) return -20;
    const applied = Math.min(amount, missing);
    const defense = assessDefensePressure(game, sourceOwner);
    const emergency = defense.urgency * (
      applied * 1.5
      + defense.incomingDamage * 0.3
      + (defense.lethalThreat ? 5 : 0)
    );
    return applied * 1.7 + Math.max(0, 12 - hero.health) * 0.8 + emergency;
  }
  if (target.kind !== 'unit') return -1000;
  const unit = target.unit;
  const missing = Math.max(0, unit.maxHealth - unit.health);
  if (!missing) return -20;
  const rescued = unit.health <= 2 && Math.min(amount, missing) > 0 ? 4 : 0;
  return Math.min(amount, missing) * 2 + unit.attack * 0.55 + rescued;
}

function buffTargetScore(game, target, effect, sourceOwner) {
  if (!target || target.kind !== 'unit' || target.owner !== sourceOwner) return -1000;
  const unit = target.unit;
  const attack = effect.attack || 0;
  const health = effect.health || 0;
  const immediate = game.canUnitAttack(unit) ? attack * 2.2 : attack * 1.35;
  const survival = health * (unit.health <= 2 ? 2.1 : 1.45);
  const poisonRisk = game.statusStacks(unit.statuses, 'poison') >= unit.health ? 4 : 0;
  return immediate + survival + unitValue(game, unit) * 0.12 - poisonRisk;
}

function poisonTargetScore(game, target, effect, sourceOwner) {
  if (!target) return -1000;
  const stacks = effect.stacks || 1;
  if (target.kind === 'hero') {
    if (target.owner === sourceOwner) return -1000;
    return 3 + stacks * 2 + Math.max(0, 10 - game.player(target.owner).hero.health) * 0.4;
  }
  if (target.kind !== 'unit') return -1000;
  const unit = target.unit;
  const existing = game.statusStacks(unit.statuses, 'poison');
  if (unit.owner === sourceOwner) {
    if (!effect.drawIfTargetAlreadyHasStatus) return -1000;
    return (existing > 0 ? 8 : 1.5) - unit.attack * 0.12 - unit.health * 0.08;
  }
  return 2 + stacks * 2.2 + unit.attack * 0.7 + unit.health * 0.35 + (existing ? 1.2 : 2.2);
}

function coolingTargetScore(game, target, effect, sourceOwner) {
  if (!target || target.kind !== 'unit' || target.owner === sourceOwner) return -1000;
  const unit = target.unit;
  const current = game.statusState(unit.statuses, 'cooling');
  const duration = Number(current?.duration || 0);
  if (duration >= Number(effect.duration || 2)) return -25;
  const readyValue = game.canUnitAttack(unit) ? 5 + Math.max(0, unit.attack) * 1.5 : Math.max(0, unit.attack) * 0.55;
  const refreshValue = duration === 1 ? 2.5 : 0;
  return 3 + readyValue + unitValue(game, unit) * 0.22 + refreshValue;
}

function cleanseTargetScore(game, target, effect, sourceOwner) {
  if (!target || target.kind !== 'unit' || target.owner !== sourceOwner) return -1000;
  if (effect.type === 'removeNegativeStatuses') {
    const harmful = Object.entries(target.unit.statuses || {})
      .filter(([statusId]) => isNegativeStatus(statusId))
      .reduce((sum, [statusId]) => sum + game.statusStacks(target.unit.statuses, statusId), 0);
    if (!harmful) return -30;
    return 5 + harmful * 2.5 + unitValue(game, target.unit) * 0.18;
  }
  const stacks = game.statusStacks(target.unit.statuses, effect.status);
  if (!stacks) return -30;
  const base = effect.status === 'explosivePoison' ? 9 : effect.status === 'poison' ? 4 : 3;
  return base + stacks * 2 + unitValue(game, target.unit) * 0.18;
}

function equipmentHostScore(game, target, definition, sourceOwner) {
  if (!target || target.kind !== 'unit' || target.owner !== sourceOwner) return -1000;
  const unit = target.unit;
  const equip = definition?.equip || definition || {};
  const attack = equip.attack || 0;
  const health = equip.health || 0;
  const grantTags = equip.grantTags || [];
  const grantsCharge = grantTags.includes('charge');
  const grantsRush = grantTags.includes('rush');
  const freshlyGrantsAttack = unit.summonedTurn === game.state.turn
    && unit.attacked !== true
    && !unit.tags.includes('charge')
    && !unit.tags.includes('rush');
  const enemyHasUnitTarget = game.player(1 - sourceOwner).board.some(candidate => candidate && candidate.health > 0 && !candidate.tags?.includes('stealth'));
  const freshAttackValue = freshlyGrantsAttack && grantsCharge
    ? Math.max(2.5, unit.attack * 1.35 + attack * 1.5)
    : freshlyGrantsAttack && grantsRush && enemyHasUnitTarget
      ? Math.max(1.4, unit.attack * 0.85 + attack)
      : 0;
  const ready = game.canUnitAttack(unit) ? attack * 2.3 : attack * 1.4;
  const replacementCost = (unit.equipment || []).reduce((sum, entry) => sum + equipmentValue(game, entry), 0);
  return ready + health * 1.6 + freshAttackValue + unit.attack * 0.35 + unit.health * 0.18 - replacementCost * 0.8;
}

function connectionTargetScore(game, target, source, sourceOwner) {
  if (!target || target.kind !== 'unit') return -1000;
  const unit = target.unit;
  if (unit.owner !== sourceOwner) return 5 + unit.attack * 1.4 + unitValue(game, unit) * 0.2;
  return 2 + unit.health * 0.8 + (unit.tags?.includes('taunt') ? 3 : 0) + unitValue(game, unit) * 0.12;
}

function graveyardTargetScore(game, target) {
  if (!target?.entry) return -1000;
  const card = game.card(target.entry.cardId);
  if (!card || card.type !== 'unit') return -1000;
  const tags = card.tags || [];
  return card.attack * 2 + card.health * 1.25 + card.cost * 0.8 + (tags.includes('unique') ? 3 : 0) + (card.effects?.length || 0) * 1.3;
}

export function scoreAutomatedTarget(game, target, metadata = {}) {
  if (target?.kind === 'choice') {
    const owner = Number.isInteger(metadata?.source?.owner) ? metadata.source.owner : game.state.active;
    const discovered = target.cardId ? game.card(target.cardId) : null;
    let score = Number(target.score || 0) + (discovered ? strategicCardPreference(game, owner, discovered) : 0);
    if (metadata?.choiceContext?.kind === 'handFuel') {
      const option = target;
      const player = game.player(owner);
      const enemy = game.player(1 - owner);
      const effect = metadata.choiceContext.effect || {};
      const total = Number(option.fuelTotal || 0);
      const damage = Number(option.damage || effect.baseAmount || 0);
      const emberUsed = Number(option.fuelCounts?.['krapadila-undying-ember'] || 0);
      const bastardUsed = Number(option.fuelCounts?.['krapadila-defiled-bastard'] || 0);
      const enemyTargets = [
        ...enemy.board.filter(unit => unit && !unit.tags?.includes('stealth')).map(unit => game.targetRefForUnit(unit)),
        game.targetRefForHero(1 - owner),
      ];
      const bestImpact = enemyTargets.length
        ? Math.max(...enemyTargets.map(candidate => damageTargetScore(game, candidate, damage, owner, false)))
        : -1000;
      const heroLethal = damage >= enemy.hero.health;
      if (heroLethal) return 100000 + damage - total * 12 - emberUsed * 0.7 - bastardUsed * 0.4;
      let resourceCost = emberUsed * 5.8 + bastardUsed * 6.8;
      if (strategyProfileFor(game, owner).id === 'hellfire-abraham') {
        const dragonSummoned = Number(player.stats?.unitsSummonedByCard?.['krapadila-dragon-god'] || 0) >= 1;
        const emberCount = player.hand.filter(entry => entry.cardId === 'krapadila-undying-ember').length;
        const bastardCount = player.hand.filter(entry => entry.cardId === 'krapadila-defiled-bastard').length;
        const fuelCount = emberCount + bastardCount;
        const remainingEmbers = emberCount - emberUsed;
        const defense = assessDefensePressure(game, owner);
        const handPressure = player.hand.length >= 9 && fuelCount >= 3 && !defense.lethalThreat;
        const fuelGlut = player.hand.length >= 8 && fuelCount >= 5 && !defense.lethalThreat;
        let pressureFuel = 0;
        if (handPressure) pressureFuel = player.hand.length >= 10 ? Math.min(2, fuelCount) : 1;
        else if (fuelGlut) pressureFuel = 1;

        // 평상시에는 용신 소환과 회복용 불씨를 아끼되, 손패가 가득 찬 경우에는
        // 연료를 직접 피해로 바꿔 빈칸을 만들고 상대 영웅을 압박한다.
        const minimumEmbers = player.hero.health <= 10 ? 1 : (!dragonSummoned ? 1 : 0);
        if (!handPressure && !fuelGlut && remainingEmbers < minimumEmbers) {
          resourceCost += (minimumEmbers - remainingEmbers) * 8;
        }
        if (!handPressure && !fuelGlut && total > 0 && bestImpact < 18 && !defense.lethalThreat) resourceCost += total * 4;

        if (pressureFuel > 0) {
          const distance = Math.abs(total - pressureFuel);
          if (total === pressureFuel) resourceCost -= 24 + Math.max(0, player.hand.length - 8) * 4;
          else if (total < pressureFuel) resourceCost += distance * 11;
          else resourceCost += distance * 7;
          // 손패 압박 해소용 사격은 0장 선택보다 확실히 우선하지만 전 연료 투하는 피한다.
          if (total === 0) resourceCost += 18;
        }
      }
      return bestImpact - resourceCost - Math.max(0, damage - 4) * 0.08;
    }
    if (game.aiDifficulty === 'hellfire' && strategyProfileFor(game, owner).id === 'hellfire-abraham') {
      const sourceCardId = metadata?.source?.cardId;
      const optionId = target.option?.id;
      const player = game.player(owner);
      const enemy = game.player(1 - owner);
      const embers = player.hand.filter(entry => entry.cardId === 'krapadila-undying-ember').length;
      const defense = assessDefensePressure(game, owner);
      if (sourceCardId === 'krapadila-undying-ember') {
        if (optionId === 'offering') {
          const missing = Math.max(0, player.hero.maxHealth - player.hero.health);
          score += missing >= 2 ? 2.5 : -8;
          if (defense.lethalThreat || player.hero.health <= 7) score += 14;
        }
        if (optionId === 'ignite') {
          score += enemy.board.some(Boolean) ? 3.5 : -12;
          if (defense.lethalThreat && player.hero.health <= 5) score -= 7;
        }
      }
      if (sourceCardId === 'krapadila-ash-womb') {
        const optionEmbers = optionId === 'three-embers' ? 3 : optionId === 'two-embers' ? 2 : 1;
        const boardPressure = enemy.board.filter(Boolean).length;
        score += optionEmbers * 1.2 + boardPressure * (optionEmbers >= 2 ? 0.7 : 0.2);
        if (optionEmbers === 3 && (boardPressure >= 1 || defense.urgency > 0.45)) score += 4.5;
        if (embers - optionEmbers <= 0 && player.hero.health <= 8) score -= 2.5;
      }
      if (sourceCardId === 'krapadila-defiled-bastard') {
        if (optionId === 'feed-ember') score += embers >= 2 ? 3.4 : player.hero.health <= 8 ? -3 : 0.8;
        if (optionId === 'keep-ember' && embers === 1 && player.hero.health <= 8) score += 4;
      }
    }
    return score;
  }
  const source = metadata.source || {};
  const sourceOwner = Number.isInteger(source.owner) ? source.owner : game.state.active;
  const choice = metadata.choiceContext || {};
  const effect = choice.effect || choice.cost || choice.definition || {};
  const kind = choice.kind || 'generic';

  if (kind === 'equipmentHost') return equipmentHostScore(game, target, choice.card || choice.definition, sourceOwner);
  if (kind === 'additionalCost') {
    if (target.kind !== 'unit') return 0;
    // 비용은 가치가 낮고 이미 위험한 아군을 우선 소비한다.
    const poisonDanger = game.statusStacks(target.unit.statuses, 'poison') >= target.unit.health ? 4 : 0;
    return -unitValue(game, target.unit) + poisonDanger;
  }
  if (kind === 'summonPlacement' && target.kind === 'slot') {
    const summonOwner = Number.isInteger(target.owner) ? target.owner : sourceOwner;
    const card = game.card(choice.cardId || effect.cardId);
    const board = game.player(summonOwner)?.board || [];
    const enemyBoard = game.player(1 - summonOwner)?.board || [];
    const hasSpecialPlacement = Number.isInteger(card?.engineerHeartSlot)
      || ['principia-engineer-heart-united-star', 'principia-missionary-joshua'].includes(card?.id);
    const preferred = hasSpecialPlacement && typeof game.automatedSummonSlot === 'function'
      ? game.automatedSummonSlot(summonOwner, card)
      : null;
    const { left, right } = typeof game.controllerRelativeAdjacentSlots === 'function'
      ? game.controllerRelativeAdjacentSlots(summonOwner, target.slotIndex)
      : { left: target.slotIndex - 1, right: target.slotIndex + 1 };
    const adjacentAllies = [board[left], board[right]].filter(Boolean).length;
    const facingEnemy = enemyBoard[target.slotIndex] || null;
    let score = Number.isInteger(preferred) && preferred === target.slotIndex ? 12 : 0;
    score += adjacentAllies * ((card?.tags || []).includes('taunt') ? 0.8 : 1.5);
    if (facingEnemy) score += (card?.tags || []).includes('taunt') ? 2.5 : 0.8;
    score -= Math.abs(target.slotIndex - (board.length - 1) / 2) * 0.08;
    if (target.occupiedUnitId) {
      const occupied = game.findBoardUnit(target.occupiedUnitId);
      score -= occupied ? unitValue(game, occupied) : 100;
    }
    return score;
  }

  switch (effect.type) {
    case 'branchByTargetKind': {
      const branch = (effect.branches || []).find(candidate => {
        if (candidate?.kind !== target.kind) return false;
        if (candidate.side === 'friendly' && target.owner !== sourceOwner) return false;
        if (candidate.side === 'enemy' && target.owner === sourceOwner) return false;
        return true;
      });
      if (!branch) return -1000;
      return (branch.effects || []).reduce((score, nested) => {
        if (nested.type === 'damage') return score + damageTargetScore(game, target, nested.amount || 0, sourceOwner, hasImmediateLethal(game, sourceOwner));
        if (nested.type === 'heal' || nested.type === 'repair') return score + healTargetScore(game, target, nested.amount || 0, sourceOwner);
        if (nested.type === 'createCard') return score + (nested.amount || 1) * (nested.zone === 'hand' ? 4 : 2);
        if (nested.type === 'consumeSourceCard') return score - 3.5;
        return score;
      }, 0);
    }
    case 'damage': return damageTargetScore(game, target, effect.amount || 0, sourceOwner, hasImmediateLethal(game, sourceOwner));
    case 'damageFromStatus': {
      const amount = game.statusStacks(game.statusContainer(target), effect.status) * (effect.multiplier || 1);
      return damageTargetScore(game, target, amount, sourceOwner, hasImmediateLethal(game, sourceOwner));
    }
    case 'consumeHandCardsForDamage': {
      const consumed = game.player(sourceOwner).hand.filter(entry => entry.cardId === effect.cardId).length;
      const amount = Number(effect.baseAmount || 0) + consumed * Number(effect.perCard || 0);
      return damageTargetScore(game, target, amount, sourceOwner, hasImmediateLethal(game, sourceOwner));
    }
    case 'consumeHandFuelForDamage': {
      const amount = Number(effect.resolvedAmount ?? effect.baseAmount ?? 0);
      let score = damageTargetScore(game, target, amount, sourceOwner, hasImmediateLethal(game, sourceOwner));
      const profile = strategyProfileFor(game, sourceOwner);
      if (profile.id === 'hellfire-abraham' && source.cardId === 'krapadila-open-brazier' && target.kind === 'hero' && target.owner !== sourceOwner) {
        const player = game.player(sourceOwner);
        const defense = assessDefensePressure(game, sourceOwner);
        const fuelCount = player.hand.filter(entry => ['krapadila-undying-ember', 'krapadila-defiled-bastard'].includes(entry.cardId)).length;
        const selectedFuel = Number(effect.selectedFuelCount || 0);
        const handPressure = player.hand.length >= 9 && fuelCount >= 3 && !defense.lethalThreat;
        const fuelGlut = player.hand.length >= 8 && fuelCount >= 5 && !defense.lethalThreat;
        if ((handPressure || fuelGlut) && selectedFuel > 0) {
          score += 16 + amount * 0.7 + Math.max(0, player.hand.length - 8) * 5;
        }
      }
      return score;
    }
    case 'heal':
    case 'repair': return healTargetScore(game, target, effect.amount || 0, sourceOwner);
    case 'buff': return buffTargetScore(game, target, effect, sourceOwner);
    case 'grantTag': {
      if (target.kind !== 'unit' || target.owner !== sourceOwner) return -1000;
      if (effect.onlyIfEquipped === true && !(target.unit.equipment || []).length) return -1000;
      if (effect.tag === 'shield') return unitValue(game, target.unit) * 0.22 + 4.5;
      return unitValue(game, target.unit) * 0.14 + 2;
    }
    case 'createCardIfTargetSurvives': return target.kind === 'unit' && target.unit.health > 0 ? 4 : -2;
    case 'applyStatus': {
      if (effect.status === 'poison') return poisonTargetScore(game, target, effect, sourceOwner);
      if (effect.status === 'cooling') return coolingTargetScore(game, target, effect, sourceOwner);
      if (effect.status === 'explosivePoison' && target.kind === 'unit') {
        const poison = game.statusStacks(target.unit.statuses, 'poison');
        return poison * 4 + unitValue(game, target.unit) * 0.25;
      }
      return target.kind === 'unit' ? unitValue(game, target.unit) * (target.owner === sourceOwner ? 0.15 : 0.25) : 1;
    }
    case 'removeStatus':
    case 'removeNegativeStatuses': return cleanseTargetScore(game, target, effect, sourceOwner);
    case 'consumeStatus': return target.kind === 'unit' ? -unitValue(game, target.unit) * 0.08 + game.statusStacks(target.unit.statuses, effect.status) : 0;
    case 'extendStatus': return target.kind === 'unit' ? unitValue(game, target.unit) * 0.2 + game.statusStacks(target.unit.statuses, effect.status) * 2 : 0;
    case 'setStatusStacks': return target.kind === 'unit' ? unitValue(game, target.unit) * 0.15 : 0;
    case 'transformSelfIntoTarget': {
      if (target.kind !== 'unit') return -1000;
      const card = game.card(target.unit.cardId);
      const printedValue = Number(card?.attack || 0) * 1.7 + Number(card?.health || 0) * 1.1
        + Number(card?.cost || 0) * 0.55 + Number(card?.effects?.length || 0) * 1.2;
      return printedValue + ((card?.tags || []).includes('unique') ? 3 : 0);
    }
    case 'exile': {
      if (target.kind !== 'unit') return -1000;
      const card = game.card(target.unit.cardId);
      const permanentValue = unitValue(game, target.unit) + (card?.exileReplacement === 'destroy' ? 2 : 8);
      if (effect.temporaryExile === true) return permanentValue * 0.72 + Math.max(0, target.unit.health) * 0.4;
      return permanentValue;
    }
    case 'sacrificeUnit': return target.kind === 'unit' && target.owner === sourceOwner ? -unitValue(game, target.unit) : -1000;
    case 'destroyEquipment': return target.kind === 'equipment' ? equipmentValue(game, target.entry) + 6 : -1000;
    case 'connect': return connectionTargetScore(game, target, source, sourceOwner);
    case 'disconnect': {
      if (target.kind !== 'unit') return -1000;
      const linked = (target.unit.links || []).map(id => game.findBoardUnit(id)).filter(Boolean);
      const alliedLinks = linked.filter(unit => unit.owner === target.unit.owner).length;
      const crossLinks = linked.length - alliedLinks;
      if (target.unit.owner === sourceOwner) return crossLinks * 6 - alliedLinks * 3;
      return alliedLinks * 4 - crossLinks * 2;
    }
    case 'moveCard': {
      const deckId = currentDeckId(game, sourceOwner);
      if (effect.to === 'board') {
        let score = graveyardTargetScore(game, target);
        const returnedCard = game.card(target.entry?.cardId);
        if (deckId === 'hellfire-hanna' && returnedCard) {
          const enemyUnits = game.player(1 - sourceOwner).board.filter(unit => unit && !(unit.tags || []).includes('immune'));
          const bestEnemyValue = enemyUnits.length ? Math.max(...enemyUnits.map(unit => unitValue(game, unit))) : 0;
          const cheapVictims = enemyUnits.filter(unit => Number(game.card(unit.cardId)?.cost || 0) <= 4).length;
          if (returnedCard.id === 'hanna-doomed-standin') {
            score += enemyUnits.length ? 18 + Math.min(10, bestEnemyValue * 0.32) : -8;
          }
          if (returnedCard.id === 'hanna-trickster') score += cheapVictims * 5.5;
          if (returnedCard.id === 'hanna-empty-cell-warden') {
            const anotherReturn = game.player(sourceOwner).exile.some(entry => entry.instanceId !== target.entry?.instanceId
              && Number(game.card(entry.cardId)?.cost || 99) <= 6
              && game.card(entry.cardId)?.type === 'unit');
            score += anotherReturn ? 5 : 0;
          }
          if (source.cardId === 'hanna-empty-cell-warden' && returnedCard.id === 'hanna-doomed-standin' && enemyUnits.length) score += 10;
          if (source.cardId === 'hanna-grand-disappearance' && returnedCard.id === 'hanna-doomed-standin' && enemyUnits.length) score += 6;
        }
        return score;
      }
      if (effect.to === 'exile' && target.kind === 'unit') {
        const card = game.card(target.unit.cardId);
        if (target.owner !== sourceOwner) return unitValue(game, target.unit) + 8;
        const onExile = (card?.effects || []).some(candidate => candidate.trigger === 'onExile');
        const replayValue = (card?.effects || []).filter(candidate => ['onPlay', 'onEnter', 'onSummon'].includes(candidate.trigger)).length * 1.3;
        return (onExile ? 9 : 0) + replayValue - unitValue(game, target.unit) * 0.45;
      }
      if (effect.to === 'hand' && target.kind === 'card') {
        const card = game.card(target.entry?.cardId);
        if (!card) return -20;
        let score = (card.cost || 0) * 0.7 + (card.effects?.length || 0) * 1.5 + (card.tags?.includes('unique') ? 3 : 0) + 4;
        if (deckId === 'hellfire-hanna') {
          const enemyUnits = game.player(1 - sourceOwner).board.filter(unit => unit && !(unit.tags || []).includes('immune'));
          if (card.id === 'hanna-doomed-standin') score += enemyUnits.length ? 11 : 1;
          if (card.id === 'hanna-empty-cell-warden') {
            const strandedStandin = game.player(sourceOwner).exile.some(entry => entry.cardId === 'hanna-doomed-standin');
            score += strandedStandin ? 7 : 0;
          }
          if (card.id === 'hanna-trickster') score += enemyUnits.filter(unit => Number(game.card(unit.cardId)?.cost || 0) <= 4).length * 3;
        }
        return score;
      }
      return 1;
    }
    default:
      if (target.kind === 'unit') return target.owner === sourceOwner ? unitValue(game, target.unit) * 0.1 : unitValue(game, target.unit) * 0.2;
      if (target.kind === 'hero') return target.owner === sourceOwner ? 0 : 1;
      return 0;
  }
}

export function chooseAutomatedTarget(game, candidates, metadata = {}) {
  if (!candidates.length) return null;
  const scored = candidates.map((target, index) => ({ target, index, score: scoreAutomatedTarget(game, target, metadata) }));
  const bestScore = Math.max(...scored.map(item => item.score));
  const tied = scored.filter(item => Math.abs(item.score - bestScore) < 1e-9);
  // 자동 선택은 항상 RNG를 한 번 소비해 결정론적 리플레이 호출 수를 일정하게 유지한다.
  return tied[game.randomInt(tied.length)].target;
}

function selectorPotentialScore(game, selector, source, effect) {
  const targets = game.effectCandidates(effect, game.targetCandidates(selector, source, null), source);
  if (!targets.length) return effect?.optionalTarget ? 0 : -50;
  if (selector?.startsWith('all')) {
    return targets.reduce((sum, target) => sum + scoreAutomatedTarget(game, target, {
      source,
      choiceContext: { kind: 'effect', effect },
    }), 0);
  }
  return Math.max(...targets.map(target => scoreAutomatedTarget(game, target, {
    source,
    choiceContext: { kind: 'effect', effect },
  })));
}

function effectScore(game, effect, source) {
  const owner = source.owner;
  switch (effect.type) {
    case 'draw': return (effect.amount || 1) * 5.2;
    case 'sacrificeUnit': return selectorPotentialScore(game, effect.target, source, effect);
    case 'reduceRandomHandCost': return game.player(owner).hand.length ? Math.max(1, effect.amount || 1) * 3.6 : 0;
    case 'searchCard': {
      const cardIds = (Array.isArray(effect.cardIds) ? effect.cardIds : [effect.cardId]).filter(Boolean);
      const foundEntries = (effect.fromZones || []).flatMap(zone => game.zoneEntries(owner, zone))
        .filter(entry => {
          const definition = game.card(entry.cardId);
          const idMatches = cardIds.length === 0 || cardIds.includes(entry.cardId);
          const filterMatches = !effect.filter || game.matchesCardFilter(definition, effect.filter);
          return idMatches && filterMatches;
        });
      if (!foundEntries.length) return (effect.fallbackDraw || 0) * 5.2;
      const cards = foundEntries.map(entry => game.card(entry.cardId)).filter(Boolean);
      const card = cards.sort((a, b) => (b.cost || 0) - (a.cost || 0))[0];
      if (effect.to === 'board' && card?.type === 'unit') {
        const boardFull = typeof game.boardSummonCapacity === 'function'
          ? game.boardSummonCapacity(owner) <= 0
          : !game.player(owner).board.includes(null);
        if (boardFull && effect.replaceIfBoardFull !== true) return (effect.fallbackDraw || 0) * 5.2;
        const transformedAttack = Number.isInteger(effect.summonTransform?.baseAttack) ? effect.summonTransform.baseAttack : card.attack;
        const transformedHealth = Number.isInteger(effect.summonTransform?.baseHealth) ? effect.summonTransform.baseHealth : card.health;
        const transformedTags = new Set([...(card.tags || []), ...(effect.summonTransform?.grantTags || [])]);
        return transformedAttack * 1.7 + transformedHealth * 1.1 + card.cost * 0.6 + 4
          + (transformedTags.has('charge') ? 3.2 : transformedTags.has('rush') ? 1.4 : 0)
          - (boardFull ? 2.5 : 0);
      }
      const averageCost = cards.reduce((sum, candidate) => sum + (candidate.cost || 0), 0) / Math.max(1, cards.length);
      return 7.5 + averageCost * 0.35;
    }
    case 'gainMana': return (effect.amount || 0) * 3.8;
    case 'summon': {
      const card = game.card(effect.cardId);
      if (!card) return -20;
      const summonOwner = effect.side === 'enemy' ? 1 - owner : owner;
      const freeSlots = game.player(summonOwner).board.filter(slot => !slot).length;
      const count = Math.min(effect.amount || 1, freeSlots);
      const bodyValue = card.attack * 1.7 + card.health * 1.1 + card.cost * 0.5 + (card.effects?.length || 0);
      if (effect.side !== 'enemy') return count * bodyValue;
      const returningSoon = game.player(summonOwner).exile.filter(entry => entry?.temporaryExile).length;
      const clogValue = count * 1.25 + Math.min(count, returningSoon) * 4.5;
      return clogValue - count * bodyValue * 0.35;
    }
    case 'createCard': return (effect.amount || 1) * (effect.zone === 'hand' ? 4 : effect.zone === 'deck' ? 2.2 : 1.2);
    case 'createCardIfTargetSurvives': return selectorPotentialScore(game, effect.target, source, effect) + (effect.amount || 1) * 2.5;
    case 'consumeHandCard': return -(effect.amount || 1) * 2.2;
    case 'consumeSourceCard': return -0.4;
    case 'transformZoneCards': {
      const player = game.player(owner);
      const zones = effect.fromZones || [];
      const count = zones.flatMap(zone => player?.[zone] || [])
        .filter(entry => game.matchesCardFilter(game.card(entry.cardId), effect.filter || {})).length;
      const destination = game.card(effect.toCardId);
      return destination ? count * Math.max(1, destination.attack * 0.5 + destination.health * 0.3) : 0;
    }
    case 'discoverCard': {
      const pool = game.discoverableCards(effect);
      if (!pool.length) return -20;
      const values = pool.map(card => game.cardDraftValue(card)).sort((a, b) => b - a);
      const offerCount = Math.max(1, Math.min(values.length, effect.offerCount || 3));
      return values.slice(0, offerCount).reduce((sum, value) => sum + value, 0) / offerCount * 0.65;
    }
    case 'directionalBlessing': return 12;
    case 'engineerHeartUnitedStar': return 18;
    case 'reviveEngineerHearts': {
      const valid = game.player(owner).graveyard.filter(entry => {
        const card = game.card(entry.cardId);
        if (!(card?.tags || []).includes('engineer-heart') || !Number.isInteger(card.engineerHeartSlot)) return false;
        const slot = game.actualSlotForControllerNumber(owner, card.engineerHeartSlot);
        return slot >= 0 && game.player(owner).board[slot] === null;
      }).length;
      return Math.min(Number(effect.amount) || 2, valid) * 8;
    }
    case 'buffAllByEngineerHeartCount': {
      const hearts = game.player(owner).board.filter(unit => (game.card(unit?.cardId)?.tags || []).includes('engineer-heart')).length;
      return hearts * 4.6;
    }
    case 'temporaryExileFacingEngineerHearts': {
      let value = 0;
      const friendly = game.player(owner).board;
      const enemy = game.player(1 - owner).board;
      for (let slot = 0; slot < friendly.length; slot += 1) {
        if (!(game.card(friendly[slot]?.cardId)?.tags || []).includes('engineer-heart') || !enemy[slot]) continue;
        value += unitValue(game, enemy[slot]) * 0.75;
      }
      return value;
    }
    case 'randomEffect': {
      const optionValues = (effect.options || []).map(option => Number.isFinite(option.aiScore)
        ? option.aiScore
        : (option.effects || []).reduce((sum, nested) => sum + effectScore(game, nested, source), 0));
      if (!optionValues.length) return -20;
      return (optionValues.reduce((sum, value) => sum + value, 0) / optionValues.length) * Math.max(1, effect.amount || 1);
    }
    case 'branchByTargetKind': return selectorPotentialScore(game, effect.target, source, effect);
    case 'chooseOne': {
      const optionValues = (effect.options || []).map(option => Number.isFinite(option.aiScore)
        ? option.aiScore
        : (option.effects || []).reduce((sum, nested) => sum + effectScore(game, nested, source), 0));
      return optionValues.length ? Math.max(...optionValues) : -20;
    }
    case 'damage':
    case 'damageFromStatus':
    case 'consumeHandCardsForDamage':
    case 'consumeHandFuelForDamage':
    case 'heal':
    case 'repair':
    case 'buff':
    case 'grantTag':
    case 'applyStatus':
    case 'removeStatus':
    case 'removeNegativeStatuses':
    case 'consumeStatus':
    case 'extendStatus':
    case 'setStatusStacks':
    case 'exile':
    case 'transformSelfIntoTarget': {
      const primary = selectorPotentialScore(game, effect.target, source, effect);
      if (!effect.secondaryTarget) return primary;
      const secondary = selectorPotentialScore(game, effect.secondaryTarget, source, effect);
      return primary + Math.max(0, secondary * 0.75);
    }
    case 'destroyEquipment':
    case 'connect':
    case 'disconnect':
    case 'moveCard': return selectorPotentialScore(game, effect.target, source, effect);
    default: return 0;
  }
}

function cardBodyScore(game, playerIndex, card, handEntry) {
  if (card.type === 'unit') {
    const tags = card.tags || [];
    const defense = assessDefensePressure(game, playerIndex);
    const defensiveValue = defense.urgency * (
      card.health * 0.15
      + (tags.includes('taunt') ? 2.5 + card.health * 0.45 : 0)
      + (tags.includes('shield') ? 2.25 + card.health * 0.18 : 0)
      + (tags.includes('lifesteal') ? 1.5 + card.attack * 0.55 : 0)
    );
    return card.attack * 1.75 + card.health * 1.15
      + (tags.includes('taunt') ? 2.3 : 0)
      + (tags.includes('shield') ? 2.8 : 0)
      + (tags.includes('lifesteal') ? 1.8 : 0)
      + (tags.includes('rush') ? 1.2 : 0)
      + (tags.includes('charge') ? 2.5 : 0)
      + defensiveValue
      + (Number.isInteger(card.engineerHeartSlot) ? 2.4 : 0);
  }
  if (card.type === 'equipment') {
    const source = game.makeCardSource(playerIndex, handEntry, card);
    const targets = game.equipmentTargetCandidates(card, source);
    const hostScore = targets.length
      ? Math.max(...targets.map(target => equipmentHostScore(game, target, card, playerIndex)))
      : -40;
    return hostScore;
  }
  if (card.type === 'project') {
    if (game.player(playerIndex).project) return -60;
    const goal = Math.max(1, Number(card.project?.goal) || 1);
    const restrictionCommitment = Number.isInteger(card.project?.boardUnitLimit)
      ? Math.max(0, 6 - card.project.boardUnitLimit) * 0.45
      : 0;
    const haranCommitment = card.project?.cardId === 'emp-haran' ? 4.8 : 0;
    return 8.5 - Math.max(0, goal - 3) * 0.35 - restrictionCommitment + haranCommitment;
  }
  return 0;
}

export function scorePlayableCard(game, playerIndex, handIndex) {
  if (!game.canPlayCard(playerIndex, handIndex)) return Number.NEGATIVE_INFINITY;
  const player = game.player(playerIndex);
  const handEntry = player.hand[handIndex];
  const card = game.card(handEntry.cardId);
  if (card.id === 'system-second-mana') {
    // 마나 결정은 단순히 '이번 턴에 마나를 1 더 쓸 수 있다'는 이유로 소모하지 않는다.
    // 현재 마나와 결정 사용 후 마나에서 가능한 행동 묶음을 각각 계산하고,
    // 보존 가치보다 큰 전술적 이득이 생길 때만 사용한다.
    const evaluatePlan = manaCapacity => {
      const originalMana = player.mana;
      player.mana = clamp(Math.max(0, Math.trunc(manaCapacity)), 0, 10);
      try {
        const options = [];
        for (let index = 0; index < player.hand.length; index += 1) {
          if (index === handIndex) continue;
          const entry = player.hand[index];
          const definition = game.card(entry.cardId);
          if (!definition || definition.id === 'system-second-mana' || !game.canPlayCard(playerIndex, index)) continue;
          const actionScore = scorePlayableCard(game, playerIndex, index);
          if (!Number.isFinite(actionScore) || actionScore <= 0) continue;
          options.push({
            key: `card:${entry.instanceId || index}`,
            kind: 'card',
            cost: Math.max(0, Math.trunc(game.effectiveCardCost(playerIndex, entry))),
            score: actionScore,
          });
        }
        if (game.canUseHeroPower(playerIndex)) {
          const actionScore = scoreHeroPower(game, playerIndex);
          if (Number.isFinite(actionScore) && actionScore > 0) {
            options.push({
              key: 'heroPower',
              kind: 'heroPower',
              cost: Math.max(0, Math.trunc(game.effectiveHeroPowerCost(playerIndex))),
              score: actionScore,
            });
          }
        }

        let plans = Array.from({ length: player.mana + 1 }, () => ({ value: 0, spend: 0, actions: [] }));
        for (const option of options) {
          const previous = plans.map(plan => ({ value: plan.value, spend: plan.spend, actions: [...plan.actions] }));
          const next = previous.map(plan => ({ value: plan.value, spend: plan.spend, actions: [...plan.actions] }));
          for (let spent = 0; spent <= player.mana; spent += 1) {
            const base = previous[spent];
            const total = spent + option.cost;
            if (total > player.mana) continue;
            const candidate = {
              value: base.value + option.score,
              spend: base.spend + option.cost,
              actions: [...base.actions, option],
            };
            const incumbent = next[total];
            if (candidate.value > incumbent.value + 0.0001
              || (Math.abs(candidate.value - incumbent.value) <= 0.0001 && candidate.spend > incumbent.spend)) {
              next[total] = candidate;
            }
          }
          plans = next;
        }
        return plans.reduce((best, plan) => (
          plan.value > best.value + 0.0001
          || (Math.abs(plan.value - best.value) <= 0.0001 && plan.spend > best.spend)
            ? plan
            : best
        ), plans[0]);
      } finally {
        player.mana = originalMana;
      }
    };

    const boostedMana = Math.min(10, player.mana + 1);
    if (boostedMana <= player.mana) return player.hand.length >= 10 ? 1.2 : -40;

    const currentPlan = evaluatePlan(player.mana);
    const boostedPlan = evaluatePlan(boostedMana);
    const marginalValue = boostedPlan.value - currentPlan.value;
    const marginalSpend = boostedPlan.spend - currentPlan.spend;
    const currentKeys = new Set(currentPlan.actions.map(action => action.key));
    const addedActions = boostedPlan.actions.filter(action => !currentKeys.has(action.key));
    const onlyAddsHeroPower = addedActions.length > 0 && addedActions.every(action => action.kind === 'heroPower');
    const defense = assessDefensePressure(game, playerIndex);
    const profile = strategyProfileFor(game, playerIndex);

    // 결정을 다음 턴의 곡선 도약에 남겨 두는 가치를 기본적으로 높게 본다.
    // 공격형 AI는 조금 과감하게, 자원·제어형 AI는 더 신중하게 사용한다.
    let reserveValue = 5.2 + profile.resource * 1.2 + profile.control * 0.45 - profile.aggression * 0.75;
    if (defense.lethalThreat) reserveValue -= 2.6;
    else if (defense.urgency >= 0.75) reserveValue -= 1.2;
    if (player.hand.length >= 10) reserveValue -= 4;
    else if (player.hand.length === 9) reserveValue -= 1.2;
    if (onlyAddsHeroPower) reserveValue += 2.2;

    if (marginalSpend <= 0 || addedActions.length === 0 || marginalValue < reserveValue) {
      return player.hand.length >= 10 ? 1.2 : -40;
    }

    // 결정을 먼저 사용한 뒤 계획된 행동을 이어가도록, 사용 후 최적 계획보다 살짝 높은 점수를 준다.
    return boostedPlan.value + 0.75 + (defense.lethalThreat ? 4 : 0);
  }
  const source = game.makeCardSource(playerIndex, handEntry, card);
  const cost = game.effectiveCardCost(playerIndex, handEntry);
  let score = cardBodyScore(game, playerIndex, card, handEntry);
  for (const effect of card.effects || []) {
    const triggersWhenPlayed = effect.trigger === 'onPlay'
      || (card.type === 'unit' && ['onEnter', 'onSummon'].includes(effect.trigger));
    if (!triggersWhenPlayed) continue;
    const value = effectScore(game, effect, source);
    // 하수인·장비는 부가 효과가 현재 무효여도 본체 가치가 사라지지 않는다.
    score += card.type === 'spell' ? value : Math.max(0, value);
  }
  // 조건부 카드와 고유 카드는 성공적으로 낼 수 있을 때 약간의 우선도를 가진다.
  score += (card.conditions?.length || 0) * 0.8;
  score += card.tags?.includes('unique') ? 1.2 : 0;
  // 마나 효율과 남는 마나를 함께 본다. 같은 가치면 곡선을 더 잘 쓰는 행동을 선호한다.
  score -= cost * 0.55;
  const remaining = player.mana - cost;
  score -= remaining > 0 && remaining < 2 ? 0.3 : 0;
  score += strategicCardPreference(game, playerIndex, card);
  score += sequencingBonus(game, playerIndex, card, cost);
  score += redundantCoreSearchPenalty(game, playerIndex, card);

  // 프린키피아는 완성 전에는 진보 카드를, 완성 후에는 보상 카드를 우선한다.
  const profile = strategyProfileFor(game, playerIndex);
  const deckId = currentDeckId(game, playerIndex);
  if (profile.id === 'principia-progress') {
    const technology = game.statusStacks(player.hero.statuses, 'technologyProgress');
    if ((card.tags || []).some(tag => ['progress', 'prototype'].includes(tag))) score += technology < 3 ? 1.5 : -1.5;
    if ((card.tags || []).includes('payoff')) score += technology >= 2 ? 1.5 : -1;
  }
  if (profile.id === 'principia-automata') {
    if ((card.tags || []).includes('automaton')) score += 1.1;
    if ((card.tags || []).includes('part')) score += player.board.some(Boolean) ? 0.8 : -2.4;
    if ((card.tags || []).includes('swarm')) score += player.board.filter(Boolean).length <= 2 ? 1.2 : -0.7;
  }
  if (profile.id === 'principia-engineer-heart') {
    const designated = Number(card.engineerHeartSlot);
    if (card.type === 'unit' && Number.isInteger(designated)) {
      const slot = game.actualSlotForControllerNumber(playerIndex, designated);
      // 이동 수단이 없는 카드군이므로 전용 칸이 막혔을 때 다른 칸에 멤버를 낭비하지 않는다.
      if (slot < 0 || player.board[slot] !== null) return Number.NEGATIVE_INFINITY;
      score += 5.2;
    }
    if ((card.tags || []).includes('engineer-heart')) score += 1.2;
    if (card.id === 'principia-engineer-heart-stage') score += player.project ? -20 : 8;
    if (card.id === 'principia-engineer-heart-reunion') {
      const valid = player.graveyard.filter(entry => {
        const definition = game.card(entry.cardId);
        if (!(definition?.tags || []).includes('engineer-heart') || !Number.isInteger(definition.engineerHeartSlot)) return false;
        const slot = game.actualSlotForControllerNumber(playerIndex, definition.engineerHeartSlot);
        return slot >= 0 && player.board[slot] === null;
      }).length;
      score += valid >= 2 ? Math.min(2, valid) * 2.5 : -9;
    }
    if (card.id === 'principia-engineer-heart-one-heart') {
      const hearts = player.board.filter(unit => (game.card(unit?.cardId)?.tags || []).includes('engineer-heart')).length;
      score += hearts >= 4 ? 6 : hearts === 3 ? 1 : -12;
    }
    if (card.id === 'principia-engineer-heart-roar') {
      const enemyBoard = game.player(1 - playerIndex).board;
      const facing = player.board.reduce((count, unit, slot) => count + ((game.card(unit?.cardId)?.tags || []).includes('engineer-heart') && enemyBoard[slot] ? 1 : 0), 0);
      score += facing >= 2 ? 4 : -5;
    }
    if (card.id === 'principia-missionary-joshua') {
      const formation = Number(player.stats?.engineerHeartFormation || 0);
      const activeStage = player.project?.cardId === 'principia-engineer-heart-stage';
      const projectReady = activeStage && player.project?.completed === true;
      const correctHearts = typeof game.correctEngineerHearts === 'function' ? game.correctEngineerHearts(playerIndex).length : 0;
      const emptySlots = player.board.map((unit, slot) => unit === null ? slot : -1).filter(slot => slot >= 0);
      const placementScores = typeof game.missionaryJoshuaSlotScore === 'function'
        ? emptySlots.map(slot => game.missionaryJoshuaSlotScore(playerIndex, slot)).filter(Number.isFinite)
        : [];
      const bestPlacement = placementScores.length ? Math.max(...placementScores) : -30;
      // 조슈아는 전용 칸 하나를 점유하므로, 메인 스테이지의 다섯 멤버 기록을 먼저 확보한 뒤 투입한다.
      score += projectReady || formation >= 5 ? 6 + correctHearts * 0.8 : -18;
      // 방향 축복의 고정 평가 12를 실제 좌우·정면 배치 가치로 교체한다.
      score += Math.max(-18, Math.min(24, bestPlacement - 12));
      if (deckId === 'hellfire-engineer-heart') {
        const defense = assessDefensePressure(game, playerIndex);
        if (activeStage && !projectReady && formation < 5 && !defense.lethalThreat) return Number.NEGATIVE_INFINITY;
        if (bestPlacement < 10 && defense.urgency < 0.65) score -= 12;
        if (bestPlacement >= 20) score += 5;
      }
    }
    if (card.id === 'principia-engineer-heart-united-star') {
      const technology = game.statusStacks(player.hero.statuses, 'technologyProgress');
      const hearts = player.board.filter(unit => (game.card(unit?.cardId)?.tags || []).includes('engineer-heart')).length;
      score += technology >= 3 ? 4 : 0;
      score += hearts >= 3 ? 4 : hearts >= 1 ? 1.5 : 0;
      if (deckId === 'hellfire-engineer-heart' && typeof game.engineerHeartUnitedStarSlotScore === 'function') {
        const placementScores = player.board.map((unit, slot) => unit === null
          ? game.engineerHeartUnitedStarSlotScore(playerIndex, slot)
          : Number.NEGATIVE_INFINITY);
        const bestPlacement = Math.max(...placementScores);
        if (Number.isFinite(bestPlacement)) score += Math.max(-8, Math.min(24, bestPlacement * 0.32));
      }
    }
  }
  if (game.aiDifficulty === 'hellfire' && deckId === 'hellfire-hanna') {
    const enemyUnits = game.player(1 - playerIndex).board.filter(unit => unit && !(unit.tags || []).includes('immune'));
    const bestEnemyValue = enemyUnits.length ? Math.max(...enemyUnits.map(unit => unitValue(game, unit))) : 0;
    const recoveryIds = new Set([
      'hanna-empty-cell-warden', 'hanna-stage-door', 'hanna-lockpick-familiar', 'hanna-cell-exchange',
      'hanna-grand-disappearance', 'hanna-stolen-key', 'hanna-false-bottom', 'hanna-escape-act',
    ]);
    const recoveryReady = player.hand.some((entry, index) => index !== handIndex && recoveryIds.has(entry.cardId));
    const projectNearCompletion = player.project?.cardId === 'hanna-backstage-prison'
      && player.project?.completed !== true
      && Math.max(0, 2 - Number(player.project?.progress || 0)) <= 2;
    const strandedStandins = player.exile.filter(entry => entry.cardId === 'hanna-doomed-standin').length;
    const recoverableExile = player.exile.filter(entry => {
      const definition = game.card(entry.cardId);
      return definition?.type === 'unit' && Number(definition.cost || 99) <= 6;
    });
    if (card.id === 'hanna-doomed-standin') {
      if (!enemyUnits.length) return Number.NEGATIVE_INFINITY;
      const emergency = assessDefensePressure(game, playerIndex).lethalThreat;
      if (recoveryReady || projectNearCompletion) score += 9 + Math.min(8, bestEnemyValue * 0.28);
      else if (bestEnemyValue >= 15 || emergency) score += 3;
      else score -= 8;
      if (strandedStandins > 0 && !recoveryReady) score -= 5;
    }
    if (card.id === 'hanna-empty-cell-warden') {
      if (!recoverableExile.length) {
        const defense = assessDefensePressure(game, playerIndex);
        score -= defense.urgency >= 0.65 ? 2 : 8;
      }
      if (recoverableExile.some(entry => entry.cardId === 'hanna-doomed-standin') && enemyUnits.length) score += 15;
      else if (recoverableExile.some(entry => entry.cardId === 'hanna-trickster')) score += 7;
    }
    if (['hanna-stage-door', 'hanna-lockpick-familiar', 'hanna-grand-disappearance', 'hanna-cell-exchange'].includes(card.id)) {
      if (recoverableExile.some(entry => entry.cardId === 'hanna-doomed-standin') && enemyUnits.length) score += 8;
      if (!recoverableExile.length && ['hanna-stage-door', 'hanna-lockpick-familiar'].includes(card.id)) score -= 8;
    }
    if (card.id === 'hanna-grand-disappearance' && enemyUnits.length >= 1 && recoverableExile.length) score += 4;
  }
  if (profile.id === 'empire-martial' && (card.tags || []).includes('combo')) {
    score += Number(player.stats?.attacksThisTurn || 0) >= 1 ? 1.8 : -0.45;
  }
  if (profile.id === 'haran-solitude') {
    const friendlyUnits = player.board.filter(Boolean);
    const enemyUnits = game.player(1 - playerIndex).board.filter(Boolean);
    const tags = card.tags || [];
    if (card.type === 'unit') {
      // 이미 결투자가 서 있다면 두 번째 하수인을 내는 행동은 고독·일기토 보너스를 모두 끈다.
      score += friendlyUnits.length === 0 ? 2.2 : -9.5;
      if (friendlyUnits.some(unit => unit.cardId === 'emp-haran')) score -= 7;
      if (tags.includes('solitude')) score += friendlyUnits.length === 0 ? 1.6 : -1.5;
    }
    if (tags.includes('duelist') || tags.includes('solitude')) {
      if (friendlyUnits.length === 1) score += 1.6;
      if (friendlyUnits.length === 1 && enemyUnits.length === 1) score += 2.4;
    }
    if (card.id === 'emp-haran' && friendlyUnits.length === 0) {
      // 표시 기본 능력치는 1/1이지만 실제 배치는 단독 8/8 도발이며,
      // 적이 하나라면 그 공격력까지 흡수한다. AI가 인쇄 수치만 보고 과소평가하지 않게 한다.
      score += 8.5;
      if (enemyUnits.length === 1) score += Math.max(0, Number(enemyUnits[0].attack || 0)) * 0.9;
    }
    if (card.id === 'neutral-retreat') {
      const haranInHand = player.hand.some(entry => entry.cardId === 'emp-haran');
      score += friendlyUnits.length === 1 && haranInHand ? 6.5 : -1.5;
    }
    if (card.type === 'equipment' && friendlyUnits.length === 1 && (friendlyUnits[0].equipment || []).length > 0) score -= 8;
    if ((tags.includes('removal') || ['neutral-missile', 'neutral-rupture', 'neutral-tactical-pivot'].includes(card.id)) && enemyUnits.length > 1) score += 2.2;
  }
  if (['krapadila-eternal-flame', 'hellfire-abraham'].includes(profile.id) && (card.tags || []).includes('ember-consumer') && card.id !== 'krapadila-open-brazier') {
    const embers = player.hand.filter(entry => entry.cardId === 'krapadila-undying-ember').length;
    score += embers >= 3 ? 5 + embers * 1.1 : embers === 2 ? 1.8 : embers === 1 ? -2.5 : -7;
  }
  if (card.id === 'krapadila-open-brazier') {
    const embers = player.hand.filter(entry => entry.cardId === 'krapadila-undying-ember').length;
    const bastards = player.hand.filter(entry => entry.cardId === 'krapadila-defiled-bastard').length;
    const fuelCount = embers + bastards;
    const maxDamage = 4 + fuelCount * 3;
    const lethal = maxDamage >= game.player(1 - playerIndex).hero.health;
    const baseRemoval = game.player(1 - playerIndex).board.some(unit => unit && !unit.tags?.includes('shield') && !unit.tags?.includes('immune') && unit.health <= 4);
    const defense = assessDefensePressure(game, playerIndex);
    const handPressure = player.hand.length >= 9 && fuelCount >= 3 && !defense.lethalThreat;
    const fuelGlut = player.hand.length >= 8 && fuelCount >= 5 && !defense.lethalThreat;
    score += lethal ? 30 : baseRemoval ? 5 : (handPressure || fuelGlut) ? 14 + Math.max(0, player.hand.length - 8) * 4 : -4;
  }
  if (game.aiDifficulty === 'hellfire' && profile.id === 'hellfire-abraham') {
    const dragonSummoned = Number(player.stats?.unitsSummonedByCard?.['krapadila-dragon-god'] || 0) >= 1;
    const dragonInHand = player.hand.some(entry => entry.cardId === 'krapadila-dragon-god');
    const abrahamInHand = player.hand.some(entry => entry.cardId === 'krapadila-cardinal-abraham');
    if (card.id === 'krapadila-dragon-revelation') {
      if (!dragonSummoned && dragonInHand) score = Number.NEGATIVE_INFINITY;
      else if (!dragonSummoned) score += 24;
      else if (!abrahamInHand) score += 26;
      else score += player.hand.length <= 3 ? 4 : -5;
    }
    if (card.id === 'krapadila-rekindle' && Number(player.stats?.eternalFlamesCast || 0) < 2) {
      const emergencyEmber = player.hand.filter(entry => entry.cardId === 'krapadila-undying-ember').length === 0
        && player.hand.some(entry => ['krapadila-ash-womb', 'krapadila-open-brazier'].includes(entry.cardId));
      if (!emergencyEmber && player.hand.length <= 6) score -= 8;
    }
    if (!dragonSummoned && card.id === 'krapadila-cardinal-abraham') score = Number.NEGATIVE_INFINITY;
    if (dragonSummoned && card.id === 'krapadila-cardinal-abraham') score += 22;
    if (!dragonSummoned && card.type === 'unit' && player.maxMana >= 9 && player.hand.some(entry => entry.cardId === 'krapadila-dragon-god')) score -= 5;
  }
  return score;
}

export function scoreHeroPower(game, playerIndex) {
  if (!game.canUseHeroPower(playerIndex)) return Number.NEGATIVE_INFINITY;
  const player = game.player(playerIndex);
  const power = player.hero.power;
  const source = { instanceId: `hero-${playerIndex}`, owner: playerIndex, hero: true };
  let score = 0;
  for (const effect of power.effects || []) {
    const value = effectScore(game, effect, source);
    // 복합 영웅 능력의 회복 부분이 현재 낭비된다고 해서 피해·드로우 등
    // 나머지 유효 효과까지 포기하지 않는다. 순수 회복 능력은 기존 평가를 유지한다.
    const compositeOptionalRecovery = (power.effects || []).length > 1 && ['heal', 'repair'].includes(effect.type);
    score += compositeOptionalRecovery ? Math.max(0, value) : value;
  }
  const currentHeroPowerUses = Number(player.stats?.heroPowerUses) || 0;
  const nextHeroPowerUses = currentHeroPowerUses + 1;
  const handDefinitions = player.hand.map(entry => game.card(entry.cardId)).filter(Boolean);
  for (const card of handDefinitions) {
    const unlocksAdmission = (card.admissionConditions || []).some(condition => condition.type === 'gameStat'
      && condition.stat === 'heroPowerUses'
      && currentHeroPowerUses < Number(condition.min || 0)
      && nextHeroPowerUses >= Number(condition.min || 0));
    const unlocksPayoff = (card.effects || []).some(effect => (effect.conditions || []).some(condition => condition.type === 'gameStat'
      && condition.stat === 'heroPowerUses'
      && currentHeroPowerUses < Number(condition.min || 0)
      && nextHeroPowerUses >= Number(condition.min || 0)));
    if (unlocksAdmission) score += 4.5;
    else if (unlocksPayoff) score += 1.5;
  }
  const profile = strategyProfileFor(game, playerIndex);
  if (profile.id === 'association-audit') {
    const hasEarlyPayoff = handDefinitions.some(card => ['association-task-supervisor', 'association-rapid-dispatch', 'association-clerk', 'association-examiner'].includes(card.id));
    if (currentHeroPowerUses === 0 && hasEarlyPayoff) score += 3.2;
    if (currentHeroPowerUses >= 1) score -= 1.4;
  }
  if (profile.id === 'principia-siege') {
    const projectActive = player.project && !player.project.completed && player.project.cardId === 'principia-siege-operation';
    const damagedUnit = player.board.some(unit => unit && unit.health < unit.maxHealth);
    if (projectActive && damagedUnit) score += 2.2;
  }
  score -= game.effectiveHeroPowerCost(playerIndex) * 0.65;
  return score;
}

export function readyFaceDamage(game, playerIndex) {
  return game.player(playerIndex).board.filter(Boolean).reduce((sum, unit) => {
    if (!game.canUnitAttack(unit)) return sum;
    return game.legalAttackTargets(unit).some(target => target.kind === 'hero') ? sum + unit.attack : sum;
  }, 0);
}

export function directDamagePotential(game, playerIndex) {
  const player = game.player(playerIndex);
  const candidates = [];
  for (let index = 0; index < player.hand.length; index++) {
    if (!game.canPlayCard(playerIndex, index)) continue;
    const entry = player.hand[index];
    const card = game.card(entry.cardId);
    let damage = 0;
    for (const effect of card.effects || []) {
      if (effect.trigger !== 'onPlay') continue;
      if (effect.type === 'damage' && ['enemyHero', 'chosenEnemy'].includes(effect.target)) damage += effect.amount || 0;
      if (effect.type === 'consumeHandCardsForDamage' && ['enemyHero', 'chosenEnemy'].includes(effect.target)) {
        const consumed = player.hand.filter(candidate => candidate.cardId === effect.cardId).length;
        damage += Number(effect.baseAmount || 0) + consumed * Number(effect.perCard || 0);
      }
      if (effect.type === 'consumeHandFuelForDamage' && ['enemyHero', 'chosenEnemy'].includes(effect.target)) {
        const consumed = player.hand.filter(candidate => (effect.cardIds || []).includes(candidate.cardId)).length;
        damage += Number(effect.baseAmount || 0) + consumed * Number(effect.perCard || 0);
      }
    }
    if (damage > 0) candidates.push({ index, cost: game.effectiveCardCost(playerIndex, entry), damage });
  }
  // 손패가 작으므로 0/1 배낭으로 현재 마나에서 가능한 최대 직접 피해를 계산한다.
  const mana = player.mana;
  const dp = Array(mana + 1).fill(0);
  for (const item of candidates) {
    for (let m = mana; m >= item.cost; m--) dp[m] = Math.max(dp[m], dp[m - item.cost] + item.damage);
  }
  return Math.max(...dp);
}

export function hasImmediateLethal(game, playerIndex) {
  const enemyHealth = game.player(1 - playerIndex).hero.health;
  return readyFaceDamage(game, playerIndex) + directDamagePotential(game, playerIndex) >= enemyHealth;
}

export function scoreAttackTarget(game, attacker, target, { lethalMode = false } = {}) {
  if (!attacker || !target) return -1000;
  const defense = assessDefensePressure(game, attacker.owner);
  const profile = strategyProfileFor(game, attacker.owner);
  if (target.kind === 'hero') {
    const health = game.player(target.owner).hero.health;
    if (attacker.attack >= health) return 100000 + attacker.attack;
    const pressurePenalty = lethalMode
      ? 0
      : defense.urgency * (5.5 + defense.incomingDamage * 0.35) + (defense.lethalThreat ? 2 : 0);
    return (lethalMode ? 500 : 8) + attacker.attack * 1.4 + Math.max(0, 12 - health) * 0.8
      + profile.aggression * 4.5 - profile.control * 1.2 - pressurePenalty;
  }
  const defender = target.unit;
  if (!defender) return -1000;
  const shield = defender.tags?.includes('shield');
  const killsDefender = !shield && attacker.attack >= defender.health;
  const killsAttacker = defender.attack >= attacker.health && !attacker.tags?.includes('shield');
  const defenderValue = unitValue(game, defender);
  const attackerValue = unitValue(game, attacker);
  const trade = (killsDefender ? defenderValue + 8 : Math.min(attacker.attack, defender.health) * 1.4)
    - (killsAttacker ? attackerValue * 0.85 : Math.min(defender.attack, attacker.health) * 0.75);
  const shieldBreak = shield ? 4 + attacker.attack * 0.2 : 0;
  const forced = (typeof game.hasActiveTaunt === 'function' ? game.hasActiveTaunt(defender) : defender.tags?.includes('taunt')) || (attacker.links || []).includes(defender.instanceId) ? 2 : 0;
  const threatRemoved = killsDefender ? Math.max(0, defender.attack) : 0;
  const threatProgress = killsDefender
    ? 0
    : Math.min(1, Math.max(0, attacker.attack) / Math.max(1, defender.health)) * Math.max(0, defender.attack);
  const defenseBonus = lethalMode ? 0 : defense.urgency * (
    threatRemoved * 2
    + threatProgress * 0.9
    + (killsDefender ? 4 : 0)
    + (defender.tags?.includes('lifesteal') ? 1.5 : 0)
  ) + (defense.lethalThreat && killsDefender ? 4 : 0);
  const attackerCard = game.card(attacker.cardId);
  const protectedEngine = (attackerCard?.tags || []).some(tag => ['engine', 'core'].includes(tag))
    || attackerCard?.tags?.includes('unique');
  const preservationPenalty = !lethalMode && protectedEngine && killsAttacker
    ? profile.preservation * Math.max(5, unitValue(game, attacker) * 0.45)
    : 0;
  const controlPreference = profile.control * (killsDefender ? 3 : threatProgress * 0.45);
  const aggressionTradePenalty = profile.aggression * (killsAttacker && !killsDefender ? 2.5 : 0);
  return trade + shieldBreak + forced + defenseBonus + controlPreference - preservationPenalty - aggressionTradePenalty;
}

export function chooseAttackTarget(game, attacker, targets, { lethalMode = false } = {}) {
  if (!targets.length) return null;
  const scored = targets.map((target, index) => ({ target, index, score: scoreAttackTarget(game, attacker, target, { lethalMode }) }));
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored[0].target;
}

export const AI_DIFFICULTIES = Object.freeze([
  { id: 'easy', label: '입문', description: '여러 가능한 행동 중 단순한 선택을 하며 가끔 행동을 아낍니다.' },
  { id: 'normal', label: '표준', description: '전장 가치를 계산하지만 비슷한 선택지 사이에서는 실수할 수 있습니다.' },
  { id: 'hard', label: '정예', description: '마무리 기회·교환·제거 가치를 가장 엄격하게 계산합니다.' },
  { id: 'hellfire', label: '지옥불', description: '공개 정보를 기억하고 카드 사용과 공격을 한 흐름으로 비교하는 특수 AI입니다.' },
]);

export function rankedAutomatedActions(game, playerIndex) {
  const player = game.player(playerIndex);
  const lethalMode = hasImmediateLethal(game, playerIndex);
  const actions = [];
  for (let index = 0; index < player.hand.length; index++) {
    const score = scorePlayableCard(game, playerIndex, index);
    if (Number.isFinite(score)) actions.push({ type: 'card', index, score });
  }
  const powerScore = scoreHeroPower(game, playerIndex);
  if (Number.isFinite(powerScore)) actions.push({ type: 'heroPower', score: powerScore });

  if (lethalMode) {
    for (const action of actions) {
      if (action.type !== 'card') continue;
      const card = game.card(player.hand[action.index].cardId);
      const faceDamage = (card.effects || []).filter(effect => effect.trigger === 'onPlay' && effect.type === 'damage'
        && ['enemyHero', 'chosenEnemy'].includes(effect.target))
        .reduce((sum, effect) => sum + (effect.amount || 0), 0);
      if (faceDamage > 0) action.score += 1000 + faceDamage * 20;
    }
  }

  actions.sort((a, b) => b.score - a.score || (a.type === 'card' ? 0 : 1) - (b.type === 'card' ? 0 : 1));
  const profile = strategyProfileFor(game, playerIndex);
  const baseThreshold = player.maxMana >= 8 ? -1 : 0.4;
  // 공격형은 주도권 손실을 줄이기 위해 행동 문턱을 낮추고, 제어형은 무가치한 소모를 더 아낀다.
  const threshold = baseThreshold - profile.aggression * 0.2 + profile.control * 0.05;
  return { actions, threshold, lethalMode, profile };
}


export function rankedHellfireTurnActions(game, playerIndex) {
  const player = game.player(playerIndex);
  const { actions: baseActions, threshold, lethalMode, profile } = rankedAutomatedActions(game, playerIndex);
  const actions = baseActions.map(action => ({ ...action }));
  const playableUnitExists = player.hand.some((entry, index) => game.card(entry.cardId)?.type === 'unit' && game.canPlayCard(playerIndex, index));
  const boardFull = player.board.every(Boolean);
  const globalBuffReady = player.hand.some((entry, index) => {
    if (!game.canPlayCard(playerIndex, index)) return false;
    const card = game.card(entry.cardId);
    return (card?.effects || []).some(effect => effect.trigger === 'onPlay' && effect.type === 'buff' && effect.target === 'allFriendlyUnits');
  });
  for (const attacker of player.board.filter(unit => game.canUnitAttack(unit))) {
    const targets = game.legalAttackTargets(attacker);
    if (!targets.length) continue;
    const target = chooseAttackTarget(game, attacker, targets, { lethalMode });
    if (!target) continue;
    let score = scoreAttackTarget(game, attacker, target, { lethalMode });
    if (target.kind === 'hero' && attacker.attack >= game.player(target.owner).hero.health) score += 100000;
    if (target.kind === 'unit') {
      const defender = target.unit;
      const killsDefender = !defender.tags?.includes('shield') && attacker.attack >= defender.health;
      const attackerDies = !attacker.tags?.includes('shield') && defender.attack >= attacker.health;
      if (killsDefender) score += 3.5;
      if (boardFull && playableUnitExists && attackerDies) score += 6.5;
    }
    if (globalBuffReady && !lethalMode) score -= 3.2;
    actions.push({ type: 'attack', attackerId: attacker.instanceId, targetId: target.id, target, score });
  }
  actions.sort((a, b) => b.score - a.score
    || ({ card: 0, heroPower: 1, attack: 2 }[a.type] ?? 9) - ({ card: 0, heroPower: 1, attack: 2 }[b.type] ?? 9));
  return { actions, threshold: Math.min(threshold, 0.1), lethalMode, profile };
}

export function scoreHellfireState(game, playerIndex) {
  const player = game.player(playerIndex);
  const enemy = game.player(1 - playerIndex);
  const ownBoard = player.board.filter(Boolean).reduce((sum, unit) => sum + unitValue(game, unit), 0);
  const enemyBoard = enemy.board.filter(Boolean).reduce((sum, unit) => sum + unitValue(game, unit), 0);
  const ownHealth = Math.max(0, Number(player.hero?.health || 0));
  const enemyHealth = Math.max(0, Number(enemy.hero?.health || 0));
  const defense = assessDefensePressure(game, playerIndex);
  const embers = player.hand.filter(entry => entry.cardId === 'krapadila-undying-ember').length;
  const dragonSummoned = Number(player.stats?.unitsSummonedByCard?.['krapadila-dragon-god'] || 0) >= 1;
  const abrahamOnBoard = player.board.some(unit => unit?.cardId === 'krapadila-cardinal-abraham');
  const dragonInHand = player.hand.some(entry => entry.cardId === 'krapadila-dragon-god');
  const abrahamInHand = player.hand.some(entry => entry.cardId === 'krapadila-cardinal-abraham');
  const revelationInHand = player.hand.some(entry => entry.cardId === 'krapadila-dragon-revelation');
  const project = player.project;
  const projectProgress = project?.cardId === 'krapadila-eternal-brazier' ? Number(project.progress || 0) : 0;
  const publicModel = publicOpponentModel(game, playerIndex);
  const floodRisk = publicModel.traits.boardFlood * Math.max(0, 2 - player.board.filter(Boolean).length) * 0.08;
  return (ownHealth - enemyHealth) * 1.55
    + ownBoard * 1.08
    - enemyBoard * 1.2
    + player.hand.length * 0.72
    + embers * 0.55
    + projectProgress * 0.75
    + (!dragonSummoned && (dragonInHand || revelationInHand) ? 4 : 0)
    + (dragonSummoned ? 10 : 0)
    + (dragonSummoned && (abrahamInHand || revelationInHand) ? 6 : 0)
    + (abrahamOnBoard ? 22 : 0)
    - defense.urgency * (9 + defense.incomingDamage * 0.65)
    - floodRisk;
}

export function chooseHellfireTurnAction(game, playerIndex) {
  const { actions, threshold, lethalMode } = rankedHellfireTurnActions(game, playerIndex);
  const eligible = actions.filter(action => Number.isFinite(action.score) && (lethalMode || action.score >= threshold));
  return eligible[0] || null;
}

export function chooseAutomatedAction(game, playerIndex, difficulty = 'hard') {
  const { actions, threshold, lethalMode } = rankedAutomatedActions(game, playerIndex);
  const eligible = actions.filter(action => action.score >= threshold);
  if (!eligible.length) return null;
  if (lethalMode || ['hard', 'hellfire'].includes(difficulty)) return eligible[0];

  if (difficulty === 'easy') {
    if (game.nextRandom() < 0.14) return null;
    const pool = eligible.slice(0, Math.min(4, eligible.length));
    return pool[game.randomInt(pool.length)] || null;
  }

  if (eligible.length > 1 && eligible[1].score >= eligible[0].score - 3 && game.nextRandom() < 0.18) return eligible[1];
  return eligible[0];
}

export function chooseAutomatedAttackTarget(game, attacker, targets, { lethalMode = false, difficulty = 'hard' } = {}) {
  if (!targets.length) return null;
  if (lethalMode || ['hard', 'hellfire'].includes(difficulty)) return chooseAttackTarget(game, attacker, targets, { lethalMode });
  if (difficulty === 'easy') return targets[game.randomInt(targets.length)] || null;
  const ranked = targets
    .map((target, index) => ({ target, index, score: scoreAttackTarget(game, attacker, target, { lethalMode }) }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  if (ranked.length > 1 && ranked[1].score >= ranked[0].score - 2.5 && game.nextRandom() < 0.14) return ranked[1].target;
  return ranked[0].target;
}

export function chooseBestAutomatedAction(game, playerIndex) {
  return chooseAutomatedAction(game, playerIndex, 'hard');
}
