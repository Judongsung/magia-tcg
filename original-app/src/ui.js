import { GameEngine } from './engine.js';
import { deepClone, saveData, validateDeck, resetData, backupInfo, restoreBackupData, exportUserSave, importUserSave, inferCardFaction, inferDeckFaction, inferHeroFaction, cardAllowedInDeck, availableHeroesForDeck, resolveDeckHero, consumeDataRepairReport } from './storage.js';
import { formatStatus, normalizeStatusState, statusDefinition } from './status.js';
import { SECOND_PLAYER_BONUS_VARIANTS, simulateSecondPlayerBonusExperiments, simulateCardAnalytics, simulateProjectAnalytics } from './simulator.js';
import { cardAnalyticsToCsv } from './analytics.js';
import { projectAnalyticsToCsv } from './projectAnalytics.js';
import { createDeckPackage, importDeckPackage } from './contentManager.js';
import { renderTestLabView } from './testLabUI.js';
import { createArtworkStudioState, renderArtworkStudioView } from './artStudio.js';
import { createSoundStudioState, renderSoundStudioView } from './soundStudio.js';
import { GameAudio, BATTLE_MUSIC_TRACKS, BATTLE_MUSIC_TRACK } from './audio.js';
import { attackImpactTier, damageImpactTier, isCrushingImpact } from './combatPresentation.js';
import { scoreMulliganCard, strategyProfileFor } from './ai.js';
import { loadPlayerProfile, savePlayerProfile, createDefaultPlayerProfile, nicknameIssue, PROFILE_EMBLEMS, profileEmblem, DEFAULT_PLAYER_NAME } from './profile.js';
import { normalizeAllianceIdentity, ALLIANCE_BACKGROUND_PRESETS, ALLIANCE_BACKGROUND_TONES, ALLIANCE_PLAYSTYLE_OPTIONS, ALLIANCE_CARD_LAYOUT, ALLIANCE_EXPORT_SIZES, playStyleLabels, allianceSerialLabel, prepareAllianceLocalImage, putAllianceImage, getAllianceImage, deleteAllianceImage } from './allianceIdentity.js';
import { TutorialController, resetTutorialProgress } from './tutorial.js';
import { TUTORIAL_CHAPTERS, prepareTutorialScenario } from './tutorialScenarios.js';
import { renderTitleScreen } from './titleScreen.js';
import { createCardReferenceIndex, createCardSearchIndex, cardMatchesSearch, cardReferenceDetails } from './cardInfo.js';
import { fallbackAssetUrl, normalizedAssetPath } from './assetFallbackManifest.js';
import { ACTION_PROTOCOL_VERSION, actionSourceKey, actionStageLabel, createActionFlow, createActionRequest } from './actionProtocol.js';
const FACTION_OPTIONS = [
  ['empire', '제국'],
  ['tower', '마탑'],
  ['cult', '교단'],
  ['principia', '프린키피아'],
  ['neutral', '중립'],
  ['system', '시스템'],
];
const TAG_LABELS = { generated: '생성 전용', taunt: '도발', shield: '보호막', stealth: '은신', charge: '돌진', rush: '속공', lifesteal: '흡혈', immune: '면역', unique: '유일', lead: '주역', machine: '기계', engineer: '기술자', prototype: '시제품', progress: '진보', upgrade: '개량', payoff: '완성 보상', project: '프로젝트', poison: '중독', link: '연결', repair: '봉합', equipment: '장비', admission: '입회', audit: '감사', spell: '주문', research: '연구', bloodline: '혈족', suwume: '스우메', seria: '세리아', association: '협회', martial: '무인', combo: '연계', stance: '태세', automaton: '자동인형', part: '부품', swarm: '전개', 'set-v053': 'v0.53 신규', 'set-v054': 'v0.54 신규', 'set-v0541': 'v0.54.1 신규', 'set-v055': 'v0.55 신규', 'set-v056': 'v0.56 신규', haran: '검객 하란', duelist: '일기토', solitude: '고독', siege: '중장기계', detective: '탐정', clue: '단서', krapadila: '크라파딜라', hanna: '한나', 'eternal-flame': '꺼지지 않는 불꽃', 'undying-ember': '불씨 점화', exile: '유폐', 'temporary-exile': '임시 유폐', recovery: '귀환', 'forbidden-magic': '금단마도', 'secret-society': '비밀결사', 'forbidden-support': '금단마도 지원', finisher: '마무리', cooling: '냉각', 'set-v0624': 'v0.62.4 신규', 'set-v077': 'v0.77 한나 재설계', 'set-v079': 'v0.79 신규', priscilla: '프리실라', pirate: '해적', treasure: '보물', information: '정보', 'set-v083': 'v0.83 신규', 'set-v085': 'v0.85 신규', 'engineer-heart': '엔지니어 하트', position: '위치' };
const FACTION_LABELS = Object.fromEntries(FACTION_OPTIONS);
const PUBLIC_CARD_TAGS = new Set([
  'taunt', 'shield', 'stealth', 'charge', 'rush', 'lifesteal', 'immune', 'unique', 'lead', 'generated',
  'machine', 'engineer', 'prototype', 'progress', 'poison', 'link', 'repair', 'equipment', 'admission', 'audit',
  'bloodline', 'suwume', 'seria', 'association', 'martial', 'combo', 'stance', 'automaton', 'part', 'haran',
  'duelist', 'solitude', 'siege', 'detective', 'clue', 'krapadila', 'hanna', 'eternal-flame', 'undying-ember',
  'exile', 'temporary-exile', 'recovery', 'forbidden-magic', 'secret-society', 'cooling', 'priscilla', 'pirate',
  'treasure', 'engineer-heart', 'position',
]);
const visibleCardTags = tags => [...new Set((tags || []).filter(tag => PUBLIC_CARD_TAGS.has(tag)))];
const visibleCardTagLabels = tags => visibleCardTags(tags).map(tag => TAG_LABELS[tag] || tag).filter(Boolean);
const CARD_TYPE_LABELS = { unit: '하수인', spell: '주문', equipment: '장비', project: '프로젝트' };

export const HAND_SORT_OPTIONS = Object.freeze([
  Object.freeze({ id: 'arrival', label: '획득순', description: '패에 들어온 순서를 그대로 유지합니다.' }),
  Object.freeze({ id: 'type', label: '카드 종류순', description: '하수인 → 주문 → 장비 → 프로젝트 순서로 묶고, 같은 종류에서는 획득순을 유지합니다.' }),
  Object.freeze({ id: 'cost', label: '비용순', description: '현재 실제 비용이 낮은 카드부터 정렬하고, 같은 비용에서는 획득순을 유지합니다.' }),
  Object.freeze({ id: 'unit-arrival', label: '하수인/비하수인 · 획득순', description: '하수인과 나머지 카드를 나누고, 각 묶음 안에서는 획득순을 유지합니다.' }),
  Object.freeze({ id: 'unit-cost', label: '하수인/비하수인 · 비용순', description: '하수인과 나머지 카드를 나누고, 각 묶음 안에서는 실제 비용순으로 정렬합니다.' }),
]);
const HAND_SORT_IDS = Object.freeze(HAND_SORT_OPTIONS.map(option => option.id));
const HAND_TYPE_ORDER = Object.freeze({ unit: 0, spell: 1, equipment: 2, project: 3 });

export function sortHandViewEntries(entries = [], mode = 'arrival', { cardForEntry = entry => entry?.card || null, costForEntry = entry => Number(entry?.cost ?? 0) } = {}) {
  const normalizedMode = HAND_SORT_IDS.includes(mode) ? mode : 'arrival';
  const viewEntries = (entries || []).map((entry, originalIndex) => ({
    entry,
    originalIndex,
    card: cardForEntry(entry, originalIndex),
    cost: Number(costForEntry(entry, originalIndex)) || 0,
  }));
  if (normalizedMode === 'arrival') return viewEntries;
  const typeRank = item => HAND_TYPE_ORDER[item.card?.type] ?? 9;
  const unitGroup = item => item.card?.type === 'unit' ? 0 : 1;
  viewEntries.sort((left, right) => {
    if (normalizedMode === 'type') return typeRank(left) - typeRank(right) || left.originalIndex - right.originalIndex;
    if (normalizedMode === 'cost') return left.cost - right.cost || left.originalIndex - right.originalIndex;
    if (normalizedMode === 'unit-arrival') return unitGroup(left) - unitGroup(right) || left.originalIndex - right.originalIndex;
    if (normalizedMode === 'unit-cost') return unitGroup(left) - unitGroup(right) || left.cost - right.cost || left.originalIndex - right.originalIndex;
    return left.originalIndex - right.originalIndex;
  });
  return viewEntries;
}
const MECHANIC_GLOSSARY = Object.freeze({
  '입회 조건': '이 카드를 사용하기 위해 충족해야 하는 협회 전용 조건입니다.',
  '기술 단계': '프린키피아가 경기 중 올리는 성장 수치입니다. 단계가 높을수록 일부 카드가 강화됩니다.',
  '파괴되면 유폐된다': '파괴된 것으로 처리되어 죽음 효과가 발동하지만, 무덤에는 놓이지 않고 유폐됩니다.',
  '주역': '덱 전체에 주역 카드를 최대 3장까지 넣을 수 있습니다.',
  '유일': '덱에 같은 이름의 카드를 한 장만 넣을 수 있습니다.',
  '도발': '상대 하수인은 가능한 동안 도발 하수인을 먼저 공격해야 합니다. 은신 중에는 도발이 발동하지 않습니다.',
  '보호막': '다음 한 번의 피해를 완전히 막고 사라집니다.',
  '은신': '공격하기 전까지 적의 직접 대상이 될 수 없습니다. 은신 중에는 보유한 도발도 발동하지 않습니다.',
  '돌진': '소환된 턴에도 적 영웅과 하수인을 공격할 수 있습니다.',
  '속공': '소환된 턴에는 적 하수인만 공격할 수 있습니다.',
  '흡혈': '이 하수인이 직접 공격하여 준 실제 피해만큼 조종 영웅을 회복합니다. 반격과 효과 피해에는 발동하지 않습니다.',
  '면역': '다른 카드와 영웅 능력의 효과를 이로운 것이든 해로운 것이든 모두 무시합니다. 일반 공격과 전투 피해는 정상적으로 받습니다.',
  '출전': '하수인을 손에서 직접 사용했을 때 발동합니다.',
  '등장': '하수인이 새로 전장에 놓일 때 발동합니다.',
  '중독': '턴마다 피해를 주고 남은 지속 시간이 감소하는 상태입니다.',
  '냉각': '냉각된 하수인은 행동할 수 없습니다. 냉각된 뒤 턴이 두 번 끝나면 해제됩니다.',
  '폭독': '중독된 하수인이 죽을 때 남은 중독 중첩만큼 조종 영웅에게 피해를 줍니다.',
  '연결': '연결된 하수인끼리 피해 분산이나 카드별 추가 효과를 공유합니다.',
  '연계': '다른 카드나 조건과 함께 사용할 때 추가 효과를 얻습니다.',
  '시제품': '출전 효과로 기술 단계와 상호작용하는 프린키피아 하수인입니다.',
  '흡혈 중독': '중독 피해가 발생할 때 이 상태를 부여한 쪽의 영웅이 그 피해만큼 회복합니다.',
  '봉합': '세리아 카드군의 회복 표현입니다. 상처 입은 하수인의 생명력을 회복합니다.',
  '유폐': '무덤과 분리된 특수 영역으로 보냅니다. 일반적인 부활이나 회수 효과로는 돌아오지 않습니다.',
  '임시 유폐': '다음 조종자 턴 시작까지 유폐합니다. 돌아올 때 출전·등장 효과는 발동하지 않습니다.',
  '프로젝트': '별도 슬롯에서 조건을 채우면 완료 효과가 발동하는 지속 카드입니다.',
  '연구 메모': '1마나로 카드 한 장을 뽑는 생성 전용 주문입니다.',
  '불씨': '크라파딜라 카드군이 생성하고 소비하는 전용 주문 자원입니다.',
  '고독': '내 전장에 아군 하수인이 정확히 하나 있을 때 활성화되는 하란 전용 조건입니다.',
  '일기토': '내 전장과 적 전장에 하수인이 정확히 하나씩 있을 때 활성화되는 하란 전용 조건입니다.',
  '수복': '피해를 입은 프린키피아 기계를 회복하거나 다시 활용하는 기믹입니다.',
  '단서': '닐스 보어 카드군이 상황에 맞는 중립 카드를 발견하는 전용 자원입니다.',
  '발견': '무작위 후보 가운데 하나를 골라 손에 추가합니다.',
  '감사': '협회 카드 사용 기록이나 조건을 확인해 추가 효과를 얻는 기믹입니다.',
  '금단마도': '9~10마나를 요구하는 비밀결사의 최고위 주문입니다.',
  '개문 효과': '정해진 7개 효과 가운데 하나를 매회 독립적으로 추첨합니다. 같은 효과가 반복될 수 있습니다.',
});
const MECHANIC_TERMS = Object.keys(MECHANIC_GLOSSARY).sort((a, b) => b.length - a.length);
const MECHANIC_PATTERN = new RegExp(MECHANIC_TERMS.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');

const COMBAT_TAG_VISUALS = Object.freeze({
  taunt: Object.freeze({ icon: '⬟', label: '도발', tone: 'guard' }),
  shield: Object.freeze({ icon: '◈', label: '보호막', tone: 'shield' }),
  stealth: Object.freeze({ icon: '◐', label: '은신', tone: 'stealth' }),
  rush: Object.freeze({ icon: '➜', label: '속공', tone: 'rush' }),
  charge: Object.freeze({ icon: '⚡', label: '돌진', tone: 'charge' }),
  lifesteal: Object.freeze({ icon: '♥', label: '흡혈', tone: 'lifesteal' }),
  immune: Object.freeze({ icon: '✦', label: '면역', tone: 'immune' }),
});

const STATUS_VISUALS = Object.freeze({
  poison: Object.freeze({ icon: '☠', tone: 'poison' }),
  explosivePoison: Object.freeze({ icon: '✹', tone: 'explosive-poison' }),
  lifestealPoison: Object.freeze({ icon: '♥☠', tone: 'lifesteal-poison' }),
  cooling: Object.freeze({ icon: '❄', tone: 'cooling' }),
  technologyProgress: Object.freeze({ icon: '⚙', tone: 'technology' }),
});

export function shortPlayIssue(issue) {
  const text = String(issue || '').trim();
  if (!text) return '사용 불가';
  if (text.includes('마나가 부족')) return '마나 부족';
  if (text.includes('빈 소환 칸') || text.includes('빈 전장 칸') || text.includes('전장이 가득') || text.includes('소환할 아군 전장 칸')) return '빈 전장 칸 없음';
  if (text.includes('프로젝트의 제약')) return '프로젝트 소환 제한';
  if (text.includes('이미 진행 중') || text.includes('프로젝트 슬롯')) return '프로젝트 사용 중';
  if (text.includes('프로젝트를 시작하려면')) return '전장 정리 필요';
  if (text.includes('착수해야')) return '프로젝트 착수 필요';
  if (text.includes('장착 조건') || text.includes('장착할 수')) return '장착 대상 없음';
  if (text.includes('적 장비')) return '적 장비 없음';
  if (text.includes('상처 입은')) return '상처 입은 대상 없음';
  if (text.includes('중독된')) return '중독 대상 없음';
  if (text.includes('연결된')) return '연결 대상 없음';
  if (text.includes('무덤')) return '무덤 대상 없음';
  if (text.includes('유폐 공간')) return '유폐 대상 없음';
  if (text.includes('대상') && (text.includes('없') || text.includes('선택'))) return '유효 대상 없음';
  if (text.includes('내 턴') || text.includes('상대 턴')) return '내 턴이 아님';
  if (text.includes('행동') || text.includes('처리')) return '효과 처리 중';
  if (text.includes('이미 영웅 능력을 사용')) return '이번 턴 사용 완료';
  if (text.includes('최대 생명력')) return '회복 대상 없음';
  if (text.includes('입회 조건')) return '입회 조건 미달';
  if (text.includes('기술 레벨')) return '기술 레벨 부족';
  if (text.includes('협회 카드')) return '협회 기록 부족';
  if (text.includes('단서 기록')) return '단서 기록 부족';
  if (text.includes('꺼지지 않는 불씨')) return '불씨 조건 미달';
  if (text.includes('공격 횟수') || text.includes('이번 턴 공격')) return '공격 조건 미달';
  if (text.includes('유일')) return '유일 카드 제한';
  if (text.includes('손패')) return '손패 조건 미달';
  if (text.includes('이상 필요') || text.includes('이하여야') || text.includes('미만이어야')) return '사용 조건 미달';
  return text.replace(/[.!?。]+$/g, '').slice(0, 18);
}

export function statusVisualDescriptor(statusId, value) {
  const state = normalizeStatusState(value, statusId);
  if (!state || state.stacks <= 0 || state.duration === 0) return null;
  const definition = statusDefinition(statusId);
  const visual = STATUS_VISUALS[statusId] || { icon: '◆', tone: 'generic' };
  const duration = state.duration === null ? '' : statusId === 'cooling' ? ` · 턴 종료 ${state.duration}회` : ` · ${state.duration}턴`;
  const valueText = statusId === 'technologyProgress'
    ? `${state.stacks}/3`
    : statusId === 'cooling' && state.duration !== null
      ? String(state.duration)
      : definition.stackable ? String(state.stacks) : '';
  return {
    id: statusId,
    icon: visual.icon,
    tone: visual.tone,
    label: definition.label,
    valueText,
    title: `${definition.label}${definition.stackable ? ` ${state.stacks}중첩` : ''}${duration}`,
    description: MECHANIC_GLOSSARY[definition.label] || `${definition.label} 상태입니다.`,
    stacks: state.stacks,
    duration: state.duration,
  };
}

const UNITED_STAR_POSITION_LABELS = Object.freeze({
  1: Object.freeze({ label: '멤버 소환', title: '1번 칸: 전용 칸이 빈 무작위 엔지니어 하트 최대 둘을 덱에서 소환합니다.' }),
  2: Object.freeze({ label: '적 8 피해', title: '2번 칸: 선택한 적 하수인 하나에게 피해를 8 줍니다.' }),
  3: Object.freeze({ label: '보호막·회복', title: '3번 칸: 모든 아군에게 보호막을 부여하고 내 영웅을 5 회복합니다.' }),
  4: Object.freeze({ label: '적 전체 4', title: '4번 칸: 모든 적 하수인에게 피해를 4 줍니다.' }),
  5: Object.freeze({ label: '카드 3장', title: '5번 칸: 카드 3장을 뽑습니다.' }),
  6: Object.freeze({ label: '강화·돌진', title: '6번 칸: 아군 엔지니어 하트를 강화하고 추가 공격 기회와 돌진을 부여합니다.' }),
});

export function positionSlotGuide(card, controllerSlotNumber) {
  if (!card || !Number.isInteger(controllerSlotNumber)) return null;
  if (card.id === 'principia-engineer-heart-united-star') {
    const entry = UNITED_STAR_POSITION_LABELS[controllerSlotNumber];
    return entry ? { tone: 'choice', ...entry } : null;
  }
  if (Number.isInteger(Number(card.engineerHeartSlot))) {
    const required = Number(card.engineerHeartSlot);
    return controllerSlotNumber === required
      ? { tone: 'recommended', label: '전용 위치', title: `${required}번 전용 칸입니다. 이 칸에서 위치 효과가 활성화됩니다.` }
      : { tone: 'warning', label: `전용 ${required}번`, title: `${required}번이 아닌 칸에서는 이 카드의 위치 효과가 비활성화됩니다.` };
  }
  if (card.id === 'principia-missionary-joshua') {
    return { tone: 'choice', label: '좌·우·정면', title: '놓을 칸에 따라 왼쪽 아군, 오른쪽 아군, 마주 보는 적에게 서로 다른 효과를 줍니다.' };
  }
  if ((card.tags || []).includes('position')) {
    return { tone: 'choice', label: '위치 효과', title: '소환 위치에 따라 효과가 달라지는 하수인입니다.' };
  }
  return null;
}

export function unitPoisonForecast(unit) {
  const poison = normalizeStatusState(unit?.statuses?.poison, 'poison');
  if (!unit || !poison || poison.stacks <= 0) return null;
  const blocked = (unit.tags || []).includes('immune') || (unit.tags || []).includes('shield');
  const damage = poison.stacks;
  return {
    damage,
    lethal: !blocked && Number(unit.health || 0) > 0 && damage >= Number(unit.health || 0),
    blocked,
    text: blocked ? `다음 중독 피해 ${damage} (현재 보호됨)` : `다음 중독 피해 ${damage}`,
  };
}
const DECK_HISTORY_LIMIT = 40;

const GAME_MODES = Object.freeze([
  { id: 'practice', label: '연습전', difficulty: 'easy', turnTime: 0, icon: '◇', description: '시간 제한 없이 입문 AI와 카드 사용법을 익힙니다.' },
  { id: 'standard', label: '일반전', difficulty: 'normal', turnTime: 75, icon: '✦', description: '표준 AI와 균형 잡힌 속도로 대전합니다.' },
  { id: 'elite', label: '정예전', difficulty: 'hard', turnTime: 75, icon: '◆', description: '마무리 기회과 교환을 엄격하게 계산하는 정예 AI에 도전합니다.' },
]);
const AI_DIFFICULTY_LABELS = Object.freeze({ easy: '입문', normal: '표준', hard: '정예', hellfire: '지옥불' });
const AI_DIFFICULTY_DESCRIPTIONS = Object.freeze({
  easy: '기본적인 카드 사용과 공격을 수행하지만, 복잡한 연계와 마무리 기회을 자주 놓칩니다.',
  normal: '덱의 핵심 기믹과 일반적인 교환을 활용하는 기본 권장 난이도입니다.',
  hard: '마무리 기회, 가치 교환, 핵심 카드 보존을 더 엄격하게 판단합니다. 숨겨진 정보는 보지 않습니다.',
  hellfire: '공개된 카드와 전술을 기억하고, 선택한 지옥불 덱의 핵심 연계와 보존 우선순위를 계산합니다. 비공개 정보는 보지 않습니다.',
});
export const BATTLE_THEME_OPTIONS = Object.freeze([
  Object.freeze({ id: 'cathedral', label: '기본 성당', description: '현재의 자주색 성당과 세력별 광원을 유지합니다.' }),
  Object.freeze({ id: 'midnight', label: '심야 청색', description: '차가운 남청색과 은빛 광원으로 전장을 정돈합니다.' }),
  Object.freeze({ id: 'archive', label: '황동 서고', description: '고목과 황동을 연상시키는 갈색·금색 전장입니다.' }),
  Object.freeze({ id: 'mist', label: '안개 숲', description: '저채도 녹회색과 옅은 안개가 감도는 전장입니다.' }),
  Object.freeze({ id: 'hellfire', label: '지옥불', description: '검붉은 연기와 잔불이 흐르는 불길한 전장입니다.' }),
]);
const BATTLE_THEME_IDS = Object.freeze(BATTLE_THEME_OPTIONS.map(theme => theme.id));
const STARTING_PLAYER_OPTIONS = Object.freeze([
  ['random', '무작위'],
  ['player', '내가 선공'],
  ['enemy', '상대가 선공'],
]);
const FACTION_SHOWCASE = Object.freeze([
  { id: 'empire', sigil: '⚔', name: '제국', text: '군단과 장비, 무인과 동양 계통 전술을 포괄합니다.' },
  { id: 'tower', sigil: '◈', name: '마탑', text: '마탑과 혈족 등 마도연맹 소속 마법 집단을 포괄합니다.' },
  { id: 'cult', sigil: '✧', name: '교단', text: '스우메와 세리아를 비롯한 여러 신격의 교단을 포괄합니다.' },
  { id: 'principia', sigil: '⚙', name: '프린키피아', text: '기술자와 기계, 시제품과 기술 단계 전략을 사용합니다.' },
  { id: 'neutral', sigil: '◇', name: '중립', text: '협회와 범용 세력으로 구성되며 다른 세력도 중립 카드를 사용할 수 있습니다.' },
]);

const AI_FACTION_ORDER = Object.freeze(['empire', 'tower', 'cult', 'principia', 'neutral']);
const AI_FACTION_PROFILES = Object.freeze({
  empire: Object.freeze({ sigil: '⚔', summary: '전열 · 장비 · 연속 공격' }),
  tower: Object.freeze({ sigil: '◈', summary: '주문 · 혈족 · 유폐' }),
  cult: Object.freeze({ sigil: '✧', summary: '중독 · 연결 · 불씨' }),
  principia: Object.freeze({ sigil: '⚙', summary: '기술 진보 · 기계 · 공성' }),
  neutral: Object.freeze({ sigil: '◇', summary: '협회 · 단서 · 범용 대응' }),
});

const ARCHETYPE_FILTER_OPTIONS = Object.freeze({
  empire: [['all', '모든 제국 카드'], ['empire-equipment', '장비'], ['empire-martial', '무인·연계'], ['empire-assault', '돌격·공격'], ['empire-defense', '친위대·방어'], ['empire-haran', '검객 하란·고독·일기토']],
  tower: [['all', '모든 마탑 카드'], ['tower-research', '마탑 연구'], ['tower-bloodline', '혈족'], ['tower-hanna', '트릭스터 한나·유폐'], ['tower-spell', '주문'], ['tower-defense', '방벽·회복']],
  cult: [['all', '모든 교단 카드'], ['cult-suwume', '스우메'], ['cult-seria', '세리아'], ['cult-krapadila', '크라파딜라·불꽃'], ['cult-poison', '중독·폭독'], ['cult-link', '연결·봉합']],
  principia: [['all', '모든 프린키피아 카드'], ['principia-progress', '기술 진보'], ['principia-automata', '자동인형·부품'], ['principia-prototype', '시제품'], ['principia-machine', '기계·완성 보상'], ['principia-siege', '중장기계·수복']],
  neutral: [['all', '모든 중립 카드'], ['neutral-association', '협회'], ['neutral-general', '범용 중립'], ['neutral-control', '제거·방어'], ['neutral-value', '카드 뽑기·가치'], ['neutral-detective', '닐스 보어·단서']],
});

const hasAnyTag = (card, tags) => tags.some(tag => (card?.tags || []).includes(tag));
const isLeadCard = card => (card?.tags || []).includes('lead');
const isUniqueCard = card => (card?.tags || []).includes('unique');
const countTaggedCardsInDeck = (data, deck, tag) => (deck?.cards || []).reduce((sum, entry) => {
  const definition = data.cards.find(candidate => candidate.id === entry.cardId);
  return sum + ((definition?.tags || []).includes(tag) ? entry.count : 0);
}, 0);

function cardVisualKind(card) {
  const isLead = isLeadCard(card);
  const isUnique = isUniqueCard(card);
  if (card?.type === 'unit') return isLead ? 'lead-unit' : isUnique ? 'unique-unit' : 'unit';
  if (card?.type === 'spell') return 'spell';
  if (card?.type === 'equipment') return 'equipment';
  if (card?.type === 'project') return 'project';
  return 'card';
}

function cardVisualLabel(card) {
  return ({
    'lead-unit': '주역 하수인',
    'unique-unit': '유일 하수인',
    unit: '하수인',
    spell: '주문',
    equipment: '장비',
    project: '프로젝트',
    card: '카드',
  })[cardVisualKind(card)] || '카드';
}

function cardSigil(card) {
  return ({
    'lead-unit': '✹',
    'unique-unit': '✦',
    unit: '⚔',
    spell: '✧',
    equipment: '⛭',
    project: '◈',
    card: '◇',
  })[cardVisualKind(card)] || '◇';
}

export function cardMatchesArchetypeFilter(card, filter = 'all') {
  if (!card || filter === 'all') return true;
  const tags = new Set(card.tags || []);
  switch (filter) {
    case 'empire-equipment': return card.type === 'equipment' || hasAnyTag(card, ['equipment', 'branch-equipment']);
    case 'empire-martial': return hasAnyTag(card, ['martial', 'combo', 'stance']);
    case 'empire-assault': return tags.has('empire') && hasAnyTag(card, ['rush', 'charge', 'tempo', 'finisher', 'attack', 'buff']);
    case 'empire-defense': return tags.has('empire') && hasAnyTag(card, ['taunt', 'shield', 'defense', 'healing']);
    case 'empire-haran': return hasAnyTag(card, ['haran', 'duelist', 'solitude']);
    case 'tower-research': return tags.has('tower');
    case 'tower-bloodline': return tags.has('bloodline');
    case 'tower-spell': return card.type === 'spell' || hasAnyTag(card, ['spell', 'research']);
    case 'tower-defense': return hasAnyTag(card, ['taunt', 'shield', 'defense', 'healing', 'repair']);
    case 'cult-suwume': return tags.has('suwume');
    case 'cult-seria': return tags.has('seria');
    case 'cult-krapadila': return hasAnyTag(card, ['krapadila', 'eternal-flame', 'dragon']);
    case 'tower-hanna': return hasAnyTag(card, ['hanna', 'exile', 'recovery']);
    case 'cult-poison': return hasAnyTag(card, ['poison', 'explosive-poison', 'suwume']);
    case 'cult-link': return hasAnyTag(card, ['link', 'repair', 'seria']);
    case 'principia-progress': return hasAnyTag(card, ['progress', 'upgrade']);
    case 'principia-automata': return hasAnyTag(card, ['automaton', 'part', 'swarm']);
    case 'principia-prototype': return hasAnyTag(card, ['prototype', 'engineer']);
    case 'principia-machine': return hasAnyTag(card, ['machine', 'payoff', 'finisher']);
    case 'principia-siege': return hasAnyTag(card, ['siege', 'repair']);
    case 'neutral-association': return tags.has('association') || hasAnyTag(card, ['admission', 'audit']);
    case 'neutral-general': return tags.has('neutral') && !tags.has('association');
    case 'neutral-control': return hasAnyTag(card, ['removal', 'defense', 'taunt', 'shield', 'cleanse', 'equipment-hate', 'link-hate']);
    case 'neutral-value': return hasAnyTag(card, ['draw', 'value', 'search', 'discover', 'graveyard']);
    case 'neutral-detective': return hasAnyTag(card, ['detective', 'clue']);
    default: return true;
  }
}

export function deckCompositionSummary(data, deck) {
  const summary = {
    total: 0,
    uniqueCards: 0,
    averageCost: 0,
    totalCost: 0,
    typeCounts: { unit: 0, spell: 0, equipment: 0, project: 0 },
    leadCards: 0,
    curve: Array(8).fill(0),
  };
  if (!deck || !Array.isArray(deck.cards)) return summary;
  for (const row of deck.cards) {
    const card = data.cards.find(candidate => candidate.id === row.cardId);
    const count = Math.max(0, Number(row.count) || 0);
    if (!card || !count) continue;
    const cost = Math.max(0, Number(card.cost) || 0);
    summary.total += count;
    summary.uniqueCards += 1;
    summary.totalCost += cost * count;
    if (card.type in summary.typeCounts) summary.typeCounts[card.type] += count;
    if ((card.tags || []).includes('lead')) summary.leadCards += count;
    summary.curve[Math.min(7, Math.floor(cost))] += count;
  }
  summary.averageCost = summary.total ? summary.totalCost / summary.total : 0;
  return summary;
}

export function cardMatchesDeckFilters(card, { type = 'all', cost = 'all', set = 'all' } = {}) {
  if (type !== 'all' && card.type !== type) return false;
  if (set === 'v053' && !(card.tags || []).includes('set-v053')) return false;
  if (set === 'v054' && !(card.tags || []).includes('set-v054')) return false;
  if (set === 'v0541' && !(card.tags || []).includes('set-v0541')) return false;
  if (set === 'v077' && !(card.tags || []).includes('set-v077')) return false;
  if (set === 'v056' && !(card.tags || []).includes('set-v056')) return false;
  const cardCost = Math.max(0, Number(card.cost) || 0);
  if (cost === '0-1') return cardCost <= 1;
  if (cost === '7+') return cardCost >= 7;
  if (/^[2-6]$/.test(String(cost))) return cardCost === Number(cost);
  return true;
}

export function cardMatchesDeckSearch(card, rawTerm = '', searchIndex = null) {
  return cardMatchesSearch(card, rawTerm, searchIndex);
}

export const RESPONSIVE_LAYOUT_MODES = Object.freeze(['wide', 'normal', 'compact-height', 'narrow', 'safe-scroll']);
export const UI_SCALE_OPTIONS = Object.freeze(['auto', 'small', 'normal', 'large']);
export const QUICK_PEEK_DELAYS = Object.freeze([0, 250, 500, 800]);
// v0.72.0에서 잘못 붙은 공개 이름을 사용하는 외부 도구와의 호환용 별칭입니다.
export const STATUS_TOOLTIP_DELAYS = QUICK_PEEK_DELAYS;

export function readUiPreference(storage, key, fallback, normalize, recovery = []) {
  try {
    const raw = storage?.getItem?.(key);
    if (raw === null || raw === undefined || raw === '') return fallback;
    const value = normalize(raw);
    if (value !== null && value !== undefined) return value;
    recovery.push(`${key} 설정을 기본값으로 복구했습니다.`);
    storage?.removeItem?.(key);
  } catch {
    recovery.push(`${key} 설정을 읽지 못해 기본값을 사용합니다.`);
  }
  return fallback;
}

export function migrateQuickPeekDelayPreference(storage) {
  const nextKey = 'magia-tcg-battle-quick-peek-delay';
  const legacyKey = 'magia-tcg-status-tooltip-delay';
  try {
    if (storage?.getItem?.(nextKey) === null && storage?.getItem?.(legacyKey) !== null) {
      storage.setItem?.(nextKey, storage.getItem(legacyKey));
      storage.removeItem?.(legacyKey);
      return true;
    }
  } catch {}
  return false;
}

export function uiScaleMultiplier(value = 'auto') {
  return ({ small: .9, normal: 1, large: 1.1 })[value] || 1;
}

export function resolveResponsiveLayout(width = 1536, height = 864) {
  const viewportWidth = Math.max(320, Number(width) || 1536);
  const viewportHeight = Math.max(320, Number(height) || 864);
  const smallWidth = viewportWidth < 1024;
  const smallHeight = viewportHeight < 720;
  const narrow = viewportWidth < 1280;
  const compactHeight = viewportHeight < 900;
  const safeScroll = smallWidth || smallHeight;
  const wide = viewportWidth >= 1600 && viewportHeight >= 1000;
  const mode = safeScroll ? 'safe-scroll' : narrow ? 'narrow' : compactHeight ? 'compact-height' : wide ? 'wide' : 'normal';
  const rawScale = Math.min(viewportWidth / 1536, viewportHeight / 864);
  const scaleCeiling = wide ? 1.1 : 1;
  const scale = Math.max(.72, Math.min(scaleCeiling, rawScale));
  return { mode, width: viewportWidth, height: viewportHeight, scale, smallWidth, smallHeight, narrow, compactHeight, safeScroll, wide };
}


export function resolveBattleSpaceMetrics(handCount = 0, width = 1536, height = 864, mode = null) {
  const count = Math.max(0, Math.min(10, Math.trunc(Number(handCount) || 0)));
  const viewportWidth = Math.max(320, Number(width) || 1536);
  const viewportHeight = Math.max(320, Number(height) || 864);
  const layoutMode = RESPONSIVE_LAYOUT_MODES.includes(mode) ? mode : resolveResponsiveLayout(viewportWidth, viewportHeight).mode;
  const profile = {
    wide: { rowMin: 250, rowMax: 286, rowRatio: .22, slotMin: 120, slotMax: 190, slotRatio: .09, widths: [168,164,158,150,142,134,128,118,110,102], gap: 10 },
    normal: { rowMin: 232, rowMax: 252, rowRatio: .27, slotMin: 94, slotMax: 160, slotRatio: .09, widths: [146,144,140,134,126,118,110,102,94,88], gap: 8 },
    'compact-height': { rowMin: 180, rowMax: 220, rowRatio: .25, slotMin: 68, slotMax: 136, slotRatio: .082, widths: [112,112,108,104,98,92,86,80,74,68], gap: 6 },
    narrow: { rowMin: 232, rowMax: 248, rowRatio: .26, slotMin: 88, slotMax: 148, slotRatio: .095, widths: [134,132,128,122,114,106,100,94,88,82], gap: 7 },
    'safe-scroll': { rowMin: 180, rowMax: 220, rowRatio: .25, slotMin: 68, slotMax: 138, slotRatio: .105, widths: [122,120,116,110,104,98,92,86,80,74], gap: 6 },
  }[layoutMode];
  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  const handRowHeight = Math.round(clamp(viewportHeight * profile.rowRatio, profile.rowMin, profile.rowMax));
  const estimatedHeroArtHeight = layoutMode === 'wide' || layoutMode === 'normal'
    ? clamp(viewportHeight * .14, 160, 190)
    : layoutMode === 'narrow' ? 154 : clamp(viewportHeight * .14, 100, 128);
  const estimatedHeroCommandHeight = estimatedHeroArtHeight + (layoutMode === 'wide' || layoutMode === 'normal' ? 45 : 41);
  const estimatedBoardHeight = Math.max(480, viewportHeight - 80);
  const zoneSpace = Math.max(280, estimatedBoardHeight - 54);
  const enemyZoneHeight = zoneSpace * .46;
  const humanZoneHeight = zoneSpace * .54;
  const enemySlotHeight = enemyZoneHeight - estimatedHeroCommandHeight - 20;
  const humanSlotHeight = humanZoneHeight - handRowHeight - 34;
  const heightLimitedSlotWidth = Math.floor(Math.max(40, Math.min(enemySlotHeight, humanSlotHeight)) * 5 / 7);
  const slotWidth = Math.round(clamp(Math.min(viewportWidth * profile.slotRatio, heightLimitedSlotWidth), profile.slotMin, profile.slotMax));
  const targetCardWidth = profile.widths[Math.max(0, count - 1)] || profile.widths[0];
  const cardWidth = Math.min(targetCardWidth, Math.floor((handRowHeight - 18) / 1.28));
  const cardHeight = Math.min(
    handRowHeight - 14,
    Math.max(Math.round(cardWidth * 1.42), Math.round(handRowHeight * .68)),
  );
  return {
    mode: layoutMode,
    handCount: count,
    handRowHeight,
    cardWidth,
    cardHeight,
    gap: profile.gap,
    slotWidth,
    align: 'fan',
  };
}

export function isBattlefieldBackgroundClick(target) {
  const interactive = target?.closest?.('.card, button, .hero, .slot:not(.empty), .slot.slot-actionable, .target-prompt, .action-preview, .combat-preview, .battle-decision-rail, .zone-inspector-panel');
  return !interactive;
}


export function orderedDecksForSelection(decks = []) {
  return [...(decks || [])]
    .map((deck, index) => ({ deck, index }))
    .sort((left, right) => {
      const a = left.deck || {};
      const b = right.deck || {};
      if (Boolean(a.official) !== Boolean(b.official)) return a.official ? 1 : -1;
      if (!a.official) {
        const aTime = Date.parse(a.updatedAt || a.createdAt || '') || 0;
        const bTime = Date.parse(b.updatedAt || b.createdAt || '') || 0;
        if (aTime !== bTime) return bTime - aTime;
        return right.index - left.index;
      }
      return String(inferDeckFaction(a)).localeCompare(String(inferDeckFaction(b)))
        || String(a.name || '').localeCompare(String(b.name || ''), 'ko')
        || left.index - right.index;
    })
    .map(entry => entry.deck);
}

export function playerDecksForSelection(decks = []) {
  const ordered = orderedDecksForSelection(decks);
  const userDecks = ordered.filter(deck => !deck?.official && deck?.systemOpponent !== true);
  const starterDecks = AI_FACTION_ORDER
    .flatMap(faction => ordered.filter(deck => deck?.official && deck?.retiredOfficial !== true && deck?.starterRecommended === true && inferDeckFaction(deck) === faction));
  return [...userDecks, ...starterDecks];
}

export function aiOpponentDecksForSelection(decks = []) {
  const ordered = orderedDecksForSelection(decks).filter(deck => deck?.official === true && deck?.retiredOfficial !== true && deck?.aiOpponent !== false);
  return AI_FACTION_ORDER.flatMap(faction => ordered.filter(deck => inferDeckFaction(deck) === faction));
}

export function userAiOpponentDecksForSelection(decks = []) {
  return orderedDecksForSelection(decks).filter(deck => deck?.official !== true && deck?.systemOpponent !== true);
}

export function hellfireOpponentDecksForSelection(decks = []) {
  return orderedDecksForSelection(decks).filter(deck => deck?.systemOpponent === true && deck?.hellfireOpponent === true);
}

export function officialDeckNameParts(deck) {
  const name = String(deck?.name || '이름 없는 덱');
  if (!(deck?.official || deck?.systemOpponent) || !name.includes(':')) return { signature: name, archetype: '' };
  const [signature, ...rest] = name.split(':');
  return { signature: signature.trim(), archetype: rest.join(':').trim() };
}

export function deckShareRows(data, deck) {
  const typeOrder = ['unit', 'spell', 'project', 'equipment'];
  const typeRank = new Map(typeOrder.map((type, index) => [type, index]));
  return (deck?.cards || [])
    .map(row => ({
      card: data?.cards?.find(card => card.id === row.cardId) || null,
      count: Number(row.count) || 0,
    }))
    .filter(entry => entry.card && entry.count > 0)
    .sort((a, b) => (typeRank.get(a.card.type) ?? 99) - (typeRank.get(b.card.type) ?? 99)
      || Number(a.card.cost || 0) - Number(b.card.cost || 0)
      || String(a.card.name || '').localeCompare(String(b.card.name || ''), 'ko'));
}

export function formatDeckShareText(data, deck) {
  if (!deck) return '';
  const hero = resolveDeckHero(deck, data);
  const faction = FACTION_LABELS[inferDeckFaction(deck)] || inferDeckFaction(deck);
  const rows = deckShareRows(data, deck);
  const total = rows.reduce((sum, entry) => sum + entry.count, 0);
  const lines = [
    `# ${deck.name}`,
    `${faction} · ${hero?.name || '영웅 없음'} · ${total}/${data?.settings?.maxDeckSize || 30}장`,
    '',
  ];
  let priorType = null;
  for (const entry of rows) {
    if (entry.card.type !== priorType) {
      if (priorType !== null) lines.push('');
      lines.push(`[${CARD_TYPE_LABELS[entry.card.type] || entry.card.type}]`);
      priorType = entry.card.type;
    }
    lines.push(`${entry.count}x ${entry.card.cost}코스트 ${entry.card.name}`);
  }
  return lines.join('\n');
}

export class AppUI {
  constructor(root, nav, data) {
    this.root = root;
    this.nav = nav;
    this.utilityNav = (typeof document !== 'undefined' ? document.querySelector?.('#utility-nav') : null);
    this.data = data;
    this.runtimeAssetFallbacks = new Map();
    this.assetProbeState = new Map();
    this.assetFallbackFailures = new Map();
    this.assetFallbackRenderQueued = false;
    this.cardReferenceIndex = createCardReferenceIndex(this.data.cards || []);
    this.cardSearchIndex = createCardSearchIndex(this.data.cards || [], {
      tagLabels: TAG_LABELS,
      typeLabels: CARD_TYPE_LABELS,
      factionLabel: card => FACTION_LABELS[inferCardFaction(card)] || inferCardFaction(card),
      referenceIndex: this.cardReferenceIndex,
    });
    this.profile = loadPlayerProfile();
    this.allianceDraft = null;
    this.allianceReturnView = 'home';
    this.allianceArtPicker = null;
    this.allianceTemporaryLocalKeys = new Set();
    this.allianceLocalObjectUrls = new Map();
    this.allianceExporting = false;
    const savedAllianceExportScale = Number(globalThis.localStorage?.getItem?.('magia-tcg-profile-card-export-scale'));
    this.allianceExportScale = ALLIANCE_EXPORT_SIZES.some(option => option.scale === savedAllianceExportScale) ? savedAllianceExportScale : 2;
    this.profileDraft = null;
    this.profileReturnView = 'home';
    this.settingsReturnView = 'home';
    this.tutorial = new TutorialController({ onProgress: progress => this.syncTutorialProfile(progress) });
    this.tutorialResult = null;
    this.view = (typeof window !== 'undefined' && typeof document !== 'undefined') ? 'title' : 'home';
    this.engine = null;
    const initialPlayerDeck = playerDecksForSelection(data.decks)[0] || null;
    this.gameSetup = {
      playerDeck: initialPlayerDeck?.id || null,
      enemyDeck: null,
    };
    this.opponentFaction = null;
    this.opponentSource = 'official';
    this.preferenceRecovery = [];
    const preferenceStorage = globalThis.localStorage;
    this.gameMode = readUiPreference(preferenceStorage, 'magia-tcg-game-mode', 'standard', value => GAME_MODES.some(mode => mode.id === value) ? value : null, this.preferenceRecovery);
    this.aiDifficulty = localStorage.getItem('magia-tcg-ai-difficulty') || (GAME_MODES.find(mode => mode.id === this.gameMode)?.difficulty || 'normal');
    if (!AI_DIFFICULTY_LABELS[this.aiDifficulty]) this.aiDifficulty = 'normal';
    this.startingPlayerPreference = localStorage.getItem('magia-tcg-starting-player') || 'random';
    if (!STARTING_PLAYER_OPTIONS.some(([id]) => id === this.startingPlayerPreference)) this.startingPlayerPreference = 'random';
    this.lastStartingPlayer = null;
    this.matchDeckEditContext = null;
    this.pendingTarget = null;
    this.actionFlow = null;
    this.actionFlowSteps = [];
    this.actionAnchorSnapshot = null;
    this.actionFlowSourceKey = null;
    this.actionFlowSequence = 0;
    this.targetRequestSequence = 0;
    this.preselectedTargetIds = [];
    this.playPreview = null;
    this.activeActionSource = null;
    this.summonPlacement = null;
    this.dragPayload = null;
    this.dragGuideElement = null;
    this.matchIntro = null;
    this.matchIntroTimer = null;
    this.mulliganSelection = new Set();
    this.surrenderPrompt = false;
    this.presentation = null;
    this.effectResolution = null;
    this.replaying = false;
    this.replayStarting = false;
    this.lastReplay = null;
    this.replaySession = null;
    this.replayReturnState = null;
    this.replayNotice = null;
    this.replaySaveDecisionSeed = null;
    this.replaySavedSeed = null;
    this.combatLogNotice = null;
    this.replayPlaybackRate = readUiPreference(preferenceStorage, 'magia-tcg-replay-speed', 1, value => [0.5, 1, 1.5, 2].includes(Number(value)) ? Number(value) : null, this.preferenceRecovery);
    this.animationSpeed = readUiPreference(preferenceStorage, 'magia-tcg-animation-speed', 1, value => [0.25, 0.55, 0.75, 1, 1.35].includes(Number(value)) ? Number(value) : null, this.preferenceRecovery);
    this.uiScalePreference = readUiPreference(preferenceStorage, 'magia-tcg-ui-scale', 'auto', value => UI_SCALE_OPTIONS.includes(value) ? value : null, this.preferenceRecovery);
    this.battleThemePreference = readUiPreference(preferenceStorage, 'magia-tcg-battle-theme', 'cathedral', value => BATTLE_THEME_IDS.includes(value) ? value : null, this.preferenceRecovery);
    this.battleQuickPeekEnabled = readUiPreference(preferenceStorage, 'magia-tcg-battle-quick-peek', true, value => value === '1' ? true : value === '0' ? false : null, this.preferenceRecovery);
    migrateQuickPeekDelayPreference(preferenceStorage);
    this.battleQuickPeekDelay = readUiPreference(preferenceStorage, 'magia-tcg-battle-quick-peek-delay', 250, value => QUICK_PEEK_DELAYS.includes(Number(value)) ? Number(value) : null, this.preferenceRecovery);
    this.handSortPreference = readUiPreference(preferenceStorage, 'magia-tcg-hand-sort', 'arrival', value => HAND_SORT_IDS.includes(value) ? value : null, this.preferenceRecovery);
    {
      this.turnTimeSeconds = readUiPreference(preferenceStorage, 'magia-tcg-turn-time', Number(data.settings.turnTimeSeconds ?? 75), value => {
        const number = Number(value);
        return Number.isFinite(number) && number >= 0 && number <= 600 ? number : null;
      }, this.preferenceRecovery);
    }
    // v0.60.0부터 일반 대전의 후공 보상은 마나 결정 1장으로 고정한다.
    // 과거 실험 설정이 남아 있어도 실제 대전 규칙을 덮어쓰지 않는다.
    localStorage.removeItem('magia-tcg-second-player-bonus');
    this.secondPlayerBonus = 'manaToken';
    this.turnClock = { key: null, remainingMs: this.turnTimeSeconds * 1000, lastTick: null, timingOut: false };
    this.balanceStats = null;
    this.balanceProgress = null;
    this.balanceRunning = false;
    this.cardAnalytics = null;
    this.cardAnalyticsProgress = null;
    this.cardAnalyticsRunning = false;
    this.cardAnalyticsSort = 'playImpact';
    this.projectAnalytics = null;
    this.projectAnalyticsProgress = null;
    this.projectAnalyticsRunning = false;
    this.zoneInspector = null;
    this.cardInspector = null;
    this.battleInspectionAnchor = null;
    this.pendingViewportRestore = null;
    const initialRepairReport = consumeDataRepairReport(data);
    const startupRecoveryReport = [...initialRepairReport, ...this.preferenceRecovery];
    this.startupRecoveryNotice = startupRecoveryReport.length
      ? { type: 'success', text: `저장 데이터 자동 복구: ${startupRecoveryReport.join(' ')}` }
      : null;
    this.deckEditorMessage = this.startupRecoveryNotice ? { ...this.startupRecoveryNotice } : null;
    this.deckCreation = null;
    this.deckEditHistory = new Map();
    this.deckBrowserFilters = { search: '', scope: 'all', type: 'all', cost: 'all', archetype: 'all', set: 'all', sort: 'cost' };
    this.deckShareStyle = readUiPreference(preferenceStorage, 'magia-tcg-deck-share-style', 'compact', value => ['compact', 'detailed'].includes(value) ? value : null, this.preferenceRecovery);
    this.deckShareLayout = readUiPreference(preferenceStorage, 'magia-tcg-deck-share-layout', 'single', value => ['single', 'pages'].includes(value) ? value : null, this.preferenceRecovery);
    this.deckShareExporting = false;
    this.deckPoolSelectedCardId = null;
    this.deckEditorViewportState = null;
    this.testLab = null;
    this.artStudio = createArtworkStudioState(this.data);
    this.soundStudio = createSoundStudioState();
    this.deckLibraryTab = localStorage.getItem('magia-tcg-deck-library-tab') || 'my';
    if (!['my', 'official', 'catalog'].includes(this.deckLibraryTab)) this.deckLibraryTab = 'my';
    this.battleTopbarCollapsed = readUiPreference(preferenceStorage, 'magia-tcg-battle-topbar-collapsed', true, value => value === '1' ? true : value === '0' ? false : null, this.preferenceRecovery);
    this.matchSetupAdvanced = localStorage.getItem('magia-tcg-match-advanced') === '1';
    this.helpReturnView = 'home';
    this.catalogState = {
      search: '',
      faction: 'all',
      type: 'all',
      cost: 'all',
      rarity: 'all',
      availability: 'collectible',
      selectedCardId: this.data.cards.find(card => card.collectible !== false)?.id || this.data.cards[0]?.id || null,
    };
    this.catalogArtViewer = null;
    this.heroPowerInspector = null;
    this.heroInspector = null;
    this.deckInspector = null;
    this.battleQuickPeekNode = null;
    this.mechanicTooltipNode = null;
    this.mechanicTooltipAnchor = null;
    this.battleSidebarOpen = false;
    this.layoutProfile = resolveResponsiveLayout(globalThis.innerWidth, globalThis.innerHeight);
    this.layoutResizeFrame = null;
    this.soloRecord = this.loadSoloRecord();
    this.lastRecordedMatchSeed = null;
    this.audio = new GameAudio();
    this.recentActions = [];
    this.combatPreview = null;
    this.logFocus = null;
    this.combatLogOpen = false;
    this.combatLogOrder = readUiPreference(preferenceStorage, 'magia-tcg-combat-log-order', 'newest', value => ['newest', 'chronological'].includes(value) ? value : null, this.preferenceRecovery);
    this.combatHistory = [];
    this.combatHistorySequence = 0;
    this.currentCombatHistoryEntry = null;
    this.combatLogSelectionId = null;
    this.combatLogScrollTop = 0;
    this.statusInspector = null;
    this.heroSpeech = null;
    this.heroSpeechTimer = null;
    this.endTurnWarning = false;
    this.audioUnlocked = false;
    const mechanicEventRoot = typeof document !== 'undefined' && document.addEventListener ? document : this.root;
    if (mechanicEventRoot?.addEventListener) {
      this.mechanicTooltipEventRoot = mechanicEventRoot;
      mechanicEventRoot.addEventListener('pointerover', event => {
        const term = event.target?.closest?.('.mechanic-term');
        if (term) this.showMechanicTooltip(term, event);
      });
      mechanicEventRoot.addEventListener('pointermove', event => {
        if (this.mechanicTooltipAnchor && event.target?.closest?.('.mechanic-term') === this.mechanicTooltipAnchor) this.positionMechanicTooltip(event, this.mechanicTooltipAnchor);
      });
      mechanicEventRoot.addEventListener('pointerout', event => {
        const term = event.target?.closest?.('.mechanic-term');
        if (!term || term !== this.mechanicTooltipAnchor) return;
        if (event.relatedTarget && term.contains?.(event.relatedTarget)) return;
        this.hideMechanicTooltip();
      });
      mechanicEventRoot.addEventListener('focusin', event => {
        const term = event.target?.closest?.('.mechanic-term');
        if (term) this.showMechanicTooltip(term);
      });
      mechanicEventRoot.addEventListener('focusout', event => {
        const term = event.target?.closest?.('.mechanic-term');
        if (term && term === this.mechanicTooltipAnchor) this.hideMechanicTooltip();
      });
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      const unlockAudio = async () => {
        if (this.audioUnlocked) return;
        this.audioUnlocked = await this.audio.unlock();
        this.updateAudioScene();
      };
      window.addEventListener('pointerdown', unlockAudio, { passive: true });
      window.addEventListener('keydown', event => {
        unlockAudio();
        const activeTag = String(document?.activeElement?.tagName || '').toLowerCase();
        const editingText = ['input', 'textarea', 'select'].includes(activeTag);
        if (this.view === 'decks' && !editingText && (event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'z') {
          const deck = this.data.decks.find(candidate => candidate.id === this.deckEditorId);
          const changed = event.shiftKey ? this.redoDeckEdit(deck) : this.undoDeckEdit(deck);
          if (changed) event.preventDefault?.();
          return;
        }
        if (event.key !== 'Escape') return;
        if (this.catalogArtViewer) this.closeCatalogArtViewer();
        else if (this.combatLogOpen) this.closeCombatLog();
        else if (this.statusInspector) this.closeStatusInspector();
        else if (this.deckInspector) this.closeDeckInspector();
        else if (this.hasCancelableInteraction()) this.cancelInteractionSelection();
        else if (this.surrenderPrompt) { this.surrenderPrompt = false; this.render(); }
        else if (this.zoneInspector) { this.zoneInspector = null; this.render(); }
        else if (this.heroPowerInspector) this.clearHeroPowerInspection();
        else if (this.heroInspector) this.clearHeroInspection();
        else if (this.playPreview) { this.playPreview = null; this.render(); }
        else if (this.cardInspector) { this.cardInspector = null; this.render(); }
      });
      if (window.setInterval) this.turnTimerInterval = window.setInterval(() => this.tickTurnClock(), 250);
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', () => {
          this.turnClock.lastTick = Date.now();
          this.updateTurnTimerDom();
        });
      }
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('resize', () => {
        if (this.layoutResizeFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.layoutResizeFrame);
        const apply = () => { this.layoutResizeFrame = null; this.updateResponsiveLayout(); };
        this.layoutResizeFrame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(apply) : setTimeout(apply, 16);
      }, { passive: true });
    }
    this.updateResponsiveLayout();
    this.renderNav();
    this.render();
  }

  syncTutorialProfile(progress = this.tutorial?.progress) {
    if (!this.profile || !progress) return false;
    const complete = Array.isArray(progress.completed) && progress.completed.length >= TUTORIAL_CHAPTERS.length;
    const next = { ...this.profile, tutorialCompleted: complete, tutorialVersion: Number(progress.tutorialVersion) || 1 };
    try { this.profile = savePlayerProfile(next); } catch {}
    return complete;
  }

  playerName() { return this.profile?.nickname || DEFAULT_PLAYER_NAME; }

  playerEmblem() { return profileEmblem(this.profile); }

  updateResponsiveLayout() {
    const profile = resolveResponsiveLayout(globalThis.innerWidth, globalThis.innerHeight);
    this.layoutProfile = profile;
    const targets = [globalThis.document?.documentElement, globalThis.document?.body, this.root].filter(Boolean);
    const modeClasses = RESPONSIVE_LAYOUT_MODES.map(mode => `layout-${mode}`);
    const scaleClasses = UI_SCALE_OPTIONS.map(mode => `ui-scale-${mode}`);
    const scalePreference = UI_SCALE_OPTIONS.includes(this.uiScalePreference) ? this.uiScalePreference : 'auto';
    const resolvedScale = profile.scale * uiScaleMultiplier(scalePreference);
    const topbarNode = globalThis.document?.querySelector?.('.topbar');
    const topbarCollapsed = Boolean(topbarNode?.classList?.contains?.('topbar-hidden') || topbarNode?.classList?.contains?.('topbar-battle-collapsed'));
    const measuredTopbarHeight = topbarCollapsed ? 0 : Math.max(44, Math.round(topbarNode?.getBoundingClientRect?.().height || 56));
    for (const target of targets) {
      target.classList?.remove?.(...modeClasses, ...scaleClasses, 'layout-small-width', 'layout-small-height', 'layout-compact', 'layout-wide-screen');
      target.classList?.add?.(`layout-${profile.mode}`, `ui-scale-${scalePreference}`);
      if (profile.smallWidth) target.classList?.add?.('layout-small-width');
      if (profile.smallHeight) target.classList?.add?.('layout-small-height');
      if (profile.compactHeight) target.classList?.add?.('layout-compact');
      if (profile.wide) target.classList?.add?.('layout-wide-screen');
      if (target.dataset) {
        target.dataset.layoutMode = profile.mode;
        target.dataset.viewport = `${Math.round(profile.width)}x${Math.round(profile.height)}`;
      }
      target.style?.setProperty?.('--ui-scale', resolvedScale.toFixed(3));
      target.style?.setProperty?.('--ui-font-scale', String(uiScaleMultiplier(scalePreference)));
      target.style?.setProperty?.('--viewport-width', `${profile.width}px`);
      target.style?.setProperty?.('--viewport-height', `${profile.height}px`);
      target.style?.setProperty?.('--topbar-height', `${measuredTopbarHeight}px`);
    }
    globalThis.document?.documentElement?.style?.setProperty?.('font-size', `${(resolvedScale * 100).toFixed(1)}%`);
    const topbar = globalThis.document?.querySelector?.('.topbar');
    const hiddenTopbar = Boolean(topbar?.classList?.contains?.('topbar-hidden') || topbar?.classList?.contains?.('topbar-battle-collapsed'));
    const topbarHeight = hiddenTopbar ? 0 : (Number(topbar?.getBoundingClientRect?.().height) || 64);
    globalThis.document?.documentElement?.style?.setProperty?.('--topbar-height', `${Math.ceil(topbarHeight)}px`);
    if (!profile.narrow && this.battleSidebarOpen) this.battleSidebarOpen = false;
    return profile;
  }

  isActiveBattleView() {
    return this.view === 'game' && Boolean(this.engine) && !this.engine?.state?.result && !this.tutorial?.active;
  }

  activeBattleTheme() {
    if (this.engine?.aiDifficulty === 'hellfire') return 'hellfire';
    return BATTLE_THEME_IDS.includes(this.battleThemePreference) ? this.battleThemePreference : 'cathedral';
  }

  updateShellMode() {
    const immersive = ['title', 'profile', 'welcome'].includes(this.view);
    const battleSession = this.view === 'game' && Boolean(this.engine);
    const activeBattle = this.isActiveBattleView();
    const topbar = typeof document !== 'undefined' ? document.querySelector?.('.topbar') : null;
    const body = typeof document !== 'undefined' ? document.body : null;
    topbar?.classList?.toggle?.('topbar-hidden', immersive);
    topbar?.classList?.toggle?.('topbar-battle-collapsed', !immersive && activeBattle && this.battleTopbarCollapsed);
    body?.classList?.toggle?.('battle-screen-active', battleSession);
    this.root?.classList?.toggle?.('app-shell-immersive', immersive);
    this.root?.classList?.toggle?.('battle-app-active', battleSession);
    this.root?.classList?.toggle?.('battle-topbar-is-collapsed', activeBattle && this.battleTopbarCollapsed);
  }

  toggleBattleTopbar() {
    if (!this.isActiveBattleView()) return false;
    this.battleTopbarCollapsed = !this.battleTopbarCollapsed;
    localStorage.setItem('magia-tcg-battle-topbar-collapsed', this.battleTopbarCollapsed ? '1' : '0');
    this.updateShellMode();
    this.updateResponsiveLayout();
    this.render();
    return true;
  }

  renderBattleTopbarToggle() {
    if (!this.isActiveBattleView()) return null;
    const label = this.battleTopbarCollapsed ? '메뉴 열기' : '메뉴 접기';
    const button = this.button(label, () => this.toggleBattleTopbar(), `button battle-topbar-toggle ${this.battleTopbarCollapsed ? 'collapsed' : 'expanded'}`);
    button.setAttribute?.('aria-expanded', this.battleTopbarCollapsed ? 'false' : 'true');
    button.title = this.battleTopbarCollapsed ? '상단 메뉴를 엽니다.' : '상단 메뉴를 접어 전투 영역을 넓힙니다.';
    return button;
  }

  enterFromTitle() {
    if (!this.profile) return this.openProfileSetup('welcome');
    this.navigate('home');
    return true;
  }

  enterTutorialFromTitle() {
    if (!this.profile) return this.openProfileSetup('tutorial');
    this.navigate('tutorial');
    return true;
  }

  dismissStartupRecoveryNotice() {
    if (!this.startupRecoveryNotice) return false;
    this.startupRecoveryNotice = null;
    this.render();
    return true;
  }

  openProfileSetup(returnView = 'home') {
    this.profileReturnView = returnView;
    this.profileDraft = {
      nickname: this.profile?.nickname || '',
      emblem: this.profile?.emblem || 'neutral',
      issue: '',
    };
    this.navigate('profile');
    return true;
  }

  commitProfileDraft({ useDefault = false } = {}) {
    const draft = this.profileDraft || {};
    const nickname = useDefault ? DEFAULT_PLAYER_NAME : String(draft.nickname || '');
    const issue = nicknameIssue(nickname);
    if (issue) {
      this.profileDraft = { ...draft, issue };
      this.render();
      return false;
    }
    try {
      this.profile = savePlayerProfile({
        ...(this.profile || {}),
        nickname,
        emblem: draft.emblem || 'neutral',
        createdAt: this.profile?.createdAt,
        tutorialCompleted: this.profile?.tutorialCompleted === true,
        tutorialVersion: this.profile?.tutorialVersion || 0,
      });
    } catch (error) {
      this.profileDraft = { ...draft, issue: error.message };
      this.render();
      return false;
    }
    this.profileDraft = null;
    this.navigate(this.profileReturnView || 'home');
    return true;
  }

  renderProfileSetup() {
    const shell = this.el('section', 'profile-onboarding');
    const card = this.el('section', 'profile-onboarding-card');
    card.append(
      this.el('span', 'title-kicker', this.profile ? 'PLAYER PROFILE' : 'FIRST RECORD'),
      this.el('h2', '', this.profile ? '플레이어 기록 수정' : '첫 마도 기록을 남기세요'),
      this.el('p', 'muted', '이 이름과 인장은 홈, 전투 화면과 결과 기록에 표시됩니다. 온라인 계정은 만들지 않습니다.'),
    );
    const draft = this.profileDraft || { nickname: this.profile?.nickname || '', emblem: this.profile?.emblem || 'neutral', issue: '' };
    this.profileDraft = draft;
    const form = this.el('div', 'profile-form');
    const name = this.el('input', 'profile-name-input');
    name.type = 'text';
    name.maxLength = 12;
    name.placeholder = '2~12자 닉네임';
    name.value = draft.nickname;
    name.autocomplete = 'off';
    name.oninput = event => { this.profileDraft.nickname = event.target.value; this.profileDraft.issue = ''; };
    form.append(this.labelWrap('플레이어 닉네임', name));
    const emblemGrid = this.el('div', 'profile-emblem-grid');
    for (const emblem of PROFILE_EMBLEMS) {
      const button = this.button('', () => { this.profileDraft.emblem = emblem.id; this.render(); }, `profile-emblem-option ${draft.emblem === emblem.id ? 'selected' : ''}`);
      button.type = 'button';
      button.append(this.el('span', 'profile-emblem-sigil', emblem.sigil), this.el('strong', '', emblem.label));
      emblemGrid.append(button);
    }
    form.append(this.el('span', 'profile-form-label', '플레이어 인장'), emblemGrid);
    if (draft.issue) form.append(this.el('p', 'profile-form-error', draft.issue));
    const tools = this.el('div', 'toolbar profile-onboarding-tools');
    tools.append(
      this.button(this.profile ? '변경 저장' : '기록 시작', () => this.commitProfileDraft(), 'button primary'),
      this.button('방랑 마도사로 시작', () => this.commitProfileDraft({ useDefault: true })),
    );
    if (this.profile) tools.append(this.button('취소', () => this.navigate(this.profileReturnView || 'settings')));
    form.append(tools);
    card.append(form);
    shell.append(card);
    this.root.append(shell);
  }

  allianceIdentityValue() {
    return normalizeAllianceIdentity(this.profile?.allianceIdentity);
  }

  openAllianceIdentity(returnView = 'home') {
    if (!this.profile) return this.openProfileSetup(returnView);
    this.allianceReturnView = returnView;
    this.allianceDraft = {
      nickname: this.profile.nickname,
      identity: deepClone(this.allianceIdentityValue()),
      issue: '',
      notice: '',
    };
    this.allianceArtPicker = null;
    this.allianceTemporaryLocalKeys = new Set();
    this.navigate('alliance');
    this.refreshAllianceLocalImages();
    return true;
  }

  allianceImageReference(slot) {
    return this.allianceDraft?.identity?.[slot] || this.allianceIdentityValue()?.[slot] || null;
  }

  allianceGameArtDescriptor(reference) {
    if (!reference || reference.sourceType !== 'gameArt') return null;
    if (reference.kind === 'hero') {
      const hero = this.data.heroes.find(candidate => candidate.id === reference.id);
      if (!hero) return null;
      return { kind: 'hero', id: hero.id, name: hero.name, url: hero.portraitUrl || hero.imageUrl, crop: hero.portraitCrop, faction: inferHeroFaction(hero) || 'neutral' };
    }
    const card = this.data.cards.find(candidate => candidate.id === reference.id);
    if (!card) return null;
    return { kind: 'card', id: card.id, name: card.name, url: card.artUrl || card.imageUrl, crop: card.artCrop, faction: inferCardFaction(card) || 'neutral', card };
  }

  allianceImageUrl(reference) {
    if (!reference) return null;
    if (reference.sourceType === 'local') return this.allianceLocalObjectUrls.get(reference.localKey) || null;
    if (reference.sourceType === 'gameArt') return this.safeAssetUrl(this.allianceGameArtDescriptor(reference)?.url);
    return null;
  }

  async refreshAllianceLocalImages() {
    if (!this.allianceDraft) return false;
    let changed = false;
    for (const slot of ['portrait', 'background']) {
      const reference = this.allianceImageReference(slot);
      const key = reference?.sourceType === 'local' ? reference.localKey : null;
      if (!key || this.allianceLocalObjectUrls.has(key)) continue;
      try {
        const record = await getAllianceImage(key);
        if (!record?.blob) continue;
        const url = URL.createObjectURL(record.blob);
        this.allianceLocalObjectUrls.set(key, url);
        changed = true;
      } catch (error) {
        this.allianceDraft.issue = `저장된 ${slot === 'portrait' ? '프로필' : '배경'} 이미지를 읽지 못했습니다: ${error?.message || error}`;
      }
    }
    if (changed && this.view === 'alliance') this.render();
    return changed;
  }

  releaseAllianceLocalObjectUrl(key) {
    const url = this.allianceLocalObjectUrls.get(key);
    if (url) {
      try { URL.revokeObjectURL(url); } catch {}
      this.allianceLocalObjectUrls.delete(key);
    }
  }

  async setAllianceLocalImage(slot, file) {
    if (!this.allianceDraft || !['portrait', 'background'].includes(slot) || !file) return false;
    this.allianceDraft.notice = `${slot === 'portrait' ? '프로필' : '배경'} 이미지를 준비하는 중입니다…`;
    this.allianceDraft.issue = '';
    this.render();
    try {
      const prepared = await prepareAllianceLocalImage(file, {
        maxDimension: slot === 'portrait' ? 4096 : 5120,
        quality: 0.96,
        preserveOriginal: true,
      });
      const key = await putAllianceImage(prepared.blob, { name: file.name, slot });
      this.allianceTemporaryLocalKeys.add(key);
      const url = URL.createObjectURL(prepared.blob);
      this.allianceLocalObjectUrls.set(key, url);
      this.allianceDraft.identity[slot] = {
        ...this.allianceDraft.identity[slot],
        sourceType: 'local',
        kind: null,
        id: null,
        localKey: key,
        crop: { x: 0.5, y: 0.5, zoom: 1 },
      };
      this.allianceDraft.notice = prepared.originalPreserved
        ? `${file.name}의 고화질 원본을 로컬 프로필 저장소에 보관했습니다.`
        : `${file.name}을 ${prepared.width}×${prepared.height} 고화질 복사본으로 보관했습니다.`;
      this.render();
      return true;
    } catch (error) {
      this.allianceDraft.notice = '';
      this.allianceDraft.issue = `이미지를 설정하지 못했습니다: ${error?.message || error}`;
      this.render();
      return false;
    }
  }

  selectAllianceGameArt(slot, kind, id) {
    if (!this.allianceDraft || !['portrait', 'background'].includes(slot)) return false;
    const descriptor = kind === 'hero'
      ? this.data.heroes.find(candidate => candidate.id === id)
      : this.data.cards.find(candidate => candidate.id === id);
    if (!descriptor) return false;
    const crop = kind === 'hero' ? descriptor.portraitCrop : descriptor.artCrop;
    this.allianceDraft.identity[slot] = {
      ...this.allianceDraft.identity[slot],
      sourceType: 'gameArt',
      kind,
      id,
      localKey: null,
      crop: this.normalizeArtCrop(crop),
    };
    this.allianceArtPicker = null;
    this.allianceDraft.notice = `${descriptor.name} 일러스트를 ${slot === 'portrait' ? '프로필' : '배경'}에 연결했습니다.`;
    this.render();
    return true;
  }

  toggleAllianceFavoriteCard(cardId) {
    if (!this.allianceDraft) return false;
    const current = [...this.allianceDraft.identity.favoriteCardIds];
    const index = current.indexOf(cardId);
    if (index >= 0) current.splice(index, 1);
    else if (current.length < 3) current.push(cardId);
    else {
      this.allianceDraft.issue = '자주 플레이하는 카드는 최대 세 장까지 선택할 수 있습니다.';
      this.render();
      return false;
    }
    this.allianceDraft.identity.favoriteCardIds = current;
    this.allianceDraft.issue = '';
    this.render();
    return true;
  }

  openAllianceArtPicker(slot) {
    this.allianceArtPicker = { slot, search: '', kind: slot === 'favorites' ? 'card' : 'all', faction: 'all' };
    this.render();
    return true;
  }

  async cancelAllianceIdentity() {
    for (const key of this.allianceTemporaryLocalKeys || []) {
      this.releaseAllianceLocalObjectUrl(key);
      try { await deleteAllianceImage(key); } catch {}
    }
    this.allianceTemporaryLocalKeys = new Set();
    this.allianceDraft = null;
    this.allianceArtPicker = null;
    this.navigate(this.allianceReturnView || 'home');
    return true;
  }

  async commitAllianceIdentity() {
    if (!this.allianceDraft) return false;
    const issue = nicknameIssue(this.allianceDraft.nickname);
    if (issue) {
      this.allianceDraft.issue = issue;
      this.render();
      return false;
    }
    const before = this.allianceIdentityValue();
    const identity = normalizeAllianceIdentity(this.allianceDraft.identity);
    try {
      this.profile = savePlayerProfile({
        ...(this.profile || {}),
        nickname: this.allianceDraft.nickname,
        allianceIdentity: identity,
      });
      const retained = new Set([identity.portrait.localKey, identity.background.localKey].filter(Boolean));
      for (const key of this.allianceTemporaryLocalKeys || []) {
        if (retained.has(key)) continue;
        this.releaseAllianceLocalObjectUrl(key);
        try { await deleteAllianceImage(key); } catch {}
      }
      for (const oldKey of [before.portrait.localKey, before.background.localKey].filter(Boolean)) {
        if (retained.has(oldKey)) continue;
        this.releaseAllianceLocalObjectUrl(oldKey);
        try { await deleteAllianceImage(oldKey); } catch {}
      }
      this.allianceTemporaryLocalKeys = new Set();
      this.allianceDraft = null;
      this.allianceArtPicker = null;
      this.navigate(this.allianceReturnView || 'home');
      return true;
    } catch (error) {
      this.allianceDraft.issue = `프로필 카드를 저장하지 못했습니다: ${error?.message || error}`;
      this.render();
      return false;
    }
  }

  resetAllianceIdentityDraft() {
    if (!this.allianceDraft) return false;
    this.allianceDraft.identity = normalizeAllianceIdentity();
    this.allianceDraft.notice = '프로필 카드 구성을 기본값으로 되돌렸습니다. 저장하기 전에는 기존 프로필에 반영되지 않습니다.';
    this.allianceDraft.issue = '';
    this.render();
    return true;
  }

  allianceCropControl(slot, property, label, min, max, step) {
    const reference = this.allianceImageReference(slot);
    const input = this.el('input', 'alliance-range');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(reference?.crop?.[property] ?? (property === 'zoom' ? 1 : 0.5));
    const value = this.el('output', 'alliance-range-value', property === 'zoom' ? `${Number(input.value).toFixed(2)}×` : `${Math.round(Number(input.value) * 100)}%`);
    input.oninput = event => {
      const number = Number(event.target.value);
      this.allianceDraft.identity[slot].crop[property] = number;
      value.textContent = property === 'zoom' ? `${number.toFixed(2)}×` : `${Math.round(number * 100)}%`;
      this.updateAlliancePreviewMedia(slot);
    };
    const row = this.el('label', 'alliance-range-row');
    row.append(this.el('span', '', label), input, value);
    return row;
  }

  updateAlliancePreviewMedia(slot) {
    const reference = this.allianceImageReference(slot);
    const media = this.root?.querySelector?.(`[data-alliance-media="${slot}"]`);
    if (!media || !reference) return;
    const crop = this.normalizeArtCrop(reference.crop);
    media.style.backgroundPosition = `${(crop.x * 100).toFixed(2)}% ${(crop.y * 100).toFixed(2)}%`;
    if (slot === 'background') {
      media.style.backgroundSize = 'cover';
      media.style.transform = `scale(${crop.zoom})`;
    } else {
      media.style.backgroundSize = `${(crop.zoom * 100).toFixed(1)}% auto`;
      media.style.transform = '';
    }
  }

  renderAllianceImageSourceEditor(slot, label) {
    const reference = this.allianceImageReference(slot);
    const section = this.el('section', 'alliance-editor-section');
    section.append(this.el('h3', '', label));
    const sourceTabs = this.el('div', 'alliance-source-tabs');
    const setSource = sourceType => {
      if (sourceType === 'gameArt' && (!reference.kind || !reference.id)) return this.openAllianceArtPicker(slot);
      if (sourceType === 'local' && !reference.localKey) {
        this.allianceDraft.notice = '아래의 로컬 파일 불러오기 버튼에서 이미지를 선택하십시오.';
        this.render();
        return false;
      }
      this.allianceDraft.identity[slot] = { ...reference, sourceType, kind: sourceType === 'gameArt' ? reference.kind : null, id: sourceType === 'gameArt' ? reference.id : null, localKey: sourceType === 'local' ? reference.localKey : null };
      this.render();
      return true;
    };
    for (const [id, text] of [['default', '기본'], ['gameArt', '게임 일러스트'], ['local', '로컬 파일']]) {
      sourceTabs.append(this.button(text, () => setSource(id), `button alliance-source-button ${reference.sourceType === id ? 'selected' : ''}`));
    }
    section.append(sourceTabs);

    if (reference.sourceType === 'default') {
      if (slot === 'portrait') section.append(this.el('p', 'muted', '현재 선택한 인장을 기본 초상으로 사용합니다.'));
      else {
        const preset = this.el('select');
        for (const item of ALLIANCE_BACKGROUND_PRESETS) {
          const option = this.el('option', '', item.label);
          option.value = item.id;
          option.selected = reference.presetId === item.id;
          preset.append(option);
        }
        preset.onchange = event => { this.allianceDraft.identity.background.presetId = event.target.value; this.render(); };
        section.append(this.labelWrap('기본 배경', preset));
      }
    } else if (reference.sourceType === 'gameArt') {
      const descriptor = this.allianceGameArtDescriptor(reference);
      section.append(this.el('p', 'alliance-current-source', descriptor ? `${descriptor.kind === 'hero' ? '영웅' : '카드'} · ${descriptor.name}` : '연결된 일러스트 없음'));
      section.append(this.button('게임 일러스트 선택', () => this.openAllianceArtPicker(slot), 'button primary'));
    } else {
      section.append(this.el('p', 'alliance-current-source', reference.localKey ? '이 기기에 저장된 로컬 이미지' : '로컬 이미지 없음'));
    }

    const file = this.el('input', 'alliance-file-input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/webp';
    file.onchange = event => {
      const selected = event.target.files?.[0];
      if (selected) this.setAllianceLocalImage(slot, selected);
      event.target.value = '';
    };
    section.append(file);
    section.append(this.button(slot === 'portrait' ? '로컬 프로필 이미지 불러오기' : '로컬 배경 불러오기', () => file.click(), 'button'));

    if (reference.sourceType !== 'default') {
      const crop = this.el('div', 'alliance-crop-controls');
      crop.append(
        this.allianceCropControl(slot, 'zoom', '확대', 1, 3, 0.05),
        this.allianceCropControl(slot, 'x', '가로 중심', 0, 1, 0.01),
        this.allianceCropControl(slot, 'y', '세로 중심', 0, 1, 0.01),
      );
      section.append(crop);
    }
    if (slot === 'background') {
      const tone = this.el('select');
      for (const item of ALLIANCE_BACKGROUND_TONES) {
        const option = this.el('option', '', item.label);
        option.value = item.id;
        option.selected = reference.tone === item.id;
        tone.append(option);
      }
      tone.onchange = event => { this.allianceDraft.identity.background.tone = event.target.value; this.render(); };
      section.append(this.labelWrap('배경 밝기', tone));
    }
    return section;
  }

  renderAllianceIdentityPreview() {
    const identity = normalizeAllianceIdentity(this.allianceDraft?.identity || this.allianceIdentityValue());
    const portraitRef = identity.portrait;
    const backgroundRef = identity.background;
    const emblem = this.playerEmblem();
    const nickname = this.allianceDraft?.nickname || this.playerName();
    const card = this.el('article', `alliance-id-preview preset-${backgroundRef.presetId || 'alliance-dark'} tone-${backgroundRef.tone || 'dark'}`);
    const previewLayout = ALLIANCE_CARD_LAYOUT.preview;
    card.style.setProperty('--alliance-side-padding', `${previewLayout.sidePadding}%`);
    card.style.setProperty('--alliance-portrait-width', `${previewLayout.portraitWidth}%`);
    card.style.setProperty('--alliance-body-gap', `${previewLayout.bodyGap}%`);
    card.style.setProperty('--alliance-favorite-width', `${previewLayout.favoriteWidth}%`);
    card.style.setProperty('--alliance-favorite-gap', `${previewLayout.favoriteGap}%`);
    const background = this.el('div', 'alliance-id-background');
    const backgroundUrl = this.allianceImageUrl(backgroundRef);
    if (backgroundUrl) {
      background.classList.add('has-art');
      background.style.backgroundImage = `url(${JSON.stringify(backgroundUrl)})`;
      background.dataset.allianceMedia = 'background';
      this.updateAllianceMediaElement(background, backgroundRef);
    }
    const shade = this.el('div', 'alliance-id-shade');
    const meta = this.el('div', `alliance-id-meta ${identity.display.recordNumber ? '' : 'record-hidden'}`.trim());
    meta.append(this.el('span', 'alliance-id-sigil', emblem.sigil));
    if (identity.display.recordNumber) meta.append(this.el('small', '', `기록 ${allianceSerialLabel({ ...this.profile, nickname })}`));
    const portrait = this.el('div', 'alliance-id-portrait');
    const portraitUrl = this.allianceImageUrl(portraitRef);
    if (portraitUrl) {
      portrait.style.backgroundImage = `url(${JSON.stringify(portraitUrl)})`;
      portrait.classList.add('has-art');
      portrait.dataset.allianceMedia = 'portrait';
      this.updateAllianceMediaElement(portrait, portraitRef);
    } else portrait.textContent = emblem.sigil;
    const body = this.el('div', 'alliance-id-body');
    const identityCopy = this.el('div', 'alliance-id-copy');
    const name = this.el('h2', nickname.length >= 10 ? 'very-long-name' : nickname.length >= 7 ? 'long-name' : '', nickname);
    identityCopy.append(name);
    const styleLine = this.el('div', 'alliance-style-tags');
    playStyleLabels(identity).forEach((label, index) => {
      if (index) styleLine.append(this.el('span', 'alliance-style-separator', '◆'));
      styleLine.append(this.el('span', 'alliance-style-tag', label));
    });
    identityCopy.append(this.el('span', 'alliance-id-label', '플레이스타일'), styleLine);
    const content = this.el('div', 'alliance-id-content');
    content.append(identityCopy);
    const favoriteCards = identity.favoriteCardIds.map(id => this.data.cards.find(cardData => cardData.id === id)).filter(Boolean);
    if (identity.display.favoriteCards && favoriteCards.length) {
      const favorites = this.el('section', 'alliance-id-favorites');
      favorites.append(this.el('span', 'alliance-id-label', '선호 카드'));
      const row = this.el('div', `alliance-favorite-row count-${favoriteCards.length}`);
      for (const favorite of favoriteCards) {
        const item = this.el('div', 'alliance-favorite-card');
        const art = this.el('div', 'alliance-favorite-art');
        const url = this.safeAssetUrl(favorite.artUrl || favorite.imageUrl);
        if (url) this.applyCardArtFrame(art, url, favorite.artCrop);
        else art.textContent = favorite.type === 'unit' ? '◆' : '✦';
        item.append(art, this.el('strong', '', favorite.name), this.el('small', '', `${favorite.cost} 마나`));
        row.append(item);
      }
      favorites.append(row);
      content.append(favorites);
    } else card.classList.add('without-favorites');
    body.append(portrait, content);
    card.append(background, shade, meta, body);
    return card;
  }

  updateAllianceMediaElement(element, reference) {
    const crop = this.normalizeArtCrop(reference?.crop);
    element.style.backgroundPosition = `${(crop.x * 100).toFixed(2)}% ${(crop.y * 100).toFixed(2)}%`;
    if (element.classList?.contains('alliance-id-background')) {
      element.style.backgroundSize = 'cover';
      element.style.transform = `scale(${crop.zoom})`;
    } else {
      element.style.backgroundSize = `${(crop.zoom * 100).toFixed(1)}% auto`;
      element.style.transform = '';
    }
  }

  renderAllianceArtPicker() {
    const picker = this.allianceArtPicker;
    if (!picker) return null;
    const overlay = this.el('div', 'alliance-picker-overlay');
    const panel = this.el('section', 'alliance-picker panel');
    const head = this.el('div', 'alliance-picker-head');
    head.append(this.el('div', '', picker.slot === 'favorites' ? '자주 플레이하는 카드 선택' : picker.slot === 'portrait' ? '프로필 일러스트 선택' : '배경 일러스트 선택'), this.button('닫기', () => { this.allianceArtPicker = null; this.render(); }));
    panel.append(head);
    const filters = this.el('div', 'alliance-picker-filters');
    const search = this.el('input');
    search.type = 'search';
    search.placeholder = '카드·영웅 이름 검색';
    search.value = picker.search;
    search.oninput = event => { picker.search = event.target.value; };
    search.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); this.render(); } };
    const kind = this.el('select');
    const kindOptions = picker.slot === 'favorites' ? [['card', '카드']] : [['all', '카드와 영웅'], ['card', '카드'], ['hero', '영웅']];
    for (const [id, label] of kindOptions) { const option = this.el('option', '', label); option.value = id; option.selected = picker.kind === id; kind.append(option); }
    kind.onchange = event => { picker.kind = event.target.value; this.render(); };
    const faction = this.el('select');
    for (const [id, label] of [['all', '모든 세력'], ...FACTION_OPTIONS.filter(([id]) => id !== 'system')]) { const option = this.el('option', '', label); option.value = id; option.selected = picker.faction === id; faction.append(option); }
    faction.onchange = event => { picker.faction = event.target.value; this.render(); };
    filters.append(search, kind, faction, this.button('검색', () => this.render(), 'button primary'));
    panel.append(filters);

    const query = String(picker.search || '').trim().toLocaleLowerCase('ko');
    const entries = [];
    if (picker.kind !== 'hero') {
      for (const card of this.data.cards) {
        if (picker.slot === 'favorites' && card.collectible === false) continue;
        const factionId = inferCardFaction(card) || 'neutral';
        if (picker.faction !== 'all' && factionId !== picker.faction) continue;
        if (query && !`${card.name} ${card.id}`.toLocaleLowerCase('ko').includes(query)) continue;
        const url = this.safeAssetUrl(card.artUrl || card.imageUrl);
        if (picker.slot !== 'favorites' && !url) continue;
        entries.push({ kind: 'card', id: card.id, name: card.name, faction: factionId, url, crop: card.artCrop, meta: `${CARD_TYPE_LABELS[card.type] || card.type} · ${card.cost}코스트`, card });
      }
    }
    if (picker.slot !== 'favorites' && picker.kind !== 'card') {
      for (const hero of this.data.heroes) {
        const factionId = inferHeroFaction(hero) || 'neutral';
        if (picker.faction !== 'all' && factionId !== picker.faction) continue;
        if (query && !`${hero.name} ${hero.id}`.toLocaleLowerCase('ko').includes(query)) continue;
        const url = this.safeAssetUrl(hero.portraitUrl || hero.imageUrl);
        if (!url) continue;
        entries.push({ kind: 'hero', id: hero.id, name: hero.name, faction: factionId, url, crop: hero.portraitCrop, meta: '영웅' });
      }
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const grid = this.el('div', 'alliance-picker-grid');
    for (const entry of entries.slice(0, 120)) {
      const selected = picker.slot === 'favorites' && this.allianceDraft.identity.favoriteCardIds.includes(entry.id);
      const item = this.button('', () => picker.slot === 'favorites' ? this.toggleAllianceFavoriteCard(entry.id) : this.selectAllianceGameArt(picker.slot, entry.kind, entry.id), `alliance-picker-item faction-${entry.faction} ${selected ? 'selected' : ''}`);
      const art = this.el('span', 'alliance-picker-art');
      if (entry.url) {
        art.style.backgroundImage = `url(${JSON.stringify(entry.url)})`;
        art.style.backgroundPosition = `${((entry.crop?.x ?? 0.5) * 100).toFixed(2)}% ${((entry.crop?.y ?? 0.5) * 100).toFixed(2)}%`;
        art.style.backgroundSize = `${Math.max(100, Number(entry.crop?.zoom || 1) * 100).toFixed(1)}%`;
      } else art.textContent = entry.kind === 'hero' ? '◇' : entry.card?.type === 'unit' ? '◆' : '✦';
      const copy = this.el('span', 'alliance-picker-copy');
      copy.append(this.el('strong', '', entry.name), this.el('small', '', entry.meta));
      item.append(art, copy);
      grid.append(item);
    }
    if (!entries.length) grid.append(this.el('p', 'muted alliance-picker-empty', '조건에 맞는 일러스트가 없습니다.'));
    panel.append(grid);
    if (entries.length > 120) panel.append(this.el('p', 'muted', `검색 결과 ${entries.length}개 중 120개만 표시합니다. 이름을 입력해 범위를 좁히십시오.`));
    overlay.append(panel);
    overlay.onclick = event => { if (event.target === overlay) { this.allianceArtPicker = null; this.render(); } };
    return overlay;
  }

  renderAllianceIdentity() {
    if (!this.profile) return this.renderProfileSetup();
    if (!this.allianceDraft) {
      this.allianceDraft = { nickname: this.profile.nickname, identity: deepClone(this.allianceIdentityValue()), issue: '', notice: '' };
      this.refreshAllianceLocalImages();
    }
    const shell = this.el('section', 'alliance-id-shell');
    const header = this.el('section', 'panel alliance-id-page-header');
    header.append(this.el('h2', '', '프로필 카드 만들기'), this.el('p', 'muted', '프로필을 꾸미고 이미지로 저장합니다. 로컬 파일은 이 기기의 브라우저 저장소에만 보관됩니다.'));
    shell.append(header);
    const layout = this.el('div', 'alliance-id-editor-layout');
    const editor = this.el('section', 'panel alliance-id-editor');
    const nickname = this.el('input');
    nickname.type = 'text';
    nickname.maxLength = 12;
    nickname.value = this.allianceDraft.nickname;
    nickname.oninput = event => { this.allianceDraft.nickname = event.target.value; this.allianceDraft.issue = ''; const previewName = this.root.querySelector?.('.alliance-id-copy h2'); if (previewName) previewName.textContent = event.target.value || '이름 없음'; };
    editor.append(this.labelWrap('플레이어 닉네임', nickname));
    editor.append(this.renderAllianceImageSourceEditor('portrait', '프로필 이미지'));
    editor.append(this.renderAllianceImageSourceEditor('background', '프로필 이미지 배경'));

    const favorites = this.el('section', 'alliance-editor-section');
    favorites.append(this.el('h3', '', '자주 플레이하는 카드'), this.el('p', 'muted', '최대 세 장까지 프로필 카드에 표시합니다.'));
    const favoriteList = this.el('div', 'alliance-selected-favorites');
    for (const cardId of this.allianceDraft.identity.favoriteCardIds) {
      const card = this.data.cards.find(candidate => candidate.id === cardId);
      if (!card) continue;
      const chip = this.el('div', 'alliance-favorite-chip');
      chip.append(this.el('span', '', card.name), this.button('×', () => this.toggleAllianceFavoriteCard(cardId), 'button alliance-chip-remove'));
      favoriteList.append(chip);
    }
    if (!favoriteList.children.length) favoriteList.append(this.el('span', 'muted', '선택된 카드 없음'));
    favorites.append(favoriteList, this.button(`카드 선택 (${this.allianceDraft.identity.favoriteCardIds.length}/3)`, () => this.openAllianceArtPicker('favorites'), 'button primary'));
    editor.append(favorites);

    const style = this.el('section', 'alliance-editor-section');
    style.append(this.el('h3', '', '플레이스타일'), this.el('p', 'muted', '세 가지 항목을 조합해 프로필 카드에 표시합니다.'));
    for (const [group, label] of [['pace', '경기 속도'], ['victory', '승리 방식'], ['temperament', '운용 성향']]) {
      const select = this.el('select');
      for (const optionData of ALLIANCE_PLAYSTYLE_OPTIONS[group]) {
        const option = this.el('option', '', optionData.label);
        option.value = optionData.id;
        option.selected = this.allianceDraft.identity.playStyle[group] === optionData.id;
        select.append(option);
      }
      select.onchange = event => { this.allianceDraft.identity.playStyle[group] = event.target.value; this.render(); };
      style.append(this.labelWrap(label, select));
    }
    editor.append(style);

    const display = this.el('section', 'alliance-editor-section alliance-display-options');
    display.append(this.el('h3', '', '표시 항목'), this.el('p', 'muted', '공유 이미지에 꼭 필요한 정보만 남길 수 있습니다.'));
    const favoriteToggle = this.el('input');
    favoriteToggle.type = 'checkbox';
    favoriteToggle.checked = this.allianceDraft.identity.display.favoriteCards !== false;
    favoriteToggle.onchange = event => { this.allianceDraft.identity.display.favoriteCards = event.target.checked; this.render(); };
    const recordToggle = this.el('input');
    recordToggle.type = 'checkbox';
    recordToggle.checked = this.allianceDraft.identity.display.recordNumber === true;
    recordToggle.onchange = event => { this.allianceDraft.identity.display.recordNumber = event.target.checked; this.render(); };
    display.append(this.labelWrap('선호 카드 표시', favoriteToggle), this.labelWrap('기록 번호 표시', recordToggle));
    editor.append(display);
    if (this.allianceDraft.issue) editor.append(this.el('p', 'notice error', this.allianceDraft.issue));
    if (this.allianceDraft.notice) editor.append(this.el('p', 'notice', this.allianceDraft.notice));
    const tools = this.el('div', 'toolbar alliance-editor-tools');
    tools.append(this.button('변경 저장', () => this.commitAllianceIdentity(), 'button primary'), this.button('취소', () => this.cancelAllianceIdentity()), this.button('기본값으로', () => this.resetAllianceIdentityDraft(), 'button danger'));
    editor.append(tools);

    const previewPanel = this.el('section', 'panel alliance-id-preview-panel');
    previewPanel.append(this.el('h3', '', '프로필 카드 미리보기'), this.renderAllianceIdentityPreview());
    const exports = this.el('div', 'toolbar alliance-export-tools');
    const exportSizeLabel = this.el('label', 'alliance-export-size');
    exportSizeLabel.append(this.el('span', '', '저장 화질'));
    const exportSize = this.el('select');
    for (const optionData of ALLIANCE_EXPORT_SIZES) {
      const option = this.el('option', '', `${optionData.label} · ${optionData.width}×${optionData.height}`);
      option.value = String(optionData.scale);
      option.selected = optionData.scale === this.allianceExportScale;
      exportSize.append(option);
    }
    exportSize.onchange = event => {
      const selected = Number(event.target.value);
      this.allianceExportScale = ALLIANCE_EXPORT_SIZES.some(option => option.scale === selected) ? selected : 2;
      try { globalThis.localStorage?.setItem?.('magia-tcg-profile-card-export-scale', String(this.allianceExportScale)); } catch {}
      this.render();
    };
    exportSizeLabel.append(exportSize);
    const png = this.button(this.allianceExporting ? '이미지 만드는 중…' : 'PNG 저장', () => this.downloadAllianceIdentity('image/png'), 'button primary');
    const webp = this.button(this.allianceExporting ? '이미지 만드는 중…' : 'WebP 저장', () => this.downloadAllianceIdentity('image/webp'));
    png.disabled = webp.disabled = this.allianceExporting;
    exports.append(exportSizeLabel, png, webp);
    const activeExport = ALLIANCE_EXPORT_SIZES.find(option => option.scale === this.allianceExportScale) || ALLIANCE_EXPORT_SIZES[2];
    previewPanel.append(
      exports,
      this.el('small', 'muted', `출력 크기 ${activeExport.width}×${activeExport.height} · 원본 일러스트를 고품질 보간으로 다시 그립니다.`),
      this.el('small', 'muted alliance-export-hint', 'v0.80.17 이전에 불러온 로컬 이미지는 축소본으로 저장되어 있습니다. 가장 선명한 결과를 내려면 원본 파일을 한 번 다시 선택하십시오.'),
    );
    layout.append(editor, previewPanel);
    shell.append(layout);
    const picker = this.renderAllianceArtPicker();
    if (picker) shell.append(picker);
    this.root.append(shell);
  }

  async loadAllianceIdentityImage(reference) {
    if (!reference || reference.sourceType === 'default') return null;
    if (reference.sourceType === 'gameArt') return this.loadDeckShareImage(this.allianceGameArtDescriptor(reference)?.url);
    if (reference.sourceType === 'local') {
      try {
        const record = await getAllianceImage(reference.localKey);
        if (!record?.blob) return null;
        const url = URL.createObjectURL(record.blob);
        try { return await this.loadDeckShareImage(url); }
        finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
      } catch { return null; }
    }
    return null;
  }

  drawAlliancePresetBackground(ctx, presetId, width, height) {
    const colors = presetId === 'arcane-blue' ? ['#101a31', '#07101f'] : presetId === 'sealed-crimson' ? ['#351319', '#12080c'] : ['#231d2a', '#0d0b12'];
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, colors[0]);
    gradient.addColorStop(1, colors[1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = '#e9d9ba';
    ctx.lineWidth = 2;
    for (let x = -height; x < width + height; x += 90) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + height, height); ctx.stroke();
    }
    ctx.restore();
  }

  async buildAllianceIdentityCanvas(exportScale = this.allianceExportScale) {
    const draft = this.allianceDraft || { nickname: this.playerName(), identity: this.allianceIdentityValue() };
    const identity = normalizeAllianceIdentity(draft.identity);
    const layout = ALLIANCE_CARD_LAYOUT.canvas;
    const scale = ALLIANCE_EXPORT_SIZES.some(option => option.scale === Number(exportScale)) ? Number(exportScale) : 2;
    const logicalWidth = layout.width;
    const logicalHeight = layout.height;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(logicalWidth * scale);
    canvas.height = Math.round(logicalHeight * scale);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('프로필 카드 캔버스를 만들지 못했습니다.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(scale, scale);
    const identityFont = '"Hahmlet", "Noto Serif KR", "NanumMyeongjo", serif';
    try {
      if (document.fonts?.load) {
        await Promise.race([
          Promise.all([document.fonts.load('400 24px Hahmlet'), document.fonts.load('700 58px Hahmlet'), document.fonts.load('900 70px Hahmlet')]),
          new Promise(resolve => setTimeout(resolve, 1500)),
        ]);
      }
    } catch {}
    this.drawAlliancePresetBackground(ctx, identity.background.presetId, logicalWidth, logicalHeight);
    const backgroundImage = await this.loadAllianceIdentityImage(identity.background);
    if (backgroundImage) this.drawDeckShareCoverImage(ctx, backgroundImage, 0, 0, logicalWidth, logicalHeight, identity.background.crop);
    const tone = ALLIANCE_BACKGROUND_TONES.find(item => item.id === identity.background.tone) || ALLIANCE_BACKGROUND_TONES[0];
    ctx.fillStyle = `rgba(5,4,8,${tone.overlay})`;
    ctx.fillRect(0, 0, logicalWidth, logicalHeight);
    const vignette = ctx.createRadialGradient(800, 460, 120, 800, 500, 940);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,.72)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, logicalWidth, logicalHeight);
    const contentShade = ctx.createLinearGradient(470, 0, 1510, 0);
    contentShade.addColorStop(0, 'rgba(4,3,7,.04)');
    contentShade.addColorStop(.22, 'rgba(4,3,7,.46)');
    contentShade.addColorStop(1, 'rgba(4,3,7,.72)');
    ctx.fillStyle = contentShade;
    ctx.fillRect(470, 180, 1040, 690);

    const emblem = this.playerEmblem();
    const frame = layout.frame;
    ctx.fillStyle = 'rgba(255,255,255,.045)';
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
    ctx.strokeStyle = 'rgba(231,210,172,.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(frame.x, frame.y, frame.width, frame.height);
    ctx.fillStyle = '#d9bd83';
    ctx.fillRect(frame.x, frame.y, frame.width, 12);
    ctx.textAlign = 'right';
    ctx.font = `800 30px ${identityFont}`;
    ctx.fillStyle = '#d9bd83';
    ctx.fillText(emblem.sigil, 1480, 128);
    if (identity.display.recordNumber) {
      ctx.font = `600 18px ${identityFont}`;
      ctx.fillStyle = '#b4a898';
      ctx.fillText(`기록 ${allianceSerialLabel({ ...this.profile, nickname: draft.nickname })}`, 1480, 160);
    }
    ctx.textAlign = 'left';
    ctx.strokeStyle = 'rgba(231,210,172,.24)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(112, 186); ctx.lineTo(1480, 186); ctx.stroke();

    const portrait = layout.portrait;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = 'rgba(7,6,10,.82)';
    ctx.fillRect(portrait.x, portrait.y, portrait.width, portrait.height);
    ctx.restore();
    const portraitImage = await this.loadAllianceIdentityImage(identity.portrait);
    if (portraitImage) this.drawDeckShareCoverImage(ctx, portraitImage, portrait.x, portrait.y, portrait.width, portrait.height, identity.portrait.crop);
    else {
      ctx.fillStyle = '#d9bd83';
      ctx.font = `900 180px ${identityFont}`;
      ctx.textAlign = 'center';
      ctx.fillText(emblem.sigil, portrait.x + portrait.width / 2, portrait.y + portrait.height / 2 + 62);
      ctx.textAlign = 'left';
    }
    ctx.strokeStyle = 'rgba(8,7,11,.92)';
    ctx.lineWidth = 10;
    ctx.strokeRect(portrait.x + 3, portrait.y + 3, portrait.width - 6, portrait.height - 6);
    ctx.strokeStyle = 'rgba(231,210,172,.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(portrait.x, portrait.y, portrait.width, portrait.height);

    const info = layout.info;
    const nickname = draft.nickname || '이름 없음';
    let nameSize = 64;
    do {
      ctx.font = `800 ${nameSize}px ${identityFont}`;
      if (ctx.measureText(nickname).width <= info.right - info.x || nameSize <= 40) break;
      nameSize -= 2;
    } while (nameSize > 40);
    ctx.fillStyle = '#f5ecdf';
    const nameLines = this.canvasTextLines(ctx, nickname, info.right - info.x).slice(0, 2);
    this.drawCanvasTextLines(ctx, nameLines, info.x, info.nameY, Math.round(nameSize * 1.08), { maxLines: 2, ellipsis: true });

    ctx.fillStyle = '#a99d8c';
    ctx.font = `700 19px ${identityFont}`;
    ctx.fillText('플레이스타일', info.x, info.styleLabelY);
    const styleLabels = playStyleLabels(identity);
    ctx.font = `700 23px ${identityFont}`;
    const separator = '◆';
    const separatorWidth = ctx.measureText(separator).width + 34;
    const totalStyleWidth = styleLabels.reduce((sum, label) => sum + ctx.measureText(label).width, 0) + separatorWidth * Math.max(0, styleLabels.length - 1);
    const styleFontSize = totalStyleWidth > info.right - info.x ? 20 : 23;
    ctx.font = `700 ${styleFontSize}px ${identityFont}`;
    let styleX = info.x;
    for (let index = 0; index < styleLabels.length; index += 1) {
      if (index) {
        ctx.fillStyle = '#b9985c';
        ctx.font = `600 13px ${identityFont}`;
        ctx.fillText(separator, styleX + 15, info.styleY - 5);
        styleX += separatorWidth;
        ctx.font = `700 ${styleFontSize}px ${identityFont}`;
      }
      ctx.fillStyle = '#ead7b0';
      ctx.fillText(styleLabels[index], styleX, info.styleY);
      styleX += ctx.measureText(styleLabels[index]).width;
    }

    const favoriteCards = identity.favoriteCardIds.map(id => this.data.cards.find(card => card.id === id)).filter(Boolean);
    if (identity.display.favoriteCards && favoriteCards.length) {
      ctx.fillStyle = '#a99d8c';
      ctx.font = `700 19px ${identityFont}`;
      ctx.fillText('선호 카드', info.x, info.favoriteLabelY);
      const favoriteImages = await Promise.all(favoriteCards.map(card => this.loadDeckShareImage(card.artUrl || card.imageUrl)));
      const metric = layout.favorite;
      const count = favoriteCards.length;
      const availableWidth = info.right - info.x;
      const rowWidth = count * metric.width + Math.max(0, count - 1) * metric.gap;
      const startX = info.x + Math.max(0, (availableWidth - rowWidth) / 2);
      for (let index = 0; index < count; index += 1) {
        const x = Math.round(startX + index * (metric.width + metric.gap));
        const y = info.favoriteY;
        const card = favoriteCards[index];
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,.44)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = 'rgba(6,5,9,.78)';
        ctx.fillRect(x, y, metric.width, metric.height);
        ctx.restore();
        const image = favoriteImages[index];
        if (image) this.drawDeckShareCoverImage(ctx, image, x, y, metric.width, metric.artHeight, card.artCrop);
        else {
          ctx.fillStyle = '#d9bd83';
          ctx.font = `900 58px ${identityFont}`;
          ctx.textAlign = 'center';
          ctx.fillText(card.type === 'unit' ? '◆' : '✦', x + metric.width / 2, y + 92);
          ctx.textAlign = 'left';
        }
        ctx.fillStyle = 'rgba(8,7,11,.94)';
        ctx.fillRect(x, y + metric.artHeight, metric.width, metric.height - metric.artHeight);
        ctx.fillStyle = '#f3e8d8';
        ctx.font = `700 19px ${identityFont}`;
        const lines = this.canvasTextLines(ctx, card.name, metric.width - 30).slice(0, 2);
        this.drawCanvasTextLines(ctx, lines, x + 15, y + metric.artHeight + 27, 22, { maxLines: 2, ellipsis: true });
        ctx.fillStyle = '#d9bd83';
        ctx.font = `700 16px ${identityFont}`;
        ctx.fillText(`${card.cost} 마나`, x + 15, y + metric.height - 14);
        ctx.strokeStyle = 'rgba(231,210,172,.34)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, metric.width, metric.height);
      }
    }
    return canvas;
  }

  async downloadAllianceIdentity(type = 'image/png') {
    if (this.allianceExporting) return false;
    const issue = nicknameIssue(this.allianceDraft?.nickname || this.playerName());
    if (issue) {
      this.allianceDraft.issue = issue;
      this.render();
      return false;
    }
    this.allianceExporting = true;
    this.allianceDraft.notice = '프로필 카드 이미지를 만드는 중입니다…';
    this.render();
    try {
      const canvas = await this.buildAllianceIdentityCanvas();
      const blob = await this.canvasBlob(canvas, type, type === 'image/webp' ? 0.96 : undefined);
      const extension = type === 'image/webp' ? 'webp' : 'png';
      const safeName = String(this.allianceDraft.nickname || this.playerName()).replace(/[^0-9A-Za-z가-힣_-]+/g, '-').replace(/-+/g, '-');
      this.saveDeckShareBlob(blob, `프로필카드_${safeName}.${extension}`);
      this.allianceDraft.notice = `${extension.toUpperCase()} 프로필 카드를 ${canvas.width}×${canvas.height}로 저장했습니다.`;
      return true;
    } catch (error) {
      this.allianceDraft.issue = `프로필 카드 이미지를 저장하지 못했습니다: ${error?.message || error}`;
      return false;
    } finally {
      this.allianceExporting = false;
      this.render();
    }
  }


  renderWelcomeOnboarding() {
    const shell = this.el('section', 'welcome-onboarding');
    const card = this.el('section', 'welcome-onboarding-card');
    const emblem = this.playerEmblem();
    card.append(
      this.el('span', 'title-kicker', 'FIRST RECORD COMPLETE'),
      this.el('div', 'welcome-onboarding-sigil', emblem.sigil),
      this.el('h2', '', `${this.playerName()}님의 기록이 시작되었습니다`),
      this.el('p', 'muted', '세 개의 짧은 기초 훈련에서 마나, 전투, 승리 계산을 실제 카드로 익힐 수 있습니다.'),
    );
    const tools = this.el('div', 'welcome-onboarding-actions');
    tools.append(
      this.button('기초 훈련 시작', () => this.navigate('tutorial'), 'button primary'),
      this.button('나중에 · 홈으로', () => this.navigate('home')),
    );
    card.append(tools, this.el('small', 'muted', '튜토리얼은 언제든 홈이나 설정에서 다시 시작할 수 있습니다.'));
    shell.append(card);
    this.root.append(shell);
  }

  renderTutorialHub() {
    const shell = this.el('section', 'tutorial-hub');
    const header = this.el('section', 'panel tutorial-hub-header');
    const completed = this.tutorial.completedCount;
    header.append(
      this.el('span', 'lobby-kicker', 'BASIC ARCANE TRAINING'),
      this.el('h2', '', '기초 전투 훈련'),
      this.el('p', 'muted', '실제 전투 규칙을 사용하는 세 개의 짧은 장입니다. 훈련 결과는 솔로 전적에 기록되지 않습니다.'),
      this.el('div', 'tutorial-progress-summary', `${completed} / ${TUTORIAL_CHAPTERS.length}장 완료`),
    );
    shell.append(header);
    const grid = this.el('div', 'tutorial-chapter-grid');
    for (const chapter of TUTORIAL_CHAPTERS) {
      const done = this.tutorial.progress.completed.includes(chapter.id);
      const card = this.el('article', `panel tutorial-chapter-card ${done ? 'completed' : ''}`);
      card.append(
        this.el('span', 'tutorial-chapter-number', `제${chapter.number}장`),
        this.el('h3', '', chapter.title),
        this.el('p', 'muted', chapter.subtitle),
        this.el('span', `tutorial-status ${done ? 'done' : ''}`, done ? '완료' : '미완료'),
        this.button(done ? '다시 훈련' : '훈련 시작', () => this.startTutorialChapter(chapter.id), done ? 'button' : 'button primary'),
      );
      grid.append(card);
    }
    shell.append(grid);
    const tools = this.el('div', 'toolbar tutorial-hub-tools');
    tools.append(this.button('홈으로', () => this.navigate('home')));
    if (completed) tools.append(this.button('진행 기록 초기화', () => {
      if (typeof confirm === 'function' && !confirm('튜토리얼 진행 기록을 초기화하시겠습니까?')) return;
      this.tutorial.progress = resetTutorialProgress();
      this.syncTutorialProfile(this.tutorial.progress);
      this.render();
    }, 'button danger'));
    shell.append(tools);
    this.root.append(shell);
  }

  startTutorialChapter(chapterId) {
    const playerDeck = deepClone(this.data.decks.find(deck => deck.id === 'deck-tower') || this.data.decks[0]);
    const enemyDeck = deepClone(this.data.decks.find(deck => deck.id === 'deck-empire') || this.data.decks[1] || this.data.decks[0]);
    const tutorialData = deepClone(this.data);
    tutorialData.settings.secondPlayerBonus = 'manaToken';
    this.tutorial.start(chapterId);
    this.tutorialResult = null;
    this.pendingTarget = null;
    this.resetBattleActionFlow();
    this.playPreview = null;
    this.summonPlacement = null;
    this.cardInspector = null;
    this.heroPowerInspector = null;
    this.heroInspector = null;
    this.engine = new GameEngine(tutorialData, playerDeck, enemyDeck, {
      seed: 61000 + (this.tutorial.chapter?.number || 1),
      recordActions: false,
      testMode: true,
      aiDifficulty: 'easy',
      startingPlayer: 0,
      onChange: () => this.render(),
      requestAction: request => this.requestAction(request),
      requestTarget: (candidates, message, metadata) => this.requestTarget(candidates, message, metadata),
      onActionState: state => this.handleEngineActionState(state),
      present: event => this.present(event),
    });
    prepareTutorialScenario(this.engine, chapterId, this.playerName());
    this.view = 'game';
    this.renderNav();
    this.render();
    return true;
  }

  restartTutorialChapter() {
    const chapterId = this.tutorial?.chapter?.id || this.tutorial?.progress?.currentChapter || TUTORIAL_CHAPTERS[0].id;
    if (this.pendingTarget?.resolve) {
      const pending = this.pendingTarget;
      this.pendingTarget = null;
      pending.resolve(null);
    }
    this.engine?.cancelAttackerSelection?.();
    return this.startTutorialChapter(chapterId);
  }

  finishTutorialChapter(result) {
    if (!result?.chapterComplete) return false;
    this.tutorialResult = result;
    this.pendingTarget = null;
    this.resetBattleActionFlow();
    this.playPreview = null;
    this.summonPlacement = null;
    this.render();
    return true;
  }

  exitTutorial(destination = 'tutorial') {
    this.tutorial.stop();
    this.tutorialResult = null;
    this.engine = null;
    this.pendingTarget = null;
    this.resetBattleActionFlow();
    this.playPreview = null;
    this.summonPlacement = null;
    this.view = destination;
    this.renderNav();
    this.render();
    return true;
  }

  tutorialActionAllowed(action, context = {}) {
    if (!this.tutorial?.active || this.tutorialResult) return !this.tutorialResult;
    const allowed = this.tutorial.actionAllowed(action, context);
    if (!allowed) this.render();
    return allowed;
  }

  tutorialAfterAction(action, context = {}) {
    if (!this.tutorial?.active) return null;
    const result = this.tutorial.afterAction(action, context);
    if (result.chapterComplete) this.finishTutorialChapter(result);
    else this.render();
    return result;
  }

  rebuildCardInfoIndexes() {
    this.cardReferenceIndex = createCardReferenceIndex(this.data.cards || []);
    this.cardSearchIndex = createCardSearchIndex(this.data.cards || [], {
      tagLabels: TAG_LABELS,
      typeLabels: CARD_TYPE_LABELS,
      factionLabel: card => FACTION_LABELS[inferCardFaction(card)] || inferCardFaction(card),
      referenceIndex: this.cardReferenceIndex,
    });
  }

  setData(data, { persist = true } = {}) {
    this.data = persist ? saveData(data) : data;
    this.rebuildCardInfoIndexes();
    const repairReport = consumeDataRepairReport(this.data);
    if (repairReport.length) {
      this.startupRecoveryNotice = { type: 'success', text: `저장 데이터 자동 복구: ${repairReport.join(' ')}` };
      this.deckEditorMessage = { ...this.startupRecoveryNotice };
    }
    const playerDecks = playerDecksForSelection(this.data.decks);
    const officialEnemies = [...aiOpponentDecksForSelection(this.data.decks), ...hellfireOpponentDecksForSelection(this.data.decks)];
    const userEnemies = userAiOpponentDecksForSelection(this.data.decks);
    const enemyDecks = [...officialEnemies, ...userEnemies];
    const firstPlayerDeckId = playerDecks[0]?.id || null;
    const hasPlayerDeck = deckId => Boolean(deckId && playerDecks.some(deck => deck.id === deckId));
    const selectedEnemy = enemyDecks.find(deck => deck.id === this.gameSetup.enemyDeck) || null;
    if (!hasPlayerDeck(this.gameSetup.playerDeck)) this.gameSetup.playerDeck = firstPlayerDeckId;
    const sameOfficialDeck = Boolean(selectedEnemy && selectedEnemy.id === this.gameSetup.playerDeck && (selectedEnemy.official === true || selectedEnemy.systemOpponent === true));
    if (!selectedEnemy || sameOfficialDeck) {
      this.gameSetup.enemyDeck = null;
      this.opponentFaction = null;
      this.opponentSource = 'official';
    } else if (selectedEnemy.official !== true && selectedEnemy.systemOpponent !== true) {
      this.opponentFaction = null;
      this.opponentSource = 'user';
    } else {
      this.opponentSource = 'official';
      this.opponentFaction = selectedEnemy.hellfireOpponent ? null : (inferDeckFaction(selectedEnemy) || null);
    }
    if (!hasPlayerDeck(this.deckEditorId)) this.deckEditorId = firstPlayerDeckId;
    this.render();
  }

  setGameSetupDeck(side, deckId) {
    if (!['player', 'enemy'].includes(side)) return false;
    const candidates = side === 'player'
      ? playerDecksForSelection(this.data.decks)
      : [...aiOpponentDecksForSelection(this.data.decks), ...hellfireOpponentDecksForSelection(this.data.decks), ...userAiOpponentDecksForSelection(this.data.decks)];
    const deck = candidates.find(candidate => candidate.id === deckId);
    if (!deck) return false;
    this.gameSetup[`${side}Deck`] = deckId;
    if (side === 'player') {
      const enemyDeck = this.data.decks.find(candidate => candidate.id === this.gameSetup.enemyDeck);
      if (enemyDeck?.id === deckId && (enemyDeck.official === true || enemyDeck.systemOpponent === true)) {
        this.gameSetup.enemyDeck = null;
        this.opponentFaction = null;
        this.opponentSource = 'official';
      }
    }
    if (side === 'enemy') {
      const userDeckOpponent = deck.official !== true && deck.systemOpponent !== true;
      this.opponentSource = userDeckOpponent ? 'user' : 'official';
      if (deck.hellfireOpponent) {
        this.opponentFaction = null;
        this.aiDifficulty = 'hellfire';
        localStorage.setItem('magia-tcg-ai-difficulty', this.aiDifficulty);
      } else if (userDeckOpponent) {
        this.opponentFaction = null;
        this.restoreNormalDifficulty();
      } else {
        this.opponentFaction = inferDeckFaction(deck) || null;
      }
    }
    this.render();
    return true;
  }

  resolveStartingPlayer(override = null) {
    if (override === 0 || override === 1) return override;
    if (this.startingPlayerPreference === 'player') return 0;
    if (this.startingPlayerPreference === 'enemy') return 1;
    return Math.random() < 0.5 ? 0 : 1;
  }

  startingPlayerLabel(playerIndex = this.lastStartingPlayer) {
    if (playerIndex === 0) return '내가 선공';
    if (playerIndex === 1) return '상대가 선공';
    return '무작위 선공';
  }

  openPlayerDeckForMatchEdit({ source = 'setup', autoStart = false } = {}) {
    const deckId = this.gameSetup.playerDeck;
    if (!deckId) return false;
    this.engine = null;
    this.matchIntro = null;
    this.playPreview = null;
    this.mulliganSelection.clear();
    this.surrenderPrompt = false;
    this.endTurnWarning = false;
    this.resetCombatHistory();
    this.deckEditorId = deckId;
    this.matchDeckEditContext = {
      source,
      autoStart,
      originalPlayerDeckId: deckId,
      enemyDeckId: this.gameSetup.enemyDeck,
    };
    this.navigate('decks');
    return true;
  }

  cancelMatchDeckEdit() {
    const context = this.matchDeckEditContext;
    if (context?.originalPlayerDeckId && this.data.decks.some(deck => deck.id === context.originalPlayerDeckId)) {
      this.gameSetup.playerDeck = context.originalPlayerDeckId;
    }
    this.matchDeckEditContext = null;
    this.navigate('game');
    return true;
  }

  useEditedDeckForMatch(deck, { start = false } = {}) {
    if (!deck) return false;
    const issues = validateDeck(deck, this.data);
    if (issues.length || !resolveDeckHero(deck, this.data)) {
      this.deckEditorMessage = { type: 'error', text: issues.length ? issues.join(' ') : '이 덱에서 사용할 수 있는 영웅이 없습니다.' };
      this.render();
      return false;
    }
    this.gameSetup.playerDeck = deck.id;
    if (this.matchDeckEditContext?.enemyDeckId && this.data.decks.some(candidate => candidate.id === this.matchDeckEditContext.enemyDeckId)) {
      this.gameSetup.enemyDeck = this.matchDeckEditContext.enemyDeckId;
    }
    this.matchDeckEditContext = null;
    this.view = 'game';
    this.renderNav();
    this.render();
    if (start) this.startGame();
    return true;
  }

  defaultSoloRecord() {
    return { version: 1, total: 0, wins: 0, losses: 0, draws: 0, byPlayerDeck: {}, byMatchup: {}, recent: [] };
  }

  loadSoloRecord() {
    try {
      const parsed = JSON.parse(localStorage.getItem('magia-tcg-solo-record-v1') || 'null');
      if (!parsed || typeof parsed !== 'object') return this.defaultSoloRecord();
      return { ...this.defaultSoloRecord(), ...parsed, byPlayerDeck: { ...(parsed.byPlayerDeck || {}) }, byMatchup: { ...(parsed.byMatchup || {}) }, recent: Array.isArray(parsed.recent) ? parsed.recent.slice(0, 12) : [] };
    } catch {
      return this.defaultSoloRecord();
    }
  }

  saveSoloRecord() {
    try { localStorage.setItem('magia-tcg-solo-record-v1', JSON.stringify(this.soloRecord)); } catch {}
    return this.soloRecord;
  }

  matchRecordKey(playerDeckId, enemyDeckId) {
    return `${String(playerDeckId || 'unknown')}::${String(enemyDeckId || 'unknown')}`;
  }

  matchupRecord(playerDeckId = this.gameSetup.playerDeck, enemyDeckId = this.gameSetup.enemyDeck) {
    return this.soloRecord?.byMatchup?.[this.matchRecordKey(playerDeckId, enemyDeckId)] || { games: 0, wins: 0, losses: 0, draws: 0 };
  }

  recordCurrentMatch() {
    if (this.tutorial?.active || this.replaying || !this.engine?.state?.result) return false;
    const seedKey = String(this.engine.seed || '');
    if (seedKey && this.lastRecordedMatchSeed === seedKey) return false;
    const result = this.engine.state.result;
    const player = this.engine.player(0);
    const enemy = this.engine.player(1);
    const outcome = result.type === 'draw' ? 'draws' : result.winner === 0 ? 'wins' : 'losses';
    const record = this.soloRecord || this.defaultSoloRecord();
    record.total = (Number(record.total) || 0) + 1;
    record[outcome] = (Number(record[outcome]) || 0) + 1;
    const bump = target => {
      target.games = (Number(target.games) || 0) + 1;
      target[outcome] = (Number(target[outcome]) || 0) + 1;
      return target;
    };
    record.byPlayerDeck[player.deckId] = bump({ games: 0, wins: 0, losses: 0, draws: 0, ...(record.byPlayerDeck[player.deckId] || {}) });
    const matchupKey = this.matchRecordKey(player.deckId, enemy.deckId);
    record.byMatchup[matchupKey] = bump({ games: 0, wins: 0, losses: 0, draws: 0, ...(record.byMatchup[matchupKey] || {}) });
    record.recent = [{
      at: new Date().toISOString(),
      seed: this.engine.seed,
      outcome: outcome === 'wins' ? 'win' : outcome === 'losses' ? 'loss' : 'draw',
      playerDeckId: player.deckId,
      playerDeckName: player.deckName,
      enemyDeckId: enemy.deckId,
      enemyDeckName: enemy.deckName,
      turn: result.turn,
      playerHealth: Math.max(0, player.hero.health),
      enemyHealth: Math.max(0, enemy.hero.health),
      startingPlayer: this.engine.state.startingPlayer,
      aiDifficulty: this.aiDifficulty,
    }, ...(record.recent || [])].slice(0, 12);
    this.soloRecord = record;
    this.lastRecordedMatchSeed = seedKey;
    this.saveSoloRecord();
    return true;
  }

  resetSoloRecord() {
    this.soloRecord = this.defaultSoloRecord();
    this.lastRecordedMatchSeed = null;
    try { localStorage.removeItem('magia-tcg-solo-record-v1'); } catch {}
    this.render();
  }

  navigate(view) {
    if (this.pendingTarget && view !== 'game') return false;
    if (this.tutorial?.active && view !== 'game' && view !== 'tutorial') this.tutorial.stop();
    this.combatLogOpen = false;
    this.resetCombatHistory();
    this.statusInspector = null;
    this.deckInspector = null;
    this.catalogArtViewer = null;
    this.view = view;
    this.renderNav();
    this.render();
    return true;
  }

  openDeckLibrary(tab = 'my') {
    const next = ['my', 'official', 'catalog'].includes(tab) ? tab : 'my';
    this.deckLibraryTab = next;
    localStorage.setItem('magia-tcg-deck-library-tab', next);
    if (next === 'my') {
      const playerDecks = playerDecksForSelection(this.data.decks);
      const selected = playerDecks.find(deck => deck.id === this.deckEditorId);
      if (!selected) this.deckEditorId = playerDecks.find(deck => !deck.official)?.id || this.gameSetup.playerDeck || playerDecks[0]?.id;
    }
    return this.navigate('decks');
  }

  setDeckLibraryTab(tab) {
    const next = ['my', 'official', 'catalog'].includes(tab) ? tab : 'my';
    this.deckLibraryTab = next;
    localStorage.setItem('magia-tcg-deck-library-tab', next);
    if (next === 'my') {
      const playerDecks = playerDecksForSelection(this.data.decks);
      const selected = playerDecks.find(deck => deck.id === this.deckEditorId);
      if (!selected) this.deckEditorId = playerDecks.find(deck => !deck.official)?.id || this.gameSetup.playerDeck || playerDecks[0]?.id;
    }
    this.render();
    return true;
  }

  openSettings(returnView = this.view) {
    this.settingsReturnView = ['settings', 'profile', 'title'].includes(returnView) ? 'home' : returnView;
    return this.navigate('settings');
  }

  openHelp(returnView = this.view) {
    this.helpReturnView = ['help', 'tutorial', 'title'].includes(returnView) ? 'home' : returnView;
    return this.navigate('help');
  }

  availableAiOpponentDecks(faction = null) {
    return aiOpponentDecksForSelection(this.data.decks)
      .filter(deck => deck.id !== this.gameSetup.playerDeck)
      .filter(deck => !faction || inferDeckFaction(deck) === faction)
      .filter(deck => !validateDeck(deck, this.data).length && resolveDeckHero(deck, this.data));
  }

  availableHellfireOpponentDecks() {
    return hellfireOpponentDecksForSelection(this.data.decks)
      .filter(deck => deck.id !== this.gameSetup.playerDeck)
      .filter(deck => !validateDeck(deck, this.data).length && resolveDeckHero(deck, this.data));
  }

  userOpponentDecks({ validOnly = true } = {}) {
    const decks = userAiOpponentDecksForSelection(this.data.decks);
    if (!validOnly) return decks;
    return decks.filter(deck => !validateDeck(deck, this.data).length && resolveDeckHero(deck, this.data));
  }

  availableAllOpponentDecks() {
    return [...this.availableAiOpponentDecks(), ...this.availableHellfireOpponentDecks(), ...this.userOpponentDecks()];
  }

  restoreNormalDifficulty() {
    const mode = GAME_MODES.find(candidate => candidate.id === this.gameMode) || GAME_MODES[1];
    this.gameMode = mode.id;
    this.aiDifficulty = mode.difficulty;
    localStorage.setItem('magia-tcg-game-mode', this.gameMode);
    localStorage.setItem('magia-tcg-ai-difficulty', this.aiDifficulty);
  }

  chooseHellfireOpponent(deckId = null) {
    const candidates = this.availableHellfireOpponentDecks();
    const deck = candidates.find(candidate => candidate.id === deckId) || candidates[0];
    if (!deck) return false;
    this.opponentSource = 'official';
    this.opponentFaction = null;
    this.gameSetup.enemyDeck = deck.id;
    this.aiDifficulty = 'hellfire';
    localStorage.setItem('magia-tcg-ai-difficulty', this.aiDifficulty);
    this.render();
    return true;
  }

  chooseUserDeckOpponents() {
    this.restoreNormalDifficulty();
    this.opponentSource = 'user';
    this.opponentFaction = null;
    const selected = this.userOpponentDecks({ validOnly: false }).find(deck => deck.id === this.gameSetup.enemyDeck);
    if (!selected || selected.official === true || selected.systemOpponent === true) this.gameSetup.enemyDeck = null;
    this.render();
    return true;
  }

  chooseOfficialOpponents() {
    this.restoreNormalDifficulty();
    this.opponentSource = 'official';
    this.opponentFaction = null;
    const selected = [...aiOpponentDecksForSelection(this.data.decks), ...hellfireOpponentDecksForSelection(this.data.decks)].find(deck => deck.id === this.gameSetup.enemyDeck);
    if (!selected) this.gameSetup.enemyDeck = null;
    this.render();
    return true;
  }

  chooseOpponentFaction(faction) {
    if (!AI_FACTION_ORDER.includes(faction) || !this.availableAiOpponentDecks(faction).length) return false;
    this.restoreNormalDifficulty();
    this.opponentSource = 'official';
    this.opponentFaction = faction;
    this.gameSetup.enemyDeck = null;
    this.render();
    return true;
  }

  returnToOpponentFactions() {
    this.restoreNormalDifficulty();
    this.opponentSource = 'official';
    this.opponentFaction = null;
    this.gameSetup.enemyDeck = null;
    this.render();
    return true;
  }

  chooseRandomEnemyDeck(faction = null) {
    const candidates = this.availableAiOpponentDecks(faction || null);
    if (!candidates.length) return false;
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    this.opponentSource = 'official';
    this.gameSetup.enemyDeck = next.id;
    this.opponentFaction = inferDeckFaction(next) || null;
    this.render();
    return true;
  }

  chooseRandomUserEnemyDeck() {
    const candidates = this.userOpponentDecks();
    if (!candidates.length) return false;
    const next = candidates[Math.floor(Math.random() * candidates.length)];
    this.restoreNormalDifficulty();
    this.opponentSource = 'user';
    this.opponentFaction = null;
    this.gameSetup.enemyDeck = next.id;
    this.render();
    return true;
  }

  deckKeyCards(deck, count = 3) {
    if (!deck) return [];
    const rows = Array.isArray(deck.cards)
      ? deck.cards.map(row => [row.cardId, row.count])
      : Object.entries(deck.cards || {});
    const entries = rows.map(([cardId, copies]) => ({ card: this.data.cards.find(card => card.id === cardId), copies: Number(copies) || 0 })).filter(entry => entry.card && entry.copies > 0);
    return entries.sort((a, b) => {
      const score = entry => {
        const tags = new Set(entry.card.tags || []);
        return (tags.has('core') ? 8 : 0) + (tags.has('unique') ? 6 : 0) + (tags.has('keystone') ? 5 : 0) + (tags.has('engine') ? 4 : 0) + (tags.has('finisher') ? 3 : 0) + Number(entry.card.cost || 0) * 0.12;
      };
      return score(b) - score(a) || Number(b.card.cost || 0) - Number(a.card.cost || 0) || String(a.card.name || '').localeCompare(String(b.card.name || ''));
    }).slice(0, count).map(entry => entry.card);
  }

  deckTacticalWarning(deck) {
    if (!deck) return '상대 덱 정보를 확인할 수 없습니다.';
    const tags = new Set([...(deck.archetypeTags || [])]);
    const rows = Array.isArray(deck.cards) ? deck.cards : Object.entries(deck.cards || {}).map(([cardId, count]) => ({ cardId, count }));
    for (const row of rows) {
      const card = this.data.cards.find(candidate => candidate.id === row.cardId);
      for (const tag of card?.tags || []) tags.add(tag);
    }
    if (tags.has('haran') || tags.has('solitude')) return '하수인을 적게 유지할수록 강해집니다. 핵심 결투자를 제거하거나 여러 적을 강제로 전개시키는 수를 찾으세요.';
    if (tags.has('poison') || tags.has('suwume')) return '중독을 누적한 뒤 폭발적인 피해로 전환합니다. 상처 입은 하수인을 오래 남겨 두지 않는 편이 안전합니다.';
    if (tags.has('link') || tags.has('seria')) return '연결망이 완성되면 피해 분산과 봉합으로 전장을 오래 유지합니다. 연결의 중심이 되는 하수인을 먼저 끊으세요.';
    if (tags.has('bloodline') || tags.has('natalia')) return '흡혈과 재소환으로 장기전에 강합니다. 나탈리아를 반복해서 활용하지 못하도록 제거 시점을 조절하세요.';
    if (tags.has('progress') || tags.has('project') || tags.has('machine')) return '기술 단계와 프로젝트가 쌓일수록 후반 가치가 커집니다. 준비가 끝나기 전에 압박하거나 핵심 기계를 정리하세요.';
    if (tags.has('exile') || tags.has('hanna')) return '유폐로 핵심 하수인의 죽음 효과를 피하고 전장 주도권를 조절합니다. 유폐에서 돌아온 하수인의 출전 효과는 다시 발동하지 않습니다.';
    if (tags.has('equipment')) return '장비를 쌓은 하수인 한 체가 큰 위협이 됩니다. 장착 대상 제거와 장비 파괴 수단을 아껴 두세요.';
    if (tags.has('association') || tags.has('detective')) return '조건을 충족하며 카드 선택 폭을 넓히는 대응형 덱입니다. 장기전에서 자원 차이가 벌어지지 않게 압박하세요.';
    return deck.playstyle || '특정 한 장보다 기본적인 전장 교환과 마나 효율을 중시하는 덱입니다.';
  }

  renderNav() {
    const developerViews = new Set(['dev', 'art', 'sound', 'test']);
    const deckViews = new Set(['decks', 'catalog']);
    const activeBattle = Boolean(this.engine) && !this.engine?.state?.result && !this.tutorial?.active;
    const items = activeBattle
      ? [['game', '현재 대전']]
      : [['home', '홈'], ['game', '대전'], ['decks', '덱'], ['dev', '제작 도구']];
    this.nav.innerHTML = '';
    if (this.utilityNav) this.utilityNav.innerHTML = '';
    if (['title', 'profile', 'welcome'].includes(this.view)) return;
    for (const [id, label] of items) {
      const button = document.createElement('button');
      button.textContent = label;
      const active = id === 'dev' ? developerViews.has(this.view) : id === 'decks' ? deckViews.has(this.view) : this.view === id;
      button.className = active ? 'active' : '';
      button.disabled = (Boolean(this.pendingTarget) || this.replaying || this.tutorial?.active) && id !== 'game';
      button.onclick = () => id === 'decks' ? this.openDeckLibrary(this.deckLibraryTab) : this.navigate(id);
      this.nav.append(button);
    }
    if (this.utilityNav) {
      const help = document.createElement('button');
      help.textContent = '도움말·훈련';
      help.className = ['help', 'tutorial'].includes(this.view) ? 'active utility-button' : 'utility-button';
      help.disabled = Boolean(this.pendingTarget) || this.replaying;
      help.onclick = () => this.openHelp(this.view);
      const alliance = document.createElement('button');
      alliance.textContent = '프로필 카드';
      alliance.className = this.view === 'alliance' ? 'active utility-button' : 'utility-button';
      alliance.disabled = activeBattle || Boolean(this.pendingTarget) || this.replaying;
      alliance.onclick = () => this.openAllianceIdentity(this.view);
      const settings = document.createElement('button');
      settings.textContent = '설정';
      settings.className = this.view === 'settings' ? 'active utility-button' : 'utility-button';
      settings.disabled = Boolean(this.pendingTarget) || this.replaying;
      settings.onclick = () => this.openSettings(this.view);
      this.utilityNav.append(help, alliance, settings);
    }
  }

  render() {
    const viewportRestore = this.pendingViewportRestore;
    this.pendingViewportRestore = null;
    this.clearBattleQuickPeek();
    this.hideMechanicTooltip();
    this.root.innerHTML = '';
    this.updateShellMode();
    this.updateResponsiveLayout();
    this.updateAudioScene();
    ({
      title: () => renderTitleScreen(this),
      profile: () => this.renderProfileSetup(),
      alliance: () => this.renderAllianceIdentity(),
      welcome: () => this.renderWelcomeOnboarding(),
      tutorial: () => this.renderTutorialHub(),
      home: () => this.renderLobby(),
      game: () => this.renderGame(),
      decks: () => this.renderDecks(),
      catalog: () => { this.deckLibraryTab = 'catalog'; this.renderDecks(); },
      settings: () => this.renderSettings(),
      dev: () => this.renderDeveloperHub(),
      art: () => renderArtworkStudioView(this),
      sound: () => renderSoundStudioView(this),
      test: () => renderTestLabView(this),
      data: () => this.renderData(),
      help: () => this.renderHelp(),
    }[this.view] || (() => this.renderLobby()))();
    const globalArtViewer = this.renderCatalogArtViewer();
    if (globalArtViewer) this.root.append(globalArtViewer);
    const combatLogOverlay = this.renderCombatLogOverlay();
    if (combatLogOverlay) this.root.append(combatLogOverlay);
    const statusOverlay = this.renderStatusInspector();
    if (statusOverlay) this.root.append(statusOverlay);
    const battleTopbarToggle = this.renderBattleTopbarToggle();
    if (battleTopbarToggle && !this.root.querySelector?.('.battle-rail-menu-toggle')) this.root.append(battleTopbarToggle);
    if (viewportRestore && typeof globalThis.requestAnimationFrame === 'function') {
      const restore = () => {
        try { globalThis.scrollTo?.({ left: viewportRestore.x, top: viewportRestore.y, behavior: 'auto' }); } catch {
          try { globalThis.scrollTo?.(viewportRestore.x, viewportRestore.y); } catch {}
        }
        const sidebar = this.root.querySelector?.('.battle-sidebar');
        if (sidebar && Number.isFinite(viewportRestore.sidebarScrollTop)) sidebar.scrollTop = viewportRestore.sidebarScrollTop;
      };
      globalThis.requestAnimationFrame(() => {
        restore();
        globalThis.requestAnimationFrame?.(restore);
      });
    }
  }

  preserveViewportForCardInspection() {
    const sidebar = this.root?.querySelector?.('.battle-sidebar');
    this.pendingViewportRestore = {
      x: Number(globalThis.scrollX) || 0,
      y: Number(globalThis.scrollY) || 0,
      sidebarScrollTop: Number(sidebar?.scrollTop) || 0,
    };
    try { globalThis.document?.activeElement?.blur?.(); } catch {}
  }

  el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  button(text, onClick, className = 'button') {
    const b = this.el('button', className, text);
    b.type = 'button';
    b.onclick = onClick;
    return b;
  }


  stateChip({ icon = '◆', label = '', valueText = '', title = '', tone = 'generic', description = '' } = {}) {
    const descriptor = { icon, label, valueText, title: title || label, tone, description: description || MECHANIC_GLOSSARY[label] || title || label };
    const chip = this.button('', event => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      this.statusInspector = descriptor;
      this.render();
    }, `state-chip tone-${tone}`);
    chip.type = 'button';
    chip.title = descriptor.title;
    chip.setAttribute?.('aria-label', `${descriptor.title}. 클릭하여 설명 보기`);
    chip.append(
      this.el('span', 'state-chip-icon', icon),
      this.el('span', 'state-chip-label', label),
    );
    if (valueText !== '' && valueText !== null && valueText !== undefined) chip.append(this.el('strong', 'state-chip-value', String(valueText)));
    return chip;
  }

  closeStatusInspector() {
    if (!this.statusInspector) return false;
    this.statusInspector = null;
    this.render();
    return true;
  }

  renderStatusInspector() {
    const descriptor = this.statusInspector;
    if (!descriptor) return null;
    const overlay = this.el('section', 'status-inspector-overlay');
    overlay.setAttribute?.('role', 'dialog');
    overlay.setAttribute?.('aria-modal', 'true');
    overlay.setAttribute?.('aria-label', `${descriptor.label || '상태'} 설명`);
    const panel = this.el('div', `status-inspector-panel tone-${descriptor.tone || 'generic'}`);
    const head = this.el('div', 'status-inspector-head');
    head.append(
      this.el('span', 'status-inspector-icon', descriptor.icon || '◆'),
      this.el('h2', '', descriptor.label || '상태 정보'),
      this.button('닫기', () => this.closeStatusInspector(), 'button'),
    );
    panel.append(head);
    if (descriptor.valueText !== '' && descriptor.valueText !== null && descriptor.valueText !== undefined) panel.append(this.el('div', 'status-inspector-value', `현재 수치 · ${descriptor.valueText}`));
    panel.append(this.el('p', 'status-inspector-current', descriptor.title || descriptor.label || ''), this.el('p', 'status-inspector-description', descriptor.description || '이 상태에 대한 추가 설명이 없습니다.'));
    overlay.append(panel);
    overlay.onclick = event => { if (event.target === overlay) this.closeStatusInspector(); };
    return overlay;
  }

  renderStatusStrip({ tags = [], statuses = {}, equipment = [], links = [], compact = false, deathEffect = false, maxItems = null } = {}) {
    const strip = this.el('div', `unit-state-strip ${compact ? 'compact' : ''}`);
    const chips = [];
    const inactiveStealthTaunt = Number(this.engine?.engineRulesVersion || 0) >= 38
      && (tags || []).includes('stealth')
      && (tags || []).includes('taunt');
    for (const tag of ['taunt', 'shield', 'stealth', 'rush', 'charge', 'lifesteal', 'immune']) {
      if (!(tags || []).includes(tag)) continue;
      if (tag === 'taunt' && inactiveStealthTaunt) continue;
      const visual = COMBAT_TAG_VISUALS[tag];
      chips.push({ ...visual, title: visual.label, description: MECHANIC_GLOSSARY[visual.label] || `${visual.label} 키워드입니다.` });
    }
    if (deathEffect) chips.push({ icon: '☠', label: '사망 시', tone: 'death', title: '죽을 때 효과가 발동합니다.', description: '이 하수인이 죽으면 카드에 적힌 사망 시 효과가 즉시 발동합니다.' });
    for (const [statusId, value] of Object.entries(statuses || {})) {
      const descriptor = statusVisualDescriptor(statusId, value);
      if (descriptor) chips.push(descriptor);
    }
    if ((equipment || []).length) chips.push({ icon: '⚔', label: '장비', valueText: equipment.length, tone: 'equipment', title: `장비 · ${equipment.join(' · ')}` });
    if ((links || []).length) chips.push({ icon: '⌁', label: '연결', valueText: links.length, tone: 'link', title: `연결 · ${links.join(' · ')}` });
    const limit = Number.isInteger(maxItems) && maxItems > 0 ? maxItems : chips.length;
    for (const descriptor of chips.slice(0, limit)) strip.append(this.stateChip(descriptor));
    if (chips.length > limit) strip.append(this.stateChip({ icon: '+', label: '추가 상태', valueText: chips.length - limit, tone: 'generic', title: chips.slice(limit).map(chip => chip.title || chip.label).join(' · ') }));
    return strip;
  }

  zoneCounterButton({ label, count, icon, description, className, onClick }) {
    const button = this.button('', onClick, `zone-button ${className || ''}`.trim());
    button.title = description || label;
    button.setAttribute?.('aria-label', `${label} ${count}장. ${description || ''}`.trim());
    const iconNode = this.el('span', 'zone-button-icon', icon);
    const copy = this.el('span', 'zone-button-copy');
    copy.append(this.el('strong', '', String(count)), this.el('small', '', label));
    button.append(iconNode, copy);
    return button;
  }

  registerRuntimeAssetFallbacks(entries = {}) {
    for (const [primary, fallback] of Object.entries(entries || {})) {
      const primaryPath = normalizedAssetPath(primary);
      const fallbackPath = normalizedAssetPath(fallback);
      if (!primaryPath || !fallbackPath) continue;
      this.runtimeAssetFallbacks.set(primaryPath, fallbackPath);
      this.assetProbeState.delete(primaryPath);
      this.assetFallbackFailures.delete(primaryPath);
    }
  }

  assetFallbackFor(value) {
    const path = normalizedAssetPath(value);
    return this.runtimeAssetFallbacks.get(path) || fallbackAssetUrl(path) || null;
  }

  queueAssetFallbackRender() {
    if (this.assetFallbackRenderQueued) return;
    this.assetFallbackRenderQueued = true;
    const run = () => {
      this.assetFallbackRenderQueued = false;
      try { this.render(); } catch {}
    };
    if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(run);
    else setTimeout(run, 0);
  }

  probeAssetFallback(primaryValue, fallbackValue) {
    if (typeof Image === 'undefined') return;
    const primary = normalizedAssetPath(primaryValue);
    const fallback = normalizedAssetPath(fallbackValue);
    if (!primary || !fallback || this.assetProbeState.has(primary)) return;
    this.assetProbeState.set(primary, 'pending');
    const probe = new Image();
    probe.decoding = 'async';
    probe.onload = () => this.assetProbeState.set(primary, 'ok');
    probe.onerror = () => {
      const fallbackProbe = new Image();
      fallbackProbe.decoding = 'async';
      fallbackProbe.onload = () => {
        this.assetProbeState.set(primary, 'fallback');
        this.assetFallbackFailures.set(primary, fallback);
        this.queueAssetFallbackRender();
      };
      fallbackProbe.onerror = () => this.assetProbeState.set(primary, 'missing');
      fallbackProbe.src = fallback.startsWith('./') ? fallback : `./${fallback}`;
    };
    probe.src = primary.startsWith('./') ? primary : `./${primary}`;
  }

  safeAssetUrl(value) {
    const url = String(value || '').trim();
    if (!url) return null;
    if (/^(?:\.\/)?assets\/[0-9A-Za-z가-힣_./-]+$/.test(url)) {
      const path = normalizedAssetPath(url);
      const fallback = this.assetFallbackFor(path);
      const failedPath = this.assetFallbackFailures.get(path);
      if (failedPath) return failedPath.startsWith('./') ? failedPath : `./${failedPath}`;
      if (fallback) this.probeAssetFallback(path, fallback);
      return path.startsWith('./') ? path : `./${path}`;
    }
    if (/^data:image\/(?:png|jpeg|webp|gif|avif);base64,[0-9A-Za-z+/=]+$/.test(url)) return url;
    if (/^blob:[0-9A-Za-z:/?&=._~-]+$/.test(url)) return url;
    return null;
  }

  normalizeArtCrop(crop) {
    const source = crop && typeof crop === 'object' ? crop : {};
    const clamp = (value, min, max, fallback) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : fallback));
    return {
      x: clamp(source.x, 0, 1, 0.5),
      y: clamp(source.y, 0, 1, 0.5),
      zoom: clamp(source.zoom, 1, 3, 1),
    };
  }

  applyCardArtFrame(container, artUrl, crop) {
    if (!container) return;
    const safeUrl = this.safeAssetUrl(artUrl);
    container.textContent = '';
    if (container.classList?.toggle) container.classList.toggle('has-art', Boolean(safeUrl));
    else if ('className' in container) {
      const names = new Set(String(container.className || '').split(/\s+/).filter(Boolean));
      if (safeUrl) names.add('has-art'); else names.delete('has-art');
      container.className = [...names].join(' ');
    }
    if (!safeUrl) return;
    const safeCrop = this.normalizeArtCrop(crop);
    const media = this.el('div', 'card-art-media');
    if (!media.style) media.style = {};
    media.style.backgroundImage = `url(${JSON.stringify(safeUrl)})`;
    media.style.backgroundPosition = `${(safeCrop.x * 100).toFixed(2)}% ${(safeCrop.y * 100).toFixed(2)}%`;
    media.style.transform = `scale(${safeCrop.zoom})`;
    container.append(media);
  }


  applyHeroPortraitFrame(container, artUrl, crop) {
    if (!container) return;
    const safeUrl = this.safeAssetUrl(artUrl);
    if (container.classList?.toggle) container.classList.toggle('has-art', Boolean(safeUrl));
    if (!container.style) container.style = {};
    if (!safeUrl) {
      container.style.backgroundImage = '';
      container.style.backgroundPosition = '';
      container.style.backgroundSize = '';
      return;
    }
    const safeCrop = this.normalizeArtCrop(crop);
    container.style.backgroundImage = `url(${JSON.stringify(safeUrl)})`;
    container.style.backgroundPosition = `${(safeCrop.x * 100).toFixed(2)}% ${(safeCrop.y * 100).toFixed(2)}%`;
    container.style.backgroundSize = `${(safeCrop.zoom * 100).toFixed(1)}%`;
    container.style.backgroundRepeat = 'no-repeat';
  }

  cardReferenceCards(card) {
    return cardReferenceDetails(card, this.cardReferenceIndex);
  }

  hideCardReferencePreview() {
    const node = this.cardReferencePreviewNode;
    if (node?.remove) node.remove();
    this.cardReferencePreviewNode = null;
  }

  showCardReferencePreview(card, anchor) {
    if (!card || typeof document === 'undefined') return false;
    this.hideCardReferencePreview();
    const preview = this.el('aside', 'card-reference-preview');
    preview.setAttribute?.('role', 'tooltip');
    preview.append(
      this.el('strong', 'card-reference-preview-name', card.name),
      this.el('span', 'card-reference-preview-meta', `${card.cost || 0}마나 · ${CARD_TYPE_LABELS[card.type] || card.type}${card.type === 'unit' ? ` · ${card.attack}/${card.health}` : ''}`),
    );
    const rules = this.el('p', 'card-reference-preview-text');
    rules.innerHTML = this.formatMechanicText(card.text || '효과 없음');
    preview.append(rules);
    document.body.append(preview);
    const rect = anchor?.getBoundingClientRect?.() || { left: 16, right: 16, top: 16, bottom: 16 };
    const bounds = preview.getBoundingClientRect?.() || { width: 300, height: 160 };
    const gap = 10;
    let left = rect.right + gap;
    let top = rect.top;
    if (left + bounds.width > globalThis.innerWidth - 12) left = Math.max(12, rect.left - bounds.width - gap);
    if (top + bounds.height > globalThis.innerHeight - 12) top = Math.max(12, globalThis.innerHeight - bounds.height - 12);
    preview.style.left = `${Math.round(left)}px`;
    preview.style.top = `${Math.round(top)}px`;
    this.cardReferencePreviewNode = preview;
    return true;
  }

  renderCardReferenceSection(card, { includeIncoming = false, compact = false, onSelect = null } = {}) {
    const details = this.cardReferenceCards(card);
    if (!details.outgoing.length && (!includeIncoming || !details.incoming.length)) return null;
    const section = this.el('section', `card-reference-section ${compact ? 'compact' : ''}`);
    const addGroup = (label, cards, reverse = false) => {
      if (!cards.length) return;
      const group = this.el('div', `card-reference-group ${reverse ? 'reverse' : ''}`);
      group.append(this.el('span', 'card-reference-label', label));
      const chips = this.el('div', 'card-reference-chips');
      for (const referenced of cards) {
        const chip = this.button(referenced.name, event => {
          event?.stopPropagation?.();
          this.hideCardReferencePreview();
          if (typeof onSelect === 'function') onSelect(referenced);
          else if (this.engine) this.selectCardForInspection(referenced, { zone: 'reference' });
          else if (this.view === 'decks' && this.deckLibraryTab === 'catalog') {
            this.catalogState.selectedCardId = referenced.id;
            this.catalogState.availability = referenced.collectible === false ? 'token' : this.catalogState.availability;
            this.render();
          } else this.showCardReferencePreview(referenced, event?.currentTarget || chip);
        }, 'card-reference-chip');
        chip.type = 'button';
        chip.setAttribute?.('aria-label', `${referenced.name} 카드 정보 보기`);
        chip.onmouseenter = () => this.showCardReferencePreview(referenced, chip);
        chip.onmouseleave = () => this.hideCardReferencePreview();
        chip.onfocus = () => this.showCardReferencePreview(referenced, chip);
        chip.onblur = () => this.hideCardReferencePreview();
        chips.append(chip);
      }
      group.append(chips);
      section.append(group);
    };
    addGroup('생성·참조 카드', details.outgoing);
    if (includeIncoming) addGroup('이 카드를 만드는 카드', details.incoming, true);
    return section;
  }

  cardHistorySnapshot(card) {
    if (!card) return null;
    return {
      id: card.id || null,
      name: card.name || '알 수 없는 카드',
      type: card.type || 'unknown',
      cost: Number(card.cost || 0),
      attack: Number.isFinite(Number(card.attack)) ? Number(card.attack) : null,
      health: Number.isFinite(Number(card.health)) ? Number(card.health) : null,
      text: String(card.text || '효과 없음'),
      tags: [...(card.tags || [])],
    };
  }

  combatHistoryResultText(event) {
    if (!event) return '';
    if (event.type === 'damage') {
      if (event.preventedReason === 'shield') return `${event.targetName || '대상'}의 보호막이 피해를 막음`;
      return `${event.targetName || '대상'}에게 ${event.amount || 0} 피해`;
    }
    if (event.type === 'heal') return `${event.targetName || '대상'} ${event.amount || 0} 회복`;
    if (event.type === 'repair') return `${event.targetName || '대상'} ${event.amount || 0} 봉합`;
    if (event.type === 'death') return `${event.cardName || '하수인'} 파괴${event.destination ? ` → ${event.destination}` : ''}`;
    if (event.type === 'draw') return event.burned ? `${event.owner === 0 ? '내' : '상대'} 손패 초과로 ${event.cardName || '카드'} 소실` : `${event.owner === 0 ? '내' : '상대'} ${event.cardName || '카드'} 뽑음`;
    if (event.type === 'projectComplete') return `프로젝트 완료`;
    if (event.type === 'connect') return '연결 형성';
    if (event.type === 'disconnect') return '연결 해제';
    if (event.type === 'linkSpread') return `연결망으로 ${event.amount || 0} 피해 분산`;
    if (event.type === 'effect') {
      const cardName = event.cardId ? this.data.cards.find(card => card.id === event.cardId)?.name : null;
      const amount = Number.isFinite(Number(event.amount)) ? ` ${event.amount}` : '';
      const labels = { createCard: '카드 생성', summon: '하수인 소환', searchCard: '카드 탐색', reduceRandomHandCost: '무작위 손패 비용 감소', discoverCard: '카드 발견', draw: '카드 뽑기', buff: '능력치 강화', stat: '능력치 변경', applyStatus: '상태 부여', gainMana: '마나 획득', exile: '유폐', returnExiled: '유폐 카드 회수', damage: '피해', consumeHandFuelForDamage: '연료 비례 피해', heal: '회복', repair: '봉합' };
      return `${labels[event.effectType] || event.effectType || '효과 처리'}${cardName ? ` · ${cardName}` : ''}${amount}`;
    }
    return '';
  }

  rememberStructuredCombatEvent(event) {
    if (!Array.isArray(this.combatHistory)) this.combatHistory = [];
    if (!event) return;
    if (['aiStep', 'turnStart', 'mulliganStart'].includes(event.type)) this.currentCombatHistoryEntry = null;
    if (['aiThink', 'aiStep', 'mulliganStart', 'mulligan', 'turnStart', 'secondPlayerBonus'].includes(event.type)) return;
    this.combatHistorySequence = Math.max(0, Number(this.combatHistorySequence) || 0) + 1;
    const sequence = this.combatHistorySequence;
    const makeEntry = ({ label, card = null, type = event.type }) => ({
      id: `combat-${this.engine?.seed || 'match'}-${sequence}`,
      sequence,
      turn: this.engine?.state?.turn || 0,
      owner: Number.isInteger(event.owner) ? event.owner : Number.isInteger(event.sourceOwner) ? event.sourceOwner : null,
      type,
      label,
      cardId: card?.id || event.cardId || event.sourceCardId || null,
      cardSnapshot: this.cardHistorySnapshot(card),
      paidMana: Number.isFinite(Number(event.paidMana)) ? Number(event.paidMana) : null,
      targets: [event.targetName, ...(event.targetNames || [])].filter(Boolean),
      results: [],
    });

    if (event.type === 'cardPlay') {
      let card = this.data.cards.find(candidate => candidate.id === event.cardId) || null;
      if (event.cardType === 'heroPower') {
        const power = this.engine?.player(event.owner)?.hero?.power;
        card = { id: event.cardId, name: event.cardName || power?.name, type: 'heroPower', cost: event.paidMana, text: power?.text || '영웅 능력' };
      }
      const entry = makeEntry({ label: event.cardName || card?.name || '카드 사용', card, type: 'cardPlay' });
      this.combatHistory.push(entry);
      this.currentCombatHistoryEntry = entry;
    } else if (event.type === 'attack') {
      const located = event.attackerId ? this.findCardInstance(event.attackerId) : null;
      const card = located?.entry?.cardId ? this.data.cards.find(candidate => candidate.id === located.entry.cardId) : null;
      const entry = makeEntry({ label: `${event.attackerName || card?.name || '하수인'} → ${event.targetName || '대상'}`, card, type: 'attack' });
      this.combatHistory.push(entry);
      this.currentCombatHistoryEntry = entry;
    } else if (event.type === 'projectComplete') {
      const card = this.data.cards.find(candidate => candidate.id === event.cardId) || null;
      const entry = makeEntry({ label: `${card?.name || '프로젝트'} 완료`, card, type: 'projectComplete' });
      entry.results.push('완료 효과 발동');
      this.combatHistory.push(entry);
      this.currentCombatHistoryEntry = entry;
    } else {
      const result = this.combatHistoryResultText(event);
      if (!result) return;
      const sourceCardId = event.sourceCardId || null;
      let entry = this.currentCombatHistoryEntry;
      if (sourceCardId && entry?.cardId && sourceCardId !== entry.cardId) entry = null;
      if (!entry || ['gameEnd'].includes(event.type)) {
        const card = sourceCardId ? this.data.cards.find(candidate => candidate.id === sourceCardId) : event.cardId ? this.data.cards.find(candidate => candidate.id === event.cardId) : null;
        entry = makeEntry({ label: card?.name || result, card, type: event.type });
        this.combatHistory.push(entry);
        this.currentCombatHistoryEntry = entry;
      }
      if (!entry.results.includes(result)) entry.results.push(result);
    }
  }

  resetCombatHistory() {
    this.effectResolution = null;
    this.recentActions = [];
    this.combatHistory = [];
    this.combatHistorySequence = 0;
    this.currentCombatHistoryEntry = null;
    this.combatLogSelectionId = null;
    this.combatLogScrollTop = 0;
    this.combatLogNotice = null;
  }

  cardElement(card, options = {}) {
    const node = document.querySelector('#card-template').content.firstElementChild.cloneNode(true);
    const faction = inferCardFaction(card) || 'neutral';
    const visualKind = cardVisualKind(card);
    const visualLabel = cardVisualLabel(card);
    const visualSigil = cardSigil(card);
    node.classList.add(`faction-${faction}`, `type-${card.type || 'unknown'}`, `kind-${visualKind}`);
    if ((card.tags || []).includes('unique')) node.classList.add('is-unique-card');
    if (isLeadCard(card)) node.classList.add('is-lead-card');
    if (options.battlefieldUnit) {
      node.classList.add('battlefield-unit-card');
      for (const tag of options.tags || []) if (COMBAT_TAG_VISUALS[tag]) node.classList.add(`has-${tag}`);
      if (options.deathEffect) node.classList.add('has-death-effect');
      if (Number(options.health) < Number(options.maxHealth ?? card.health)) node.classList.add('is-damaged-unit');
    }
    if (node.dataset) {
      node.dataset.faction = faction;
      node.dataset.cardId = card.id || '';
      node.dataset.kind = visualKind;
      node.dataset.kindLabel = visualLabel;
    } else {
      node.setAttribute?.('data-faction', faction);
      node.setAttribute?.('data-card-id', card.id || '');
      node.setAttribute?.('data-kind', visualKind);
      node.setAttribute?.('data-kind-label', visualLabel);
    }
    node.setAttribute?.('aria-label', `${card.name || '카드'} · 비용 ${options.cost ?? card.cost ?? 0}`);
    const shownCost = options.cost ?? card.cost;
    const costNode = node.querySelector('.card-cost');
    costNode.textContent = shownCost;
    if (shownCost !== card.cost) costNode.classList.add('modified');
    node.querySelector('.card-name').textContent = card.name;
    node.querySelector('.card-name').setAttribute?.('data-label', visualLabel);
    if (!options.battlefieldUnit && typeof document.createElement === 'function' && typeof node.append === 'function') {
      const kindBadge = this.el('div', 'card-kind-badge', visualLabel);
      kindBadge.setAttribute?.('aria-hidden', 'true');
      const sigil = this.el('div', 'card-sigil', visualSigil);
      sigil.setAttribute?.('aria-hidden', 'true');
      node.append(kindBadge, sigil);
    }
    const art = node.querySelector('.card-art');
    const artUrl = this.safeAssetUrl(card.artUrl || card.imageUrl);
    if (art.dataset) art.dataset.assetSlot = `card:${card.id || 'unknown'}`;
    else art.setAttribute?.('data-asset-slot', `card:${card.id || 'unknown'}`);
    if (artUrl) {
      this.applyCardArtFrame(art, artUrl, card.artCrop);
    } else {
      art.classList?.remove?.('has-art');
      art.classList?.add?.('no-art-placeholder');
      art.textContent = card.type === 'unit' ? '♟' : card.type === 'equipment' ? '⚔' : card.type === 'project' ? '▣' : '✦';
      art.setAttribute?.('data-fallback-label', visualLabel);
    }
    const cardTextNode = node.querySelector('.card-text');
    cardTextNode.innerHTML = `<span class="card-rules">${this.formatMechanicText(card.text || '')}</span><div class="status-line">${visibleCardTagLabels(card.tags).map(label => this.escape(label)).join(' · ')}</div>`;
    if (options.showReferences !== false && !options.compact && !options.handMinimal && !options.battlefieldUnit) {
      const references = this.renderCardReferenceSection(card, { compact: true });
      if (references) cardTextNode.append(references);
    }
    if (options.compact) node.classList.add('compact-card');
    if (options.deckListArtFocus) node.classList.add('deck-list-art-card');
    if (options.handMinimal) {
      node.classList.add('hand-minimal-card');
      const normalizedNameLength = String(card.name || '').replace(/\s+/g, '').length;
      if (normalizedNameLength >= 13) node.classList.add('hand-name-very-long');
      else if (normalizedNameLength >= 9) node.classList.add('hand-name-long');
      node.querySelector('.card-name')?.setAttribute?.('title', card.name || '카드');
      if (card.type === 'unit') {
        const hoverStats = this.el('span', 'hand-hover-stats');
        hoverStats.append(
          this.el('span', 'hand-hover-attack', `⚔ ${options.attack ?? card.attack}`),
          this.el('span', 'hand-hover-health', `♥ ${options.health ?? card.health}`),
        );
        hoverStats.setAttribute?.('aria-label', `공격력 ${options.attack ?? card.attack}, 생명력 ${options.health ?? card.health}`);
        node.append(hoverStats);
      }
    }
    const statsNode = node.querySelector('.card-stats');
    if (options.battlefieldUnit && card.type === 'unit') {
      statsNode.textContent = '';
      const shownAttack = options.attack ?? card.attack;
      const shownHealth = options.health ?? card.health;
      const maxHealth = options.maxHealth ?? card.health;
      costNode.textContent = String(card.cost ?? 0);
      costNode.title = `카드 비용 ${card.cost ?? 0}`;
      costNode.setAttribute?.('aria-label', `카드 비용 ${card.cost ?? 0}`);
      const attackBadge = this.el('span', `battlefield-stat battlefield-attack ${Number(shownAttack) > Number(card.attack) ? 'buffed' : Number(shownAttack) < Number(card.attack) ? 'reduced' : ''}`, String(shownAttack));
      attackBadge.title = `공격력 ${shownAttack}${Number(shownAttack) !== Number(card.attack) ? ` · 기본 ${card.attack}` : ''}`;
      const healthBadge = this.el('span', `battlefield-stat battlefield-health ${Number(shownHealth) < Number(maxHealth) ? 'damaged' : Number(maxHealth) > Number(card.health) ? 'buffed' : ''}`, String(shownHealth));
      healthBadge.title = `생명력 ${shownHealth}/${maxHealth}`;
      statsNode.append(attackBadge, healthBadge);
    } else statsNode.textContent = card.type === 'unit'
      ? `${options.attack ?? card.attack} / ${options.health ?? card.health}`
      : card.type === 'equipment'
        ? `장비 ${card.equip?.attack ? `공+${card.equip.attack}` : ''}${card.equip?.health ? ` 체+${card.equip.health}` : ''}${card.equip?.grantTags?.includes('charge') ? ' 돌진' : card.equip?.grantTags?.includes('rush') ? ' 속공' : ''}`.trim()
        : card.type === 'project'
          ? `프로젝트 ${options.progress ?? 0}/${card.project?.goal ?? '?'}`
          : '주문';
    if (options.clickable) {
      node.classList.add('clickable');
      node.tabIndex = 0;
    }
    if (options.disabled) node.classList.add('disabled');
    if (options.instanceId && this.isCardInspected(options.instanceId, card.id)) node.classList.add('inspected-card');
    if (options.onClick) {
      node.onclick = options.onClick;
      node.onkeydown = event => {
        if (!['Enter', ' '].includes(event.key)) return;
        event.preventDefault?.();
        options.onClick(event);
      };
    }
    if (!options.handMinimal && artUrl && typeof options.onArtOpen === 'function') {
      const artOpen = this.button('⌕', event => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        options.onArtOpen(card, event);
      }, `battle-art-open-button ${options.battlefieldUnit ? 'on-field' : 'in-hand'}`);
      artOpen.title = `${card.name} 원본 일러스트 확대`;
      artOpen.setAttribute?.('aria-label', `${card.name} 원본 일러스트 확대`);
      artOpen.draggable = false;
      node.append(artOpen);
    }
    return node;
  }

  inspectHero(owner) {
    if (!this.engine || !Number.isInteger(owner) || !this.engine.player(owner)?.hero) return false;
    this.preserveViewportForCardInspection();
    this.battleInspectionAnchor = { xRatio: owner === 0 ? .26 : .62, yRatio: owner === 0 ? .84 : .14, zone: 'hero', owner };
    this.cardInspector = null;
    this.heroPowerInspector = null;
    this.heroInspector = { owner };
    if (this.layoutProfile?.narrow || this.layoutProfile?.safeScroll) this.battleSidebarOpen = true;
    this.render();
    return true;
  }

  clearHeroInspection() {
    if (!this.heroInspector) return false;
    this.preserveViewportForCardInspection();
    this.heroInspector = null;
    this.render();
    return true;
  }

  inspectHeroPower(owner) {
    if (!this.engine || !Number.isInteger(owner) || !this.engine.player(owner)?.hero?.power) return false;
    this.preserveViewportForCardInspection();
    this.battleInspectionAnchor = { xRatio: owner === 0 ? .31 : .68, yRatio: owner === 0 ? .82 : .16, zone: 'heroPower', owner };
    this.cardInspector = null;
    this.heroInspector = null;
    this.heroPowerInspector = { owner };
    if (this.layoutProfile?.narrow || this.layoutProfile?.safeScroll) this.battleSidebarOpen = true;
    this.render();
    return true;
  }

  clearHeroPowerInspection() {
    if (!this.heroPowerInspector) return false;
    this.preserveViewportForCardInspection();
    this.heroPowerInspector = null;
    this.render();
    return true;
  }

  clearBattleQuickPeek() {
    const node = this.battleQuickPeekNode;
    if (node?.remove) node.remove();
    else if (node?.parentNode?.removeChild) node.parentNode.removeChild(node);
    this.battleQuickPeekNode = null;
  }

  hideMechanicTooltip() {
    const node = this.mechanicTooltipNode;
    if (node?.remove) node.remove();
    else if (node?.parentNode?.removeChild) node.parentNode.removeChild(node);
    this.mechanicTooltipNode = null;
    this.mechanicTooltipAnchor = null;
  }

  positionMechanicTooltip(event = null, anchor = this.mechanicTooltipAnchor) {
    const tooltip = this.mechanicTooltipNode;
    if (!tooltip || !anchor) return false;
    const rect = anchor.getBoundingClientRect?.();
    const viewportWidth = Number(globalThis.innerWidth) || 1536;
    const viewportHeight = Number(globalThis.innerHeight) || 864;
    const width = Math.max(220, Math.min(340, Number(tooltip.offsetWidth) || 300));
    const height = Math.max(64, Number(tooltip.offsetHeight) || 96);
    const pointerX = Number(event?.clientX);
    const pointerY = Number(event?.clientY);
    let left = Number.isFinite(pointerX) ? pointerX + 16 : Number(rect?.left || 0) + Math.min(28, Number(rect?.width || 0));
    let top = Number.isFinite(pointerY) ? pointerY + 18 : Number(rect?.bottom || 0) + 9;
    if (left + width > viewportWidth - 8) left = (Number.isFinite(pointerX) ? pointerX : Number(rect?.left || 0)) - width - 14;
    if (top + height > viewportHeight - 8) top = (Number.isFinite(pointerY) ? pointerY : Number(rect?.top || 0)) - height - 14;
    left = Math.max(8, Math.min(viewportWidth - width - 8, left));
    top = Math.max(8, Math.min(viewportHeight - height - 8, top));
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
    return true;
  }

  showMechanicTooltip(anchor, event = null) {
    const text = String(anchor?.dataset?.tooltip || anchor?.getAttribute?.('data-tooltip') || '').trim();
    if (!text || typeof document === 'undefined' || !document.body?.append) return false;
    if (this.mechanicTooltipAnchor !== anchor) {
      this.hideMechanicTooltip();
      const tooltip = this.el('aside', 'mechanic-tooltip-portal', text);
      tooltip.setAttribute?.('role', 'tooltip');
      document.body.append(tooltip);
      this.mechanicTooltipNode = tooltip;
      this.mechanicTooltipAnchor = anchor;
    }
    this.positionMechanicTooltip(event, anchor);
    globalThis.requestAnimationFrame?.(() => this.positionMechanicTooltip(event, anchor));
    return true;
  }

  battleQuickPeekText(card, context = {}) {
    const entry = context.entry || null;
    const parts = [];
    if (entry && card?.type === 'unit' && Number.isFinite(Number(entry.attack)) && Number.isFinite(Number(entry.health))) {
      const current = `현재 ${entry.attack}/${entry.health}`;
      const base = Number.isFinite(Number(card.attack)) && Number.isFinite(Number(card.health)) ? ` · 기본 ${card.attack}/${card.health}` : '';
      parts.push(`${current}${base}`);
    }
    if (card?.text) parts.push(String(card.text));
    if (entry?.statuses && this.engine) {
      const statuses = Object.entries(entry.statuses || {})
        .map(([id, value]) => formatStatus(id, value, { compact: false }))
        .filter(Boolean);
      if (statuses.length) parts.push(`상태: ${statuses.join(' · ')}`);
    }
    if (entry?.tags?.length) {
      const tags = visibleCardTagLabels(entry.tags);
      if (tags.length) parts.push(`키워드: ${tags.join(' · ')}`);
    }
    if (entry?.equipment?.length && this.engine) {
      const equipment = entry.equipment.map(item => this.engine.card(item.cardId)?.name || item.cardId).filter(Boolean);
      if (equipment.length) parts.push(`장비: ${equipment.join(' · ')}`);
    }
    if (entry?.links?.length && this.engine) {
      const linked = entry.links.map(id => this.engine.findBoardUnit(id)).filter(Boolean).map(unit => this.engine.card(unit.cardId)?.name || unit.cardId);
      parts.push(`직접 연결 ${entry.links.length}: ${linked.join(' · ') || '연결 대상'}`);
    }
    if (context.zone === 'board' && entry && this.engine) {
      const canAttack = context.owner === this.engine.state.active && this.engine.canUnitAttack(entry);
      parts.push(canAttack ? '이번 턴 공격 가능' : '현재 공격 불가');
    }
    if (Array.isArray(context.issues) && context.issues.length) parts.push(`사용 불가: ${context.issues.join(' · ')}`);
    return parts.join('\n');
  }

  showBattleQuickPeek(anchorNode, card, context = {}) {
    if (!this.battleQuickPeekEnabled || !anchorNode || !card || typeof document === 'undefined' || !document.body || typeof anchorNode.getBoundingClientRect !== 'function') return false;
    const inspectedSameCard = Boolean(this.cardInspector && this.cardInspector.cardId === card.id
      && (!context.entry?.instanceId || !this.cardInspector.instanceId || this.cardInspector.instanceId === context.entry.instanceId));
    const interactionActive = Boolean(this.pendingTarget || this.summonPlacement || this.playPreview || this.activeActionSource || this.engine?.state?.selectedAttacker);
    if (inspectedSameCard || interactionActive) { this.clearBattleQuickPeek(); return false; }
    this.clearBattleQuickPeek();
    const peek = this.el('aside', 'battle-quick-peek');
    const head = this.el('div', 'battle-quick-peek-head');
    head.append(
      this.el('strong', '', card.name || '이름 없는 카드'),
      this.el('span', '', `${Number(context.cost ?? card.cost ?? 0)}마나 · ${context.zone === 'heroPower' ? '영웅 능력' : CARD_TYPE_LABELS[card.type] || card.type || '카드'}`),
    );
    const body = this.el('p', 'battle-quick-peek-text', this.battleQuickPeekText(card, context) || '별도의 규칙 문구가 없습니다.');
    peek.append(head, body);
    document.body.append(peek);
    this.battleQuickPeekNode = peek;
    peek.addEventListener?.('mouseleave', () => this.clearBattleQuickPeek());
    const position = () => {
      if (!this.battleQuickPeekNode || this.battleQuickPeekNode !== peek) return;
      const rect = anchorNode.getBoundingClientRect();
      const width = Math.max(230, Math.min(320, Number(peek.offsetWidth) || 280));
      const height = Math.max(90, Number(peek.offsetHeight) || 130);
      const viewportWidth = Number(globalThis.innerWidth) || 1536;
      const viewportHeight = Number(globalThis.innerHeight) || 864;
      let left = rect.right + 10;
      if (left + width > viewportWidth - 8) left = rect.left - width - 10;
      left = Math.max(8, Math.min(viewportWidth - width - 8, left));
      let top = rect.top + Math.min(20, rect.height * 0.18);
      top = Math.max(8, Math.min(viewportHeight - height - 8, top));
      peek.style.left = `${Math.round(left)}px`;
      peek.style.top = `${Math.round(top)}px`;
    };
    position();
    globalThis.requestAnimationFrame?.(position);
    return true;
  }

  attachBattleQuickPeek(node, card, context = {}) {
    if (!node?.addEventListener || !card) return node;
    let inside = false;
    let timer = null;
    const clearTimer = () => {
      if (timer !== null && globalThis.clearTimeout) globalThis.clearTimeout(timer);
      timer = null;
    };
    const show = () => {
      inside = true;
      clearTimer();
      if (!this.battleQuickPeekEnabled) return;
      const delay = Math.max(0, Number(this.battleQuickPeekDelay) || 0);
      const reveal = () => { timer = null; if (inside) this.showBattleQuickPeek(node, card, context); };
      timer = delay && globalThis.setTimeout ? globalThis.setTimeout(reveal, delay) : (reveal(), null);
    };
    const hide = () => {
      inside = false;
      clearTimer();
      globalThis.setTimeout?.(() => {
        const hoveringPeek = Boolean(this.battleQuickPeekNode?.matches?.(':hover'));
        if (!inside && !hoveringPeek) this.clearBattleQuickPeek();
      }, 180);
    };
    node.addEventListener('mouseenter', show);
    node.addEventListener('mouseleave', hide);
    node.addEventListener('focus', show);
    node.addEventListener('blur', hide);
    return node;
  }

  openDeckInspector(owner = 0) {
    if (!this.engine || !Number.isInteger(owner) || !this.engine.player(owner)) return false;
    this.deckInspector = { owner };
    this.render();
    return true;
  }

  closeDeckInspector() {
    if (!this.deckInspector) return false;
    this.deckInspector = null;
    this.render();
    return true;
  }

  renderDeckInspector() {
    if (!this.engine || !this.deckInspector) return null;
    const owner = Number(this.deckInspector.owner);
    const player = this.engine.player(owner);
    if (!player) return null;
    const overlay = this.el('section', 'deck-inspector-overlay');
    overlay.setAttribute?.('role', 'dialog');
    overlay.setAttribute?.('aria-modal', 'true');
    const panel = this.el('div', 'deck-inspector-panel');
    const head = this.el('div', 'deck-inspector-head');
    head.append(
      this.el('div', '', owner === 0 ? '내 남은 덱' : '상대 남은 덱'),
      this.button('닫기', () => this.closeDeckInspector()),
    );
    panel.append(head, this.el('p', 'deck-inspector-summary', `남은 카드 ${player.deck.length}장 · 실제 뽑히는 순서는 공개하지 않습니다.`));
    if (owner !== 0) {
      panel.append(this.el('div', 'notice', '상대 덱은 남은 장수만 확인할 수 있습니다.'));
    } else {
      const counts = new Map();
      for (const entry of player.deck || []) counts.set(entry.cardId, (counts.get(entry.cardId) || 0) + 1);
      const typeOrder = { unit: 0, spell: 1, equipment: 2, project: 3 };
      const cards = [...counts.entries()]
        .map(([cardId, count]) => ({ card: this.engine.card(cardId), count }))
        .filter(row => row.card)
        .sort((a, b) => (typeOrder[a.card.type] ?? 9) - (typeOrder[b.card.type] ?? 9)
          || Number(a.card.cost || 0) - Number(b.card.cost || 0)
          || String(a.card.name).localeCompare(String(b.card.name), 'ko'));
      const totals = cards.reduce((acc, row) => { acc[row.card.type] = (acc[row.card.type] || 0) + row.count; return acc; }, {});
      const chips = this.el('div', 'deck-inspector-type-summary');
      for (const type of ['unit', 'spell', 'equipment', 'project']) {
        if (!totals[type]) continue;
        chips.append(this.el('span', `type-${type}`, `${CARD_TYPE_LABELS[type]} ${totals[type]}장`));
      }
      panel.append(chips);
      const list = this.el('div', 'deck-inspector-list');
      if (!cards.length) list.append(this.el('div', 'notice', '덱에 남은 카드가 없습니다.'));
      for (const { card, count } of cards) {
        const row = this.button('', () => {
          this.deckInspector = null;
          this.selectCardForInspection(card, { owner: 0, zone: 'deck' });
        }, `deck-inspector-row type-${card.type}`);
        const artUrl = this.safeAssetUrl(card.artUrl || card.imageUrl);
        const art = this.el('span', `deck-inspector-art ${artUrl ? 'has-art' : ''}`, artUrl ? '' : card.type === 'unit' ? '◆' : card.type === 'equipment' ? '⚔' : card.type === 'project' ? '▣' : '✦');
        if (artUrl) {
          const crop = this.normalizeArtCrop(card.artCrop);
          art.style.backgroundImage = `url(${JSON.stringify(artUrl)})`;
          art.style.backgroundPosition = `${(crop.x * 100).toFixed(2)}% ${(crop.y * 100).toFixed(2)}%`;
          art.style.backgroundSize = `${Math.round(crop.zoom * 100)}%`;
        }
        const copy = this.el('span', 'deck-inspector-copy');
        copy.append(this.el('strong', '', card.name), this.el('small', '', `${card.cost}마나 · ${CARD_TYPE_LABELS[card.type] || card.type}`));
        row.append(art, copy, this.el('b', 'deck-inspector-count', `×${count}`));
        list.append(row);
      }
      panel.append(list);
    }
    overlay.append(panel);
    overlay.onclick = event => { if (event.target === overlay) this.closeDeckInspector(); };
    return overlay;
  }

  isCardInspected(instanceId, cardId = null) {
    const selected = this.cardInspector;
    if (!selected) return false;
    if (instanceId && selected.instanceId) return selected.instanceId === instanceId;
    return !selected.instanceId && Boolean(cardId) && selected.cardId === cardId;
  }

  selectCardForInspection(card, context = {}, { render = true } = {}) {
    if (!card) return false;
    this.clearBattleQuickPeek();
    this.heroPowerInspector = null;
    this.heroInspector = null;
    this.preserveViewportForCardInspection();
    if (this.pendingViewportRestore) this.pendingViewportRestore.sidebarScrollTop = 0;
    const viewportWidth = Math.max(1, Number(globalThis.innerWidth) || 1536);
    const viewportHeight = Math.max(1, Number(globalThis.innerHeight) || 864);
    const anchorX = Number(context.anchorX);
    const anchorY = Number(context.anchorY);
    this.battleInspectionAnchor = {
      xRatio: Number.isFinite(anchorX) ? Math.max(0, Math.min(1, anchorX / viewportWidth)) : (this.battleInspectionAnchor?.xRatio ?? .5),
      yRatio: Number.isFinite(anchorY) ? Math.max(0, Math.min(1, anchorY / viewportHeight)) : (this.battleInspectionAnchor?.yRatio ?? .72),
      zone: context.zone || null,
      owner: Number.isInteger(context.owner) ? context.owner : null,
    };
    this.cardInspector = {
      cardId: card.id,
      instanceId: context.instanceId || null,
      owner: Number.isInteger(context.owner) ? context.owner : null,
      zone: context.zone || null,
      previousZone: context.zone || null,
      parentInstanceId: context.parentInstanceId || null,
      pinned: true,
      stale: false,
    };
    if (this.layoutProfile?.narrow || this.layoutProfile?.safeScroll) this.battleSidebarOpen = true;
    if (render) this.render();
    return true;
  }

  clearCardInspection() {
    if (!this.cardInspector) return false;
    this.preserveViewportForCardInspection();
    this.cardInspector = null;
    this.battleInspectionAnchor = null;
    this.render();
    return true;
  }


  clearStaleBattleInspection() {
    if (!this.engine || !this.cardInspector?.instanceId) return false;
    if (this.findCardInstance(this.cardInspector.instanceId)) return false;
    if (this.cardInspector.pinned && this.cardInspector.cardId) {
      this.cardInspector = {
        ...this.cardInspector,
        instanceId: null,
        previousZone: this.cardInspector.zone || this.cardInspector.previousZone || null,
        zone: 'snapshot',
        stale: true,
      };
      this.logFocus = null;
      return true;
    }
    this.cardInspector = null;
    this.logFocus = null;
    return true;
  }

  findCardInstance(instanceId) {
    if (!this.engine || !instanceId) return null;
    for (let owner = 0; owner < this.engine.state.players.length; owner += 1) {
      const player = this.engine.player(owner);
      for (const zone of ['hand', 'graveyard', 'exile']) {
        const entry = (player[zone] || []).find(candidate => candidate?.instanceId === instanceId);
        if (entry) return { entry, owner, zone, parentUnit: null };
      }
      if (player.project?.instanceId === instanceId) return { entry: player.project, owner, zone: 'project', parentUnit: null };
      for (const unit of player.board.filter(Boolean)) {
        if (unit.instanceId === instanceId) return { entry: unit, owner, zone: 'board', parentUnit: null };
        const equipment = (unit.equipment || []).find(candidate => candidate?.instanceId === instanceId);
        if (equipment) return { entry: equipment, owner, zone: 'equipment', parentUnit: unit };
      }
    }
    return null;
  }

  resolvedCardInspection() {
    if (!this.engine || !this.cardInspector) return null;
    const located = this.cardInspector.instanceId ? this.findCardInstance(this.cardInspector.instanceId) : null;
    const cardId = located?.entry?.cardId || this.cardInspector.cardId;
    const card = this.engine.card(cardId) || this.data.cards.find(candidate => candidate.id === cardId);
    if (!card) return null;
    const owner = located?.owner ?? this.cardInspector.owner;
    const zone = located?.zone || this.cardInspector.zone || 'unknown';
    const entry = located?.entry || null;
    const parentUnit = located?.parentUnit || null;
    const cost = zone === 'hand' && Number.isInteger(owner) && entry
      ? this.engine.effectiveCardCost(owner, entry)
      : card.cost;
    const attack = zone === 'board' && entry ? entry.attack : card.attack;
    const health = zone === 'board' && entry ? entry.health : card.health;
    const ownerLabel = owner === 0 ? '내' : owner === 1 ? '상대' : '';
    const zoneNames = { hand: '손패', deck: '남은 덱', board: '전장', graveyard: '무덤', exile: '유폐 공간', equipment: '장비', project: '프로젝트 슬롯', snapshot: '선택 당시 정보', unknown: '기타 영역' };
    const location = zone === 'snapshot'
      ? `고정 상세 · ${ownerLabel}${ownerLabel ? ' ' : ''}${zoneNames[this.cardInspector?.previousZone] || '공개 영역'}`.trim()
      : `${ownerLabel}${ownerLabel ? ' ' : ''}${zoneNames[zone] || zone}`.trim();
    const statuses = zone === 'board' && entry
      ? Object.entries(entry.statuses || {}).map(([id, value]) => formatStatus(id, value, { compact: false })).filter(Boolean)
      : [];
    const equipment = zone === 'board' && entry
      ? (entry.equipment || []).map(item => this.engine.card(item.cardId)?.name || item.cardId)
      : [];
    const links = zone === 'board' && entry
      ? (entry.links || []).map(id => this.engine.findBoardUnit(id)).filter(Boolean).map(unit => this.engine.card(unit.cardId)?.name || unit.cardId)
      : [];
    let playable = null;
    let playIssues = [];
    let costDetails = null;
    let conditionStates = [];
    if (zone === 'hand' && owner === 0 && entry) {
      const handIndex = this.engine.player(0).hand.findIndex(candidate => candidate.instanceId === entry.instanceId);
      if (handIndex >= 0) {
        playIssues = this.engine.cardPlayIssues(0, handIndex);
        playable = !this.replaying && this.engine.state.phase === 'playing' && playIssues.length === 0;
        costDetails = this.engine.effectiveCardCostDetails(0, entry);
        const source = this.engine.makeCardSource(0, entry, card);
        const appendConditions = (conditions, scope) => {
          for (const condition of conditions || []) conditionStates.push({
            scope,
            met: this.engine.conditionMet(condition, source),
            text: this.describeCondition(condition, source),
          });
        };
        appendConditions(card.conditions, '사용 조건');
        appendConditions(card.admissionConditions, '입회 조건');
        for (const effect of card.effects || []) appendConditions(effect.conditions, this.describeEffect(effect, card.type));
      }
    }
    const statBreakdown = zone === 'board' && entry ? this.engine.unitStatBreakdown(entry) : null;
    return { card, entry, owner, zone, parentUnit, cost, attack, health, location, statuses, equipment, links, playable, playIssues, costDetails, conditionStates, statBreakdown, located: Boolean(located) };
  }

  renderCardInspector() {
    const resolved = this.resolvedCardInspection();
    const panel = this.el('section', `card-inspector ${resolved ? 'has-selection' : 'empty'}`);
    panel.setAttribute?.('aria-live', 'polite');
    const head = this.el('div', 'card-inspector-head');
    head.append(this.el('h3', '', '카드 일러스트·상태'));
    if (resolved) head.append(this.button('닫기', () => this.clearCardInspection(), 'button card-inspector-close'));
    panel.append(head);
    if (!resolved) {
      panel.append(this.el('p', 'card-inspector-empty', '손패나 전장의 카드를 선택하면 일러스트와 현재 상태를 여기에 표시합니다.'));
      return panel;
    }

    const { card, entry, zone, parentUnit, cost, attack, health, location, statuses, equipment, links, playable, playIssues, costDetails, conditionStates, statBreakdown, located } = resolved;
    const body = this.el('div', 'card-inspector-body');
    const faction = inferCardFaction(card) || 'neutral';
    const artUrl = this.safeAssetUrl(card.artUrl || card.imageUrl);
    const artStage = this.el('div', `card-inspector-art-stage card-inspector-card faction-${faction} ${artUrl ? 'has-art' : 'no-art'}`);
    artStage.dataset.assetSlot = `card:${card.id || 'unknown'}`;
    if (artUrl) {
      const crop = this.normalizeArtCrop(card.artCrop);
      const backdrop = this.el('div', 'card-inspector-art-backdrop');
      backdrop.style.backgroundImage = `url(${JSON.stringify(artUrl)})`;
      backdrop.style.backgroundPosition = `${(crop.x * 100).toFixed(2)}% ${(crop.y * 100).toFixed(2)}%`;
      backdrop.style.transform = `scale(${1.08 * crop.zoom})`;
      const fullArt = document.createElement('img');
      fullArt.className = 'card-inspector-full-art';
      fullArt.src = artUrl;
      fullArt.alt = `${card.name || '카드'} 전체 일러스트`;
      fullArt.loading = 'eager';
      fullArt.style.objectPosition = `${(crop.x * 100).toFixed(2)}% ${(crop.y * 100).toFixed(2)}%`;
      fullArt.style.transform = `scale(${crop.zoom})`;
      artStage.append(backdrop, fullArt);
    } else {
      artStage.append(
        this.el('div', 'card-inspector-art-placeholder', card.type === 'unit' ? '◆' : card.type === 'equipment' ? '⚔' : card.type === 'project' ? '▣' : '✦'),
        this.el('small', 'card-inspector-art-missing', '등록된 일러스트가 없습니다.'),
      );
    }
    body.append(artStage);

    const details = this.el('div', 'card-inspector-details');
    const titleRow = this.el('div', 'card-inspector-title-row');
    titleRow.append(
      this.el('span', 'card-inspector-cost', String(cost ?? card.cost ?? 0)),
      this.el('h4', 'card-inspector-name', card.name || '이름 없는 카드'),
      this.el('span', 'card-inspector-summary-stat', card.type === 'unit' ? `${attack} / ${health}` : card.type === 'equipment' ? '장비' : card.type === 'project' ? '프로젝트' : '주문'),
    );
    details.append(titleRow);
    const badges = this.el('div', 'card-inspector-badges');
    badges.append(
      this.el('span', 'card-inspector-badge', CARD_TYPE_LABELS[card.type] || card.type || '카드'),
      this.el('span', 'card-inspector-badge', FACTION_LABELS[inferCardFaction(card)] || '중립'),
      this.el('span', 'card-inspector-badge location', location || '위치 불명'),
    );
    details.append(badges);

    const rows = this.el('dl', 'card-inspector-stats');
    const addRow = (label, value) => {
      if (value === null || value === undefined || value === '') return;
      rows.append(this.el('dt', '', label), this.el('dd', '', String(value)));
    };
    addRow('비용', cost === card.cost ? card.cost : `${cost} (기본 ${card.cost})`);
    if (card.type === 'unit') {
      addRow('공격력', zone === 'board' && attack !== card.attack ? `${attack} (기본 ${card.attack})` : attack);
      const maxHealth = zone === 'board' && entry ? entry.maxHealth : card.health;
      addRow('생명력', zone === 'board' ? `${health}/${maxHealth}${maxHealth !== card.health ? ` (기본 ${card.health})` : ''}` : health);
    }
    if (card.type === 'project') {
      addRow('진행 조건', card.project?.progressLabel || card.project?.stat || '목표');
      addRow('진행도', zone === 'project' && entry ? `${entry.progress || 0}/${card.project?.goal || 0}` : `0/${card.project?.goal || 0}`);
      if (zone === 'project' && entry) addRow('상태', entry.completed ? '완료' : '진행 중');
    }
    if (zone === 'hand' && playable !== null) addRow('사용', playable ? '사용 가능' : '사용 불가');
    if (zone === 'board' && entry) addRow('공격 상태', this.engine?.unitHasActionLock(entry) ? '냉각 · 행동 불가' : entry.attacked ? '이번 턴 공격 완료' : this.engine?.canUnitAttack(entry) ? '공격 가능' : '대기 중');
    if (zone === 'equipment' && parentUnit) addRow('장착 대상', this.engine.card(parentUnit.cardId)?.name || parentUnit.cardId);
    if (zone === 'equipment' && entry && Number(card.heroAttackWinGoal || 0) > 0) {
      addRow('승리 진행도', `${Math.max(0, Number(entry.heroAttackCount) || 0)}/${Math.max(1, Number(card.heroAttackWinGoal) || 3)}`);
    }
    details.append(rows);

    if (costDetails?.modifiers?.length) {
      const box = this.el('div', 'value-breakdown');
      box.append(this.el('strong', '', '비용 변화 출처'));
      box.append(this.el('p', '', `기본 ${costDetails.base} → 현재 ${costDetails.total}`));
      for (const modifier of costDetails.modifiers) {
        const value = modifier.operation === 'set'
          ? `비용을 ${modifier.amount}(으)로 설정`
          : modifier.operation === 'minimum'
            ? `${modifier.amount} 미만으로 감소하지 않음`
            : `${modifier.amount > 0 ? '+' : ''}${modifier.amount}`;
        box.append(this.el('small', '', `${modifier.sourceName} · ${value}`));
      }
      details.append(box);
    }
    if (conditionStates?.length) {
      const box = this.el('div', 'condition-preview');
      box.append(this.el('strong', '', '조건'));
      for (const condition of conditionStates) {
        const row = this.el('p', `condition-preview-row ${condition.met ? 'met' : 'unmet'}`);
        row.append(
          this.el('span', 'condition-state-icon', condition.met ? '✓' : '×'),
          this.el('span', 'condition-state-scope', condition.scope),
          this.el('span', 'condition-state-text', condition.text),
        );
        box.append(row);
      }
      details.append(box);
    }
    if (statBreakdown) {
      const box = this.el('div', 'value-breakdown');
      box.append(this.el('strong', '', '능력치 출처'));
      const attackParts = statBreakdown.attackLines.map(line => line.setTo !== undefined ? `${line.label} → ${line.setTo}` : `${line.label} ${line.amount > 0 ? '+' : ''}${line.amount}`);
      const healthParts = statBreakdown.healthLines.map(line => `${line.label} ${line.amount > 0 ? '+' : ''}${line.amount}`);
      box.append(this.el('small', '', `공격력 · ${attackParts.join(' / ')}`));
      box.append(this.el('small', '', `최대 생명력 · ${healthParts.join(' / ')}`));
      if (statBreakdown.damageTaken) box.append(this.el('small', 'damage-source', `현재 받은 피해 -${statBreakdown.damageTaken}`));
      details.append(box);
    }
    if (playIssues?.length) {
      const box = this.el('div', 'play-issue-list');
      box.append(this.el('strong', '', '사용할 수 없는 이유'));
      for (const issue of playIssues) box.append(this.el('p', '', issue));
      details.append(box);
    }

    const keywordTags = visibleCardTags(zone === 'board' && entry ? entry.tags : card.tags || []);
    const stealthTauntInactive = zone === 'board' && entry && Number(this.engine?.engineRulesVersion || 0) >= 38
      && keywordTags.includes('stealth') && keywordTags.includes('taunt');
    const keywordText = keywordTags.map(tag => tag === 'taunt' && stealthTauntInactive ? '도발(은신 중 비활성)' : TAG_LABELS[tag] || tag).join(' · ');
    if (keywordText) details.append(this.el('p', 'card-inspector-line', `키워드 · ${keywordText}`));
    if (statuses.length) details.append(this.el('p', 'card-inspector-line', `상태 · ${statuses.join(' · ')}`));
    if (equipment.length) details.append(this.el('p', 'card-inspector-line', `장비 · ${equipment.join(' · ')}`));
    if (links.length) details.append(this.el('p', 'card-inspector-line', `연결 · ${links.join(' · ')}`));
    if (this.cardInspector?.stale) details.append(this.el('p', 'card-inspector-line stale', '전장을 떠난 카드입니다. 선택 당시 카드 정의를 고정해 표시합니다.'));
    else if (!located && this.cardInspector?.instanceId) details.append(this.el('p', 'card-inspector-line stale', '이 카드는 현재 손패나 전장에 없어 기본 정보만 표시합니다.'));
    body.append(details);
    panel.append(body);
    return panel;
  }


  renderCardEffectPanel() {
    const resolved = this.resolvedCardInspection();
    const panel = this.el('section', `card-effect-panel ${resolved ? 'has-selection' : 'empty'}`);
    panel.setAttribute?.('aria-live', 'polite');
    panel.append(this.el('h3', '', '카드 효과'));
    if (!resolved) {
      panel.append(this.el('p', 'card-effect-empty', '카드를 선택하면 규칙 문구와 실제 효과 구조가 즉시 표시됩니다.'));
      return panel;
    }
    const { card, cost, attack, health, playable, playIssues } = resolved;
    const rulesLength = String(card.text || '').length;
    if (rulesLength > 260) panel.classList.add('text-very-long');
    else if (rulesLength > 150) panel.classList.add('text-long');
    const head = this.el('div', 'card-effect-head');
    head.append(
      this.el('span', 'card-effect-cost', String(cost ?? card.cost ?? 0)),
      this.el('strong', 'card-effect-name', card.name || '이름 없는 카드'),
      this.el('span', 'card-effect-stat', card.type === 'unit' ? `${attack}/${health}` : CARD_TYPE_LABELS[card.type] || card.type || '카드'),
    );
    panel.append(head);
    const rules = this.el('div', 'card-effect-rules');
    rules.innerHTML = this.formatMechanicText(card.text || '별도의 규칙 문구가 없습니다.');
    panel.append(rules);
    const references = this.renderCardReferenceSection(card);
    if (references) panel.append(references);
    const effects = this.el('div', 'card-effect-steps');
    for (const effect of card.effects || []) effects.append(this.el('span', 'card-effect-step', this.describeEffect(effect, card.type)));
    if (!effects.children?.length) effects.append(this.el('span', 'card-effect-step muted', '별도의 실행 효과 없음'));
    panel.append(effects);
    if (playable !== null) panel.append(this.el('p', `card-effect-availability ${playable ? 'ready' : 'blocked'}`, playable ? '사용 가능' : '사용 불가'));
    if (playIssues?.length) {
      const issues = this.el('div', 'play-issue-list compact');
      for (const issue of playIssues) issues.append(this.el('p', '', issue));
      panel.append(issues);
    }
    return panel;
  }

  renderHeroReference() {
    if (!this.engine || !this.heroInspector) return null;
    const owner = Number(this.heroInspector.owner);
    const player = this.engine.player(owner);
    const hero = player?.hero;
    if (!player || !hero) return null;
    const faction = this.playerFaction(owner);
    const portraitUrl = this.safeAssetUrl(hero.portraitUrl || hero.imageUrl);
    const panel = this.el('section', 'battle-card-reference-unified hero-reference has-selection');
    const header = this.el('div', 'battle-card-reference-head');
    const art = this.el('div', `battle-card-reference-art hero-reference-art faction-${faction} ${portraitUrl ? 'has-art' : 'no-art'}`);
    if (portraitUrl) this.applyHeroPortraitFrame(art, portraitUrl, hero.portraitCrop);
    else art.append(this.el('span', '', String(hero.name || '?').slice(0, 1)));
    const identity = this.el('div', 'battle-card-reference-identity');
    const title = this.el('div', 'battle-card-reference-title');
    title.append(
      this.el('span', 'battle-card-reference-cost hero-health-reference', `♥${hero.health}`),
      this.el('strong', '', hero.name || player.name || '영웅'),
      this.el('span', 'battle-card-reference-stat', `${hero.health}/${hero.maxHealth}`),
    );
    identity.append(title);
    const badges = this.el('div', 'battle-card-reference-badges');
    badges.append(
      this.el('span', '', owner === 0 ? '내 영웅' : '상대 영웅'),
      this.el('span', '', FACTION_LABELS[faction] || faction),
      this.el('span', '', this.engine.state.active === owner ? '행동 턴' : '대기 중'),
    );
    identity.append(badges);
    const current = this.el('div', 'battle-card-reference-current hero-current-summary');
    current.append(
      this.el('span', '', `손패 ${player.hand.length}장`),
      this.el('span', '', `덱 ${player.deck.length}장`),
      this.el('span', '', `마나 ${player.mana}/${player.maxMana}`),
    );
    const heroStatuses = Object.entries(hero.statuses || {});
    for (const [id, value] of heroStatuses) current.append(this.el('span', '', formatStatus(id, value, { compact: false })));
    identity.append(current);
    header.append(art, identity, this.button('닫기', () => this.clearHeroInspection(), 'button battle-card-reference-close'));
    panel.append(header);

    const power = hero.power;
    const powerBox = this.el('div', 'hero-reference-power');
    powerBox.append(
      this.el('span', 'hero-reference-power-cost', String(power ? this.engine.effectiveHeroPowerCost(owner) : 0)),
      this.el('strong', '', power?.name || '영웅 능력 없음'),
    );
    const powerText = this.el('div', 'battle-card-reference-rules');
    powerText.innerHTML = this.formatMechanicText(power?.text || '등록된 영웅 능력이 없습니다.');
    powerBox.append(powerText);
    panel.append(powerBox);

    const state = this.el('div', 'battle-card-reference-availability hero-reference-state');
    if (owner === 0 && power) {
      const issues = this.engine.heroPowerIssues?.(owner) || [];
      state.append(this.el('strong', issues.length ? 'blocked' : 'ready', issues.length ? '영웅 능력 사용 불가' : '영웅 능력 사용 가능'));
      for (const issue of issues) state.append(this.el('span', 'blocked', issue));
    }
    if (state.children?.length) panel.append(state);
    return panel;
  }

  renderBattleReferenceMechanics(card, entry = null) {
    const tags = [...new Set([...(card?.tags || []), ...(entry?.tags || [])])]
      .filter(tag => COMBAT_TAG_VISUALS[tag] || MECHANIC_GLOSSARY[TAG_LABELS[tag] || tag]);
    const statuses = Object.entries(entry?.statuses || {});
    if (!tags.length && !statuses.length) return null;
    const section = this.el('section', 'battle-reference-mechanics');
    section.append(this.el('h4', '', '키워드와 상태'));
    const list = this.el('div', 'battle-reference-mechanic-list');
    for (const tag of tags) {
      const label = TAG_LABELS[tag] || tag;
      const description = MECHANIC_GLOSSARY[label] || '이 카드가 가진 전투 키워드입니다.';
      const item = this.el('div', 'battle-reference-mechanic-item');
      item.append(this.el('strong', '', label), this.el('span', '', description));
      list.append(item);
    }
    for (const [id, value] of statuses) {
      const label = statusDefinition(id).label || id;
      const description = MECHANIC_GLOSSARY[label] || '현재 적용 중인 상태입니다.';
      const item = this.el('div', 'battle-reference-mechanic-item status');
      item.append(this.el('strong', '', formatStatus(id, value, { compact: false })), this.el('span', '', description));
      list.append(item);
    }
    section.append(list);
    return section;
  }

  renderHeroPowerReference() {
    if (!this.engine || !this.heroPowerInspector) return null;
    const owner = Number(this.heroPowerInspector.owner);
    const player = this.engine.player(owner);
    const power = player?.hero?.power;
    if (!player || !power) return null;
    const panel = this.el('section', 'battle-card-reference-unified hero-power-reference has-selection');
    const faction = this.playerFaction(owner);
    const portraitUrl = this.safeAssetUrl(player.hero.portraitUrl || player.hero.imageUrl);
    const head = this.el('div', 'battle-card-reference-head');
    const art = this.el('div', `battle-card-reference-art hero-power-art faction-${faction} ${portraitUrl ? 'has-art' : 'no-art'}`);
    if (portraitUrl) this.applyHeroPortraitFrame(art, portraitUrl, player.hero.portraitCrop);
    else art.append(this.el('span', '', '✦'));
    const identity = this.el('div', 'battle-card-reference-identity');
    const title = this.el('div', 'battle-card-reference-title');
    title.append(
      this.el('span', 'battle-card-reference-cost', String(this.engine.effectiveHeroPowerCost(owner))),
      this.el('strong', '', power.name || '영웅 능력'),
      this.el('span', 'battle-card-reference-stat', owner === 0 ? '내 영웅' : '상대 영웅'),
    );
    identity.append(title);
    const badges = this.el('div', 'battle-card-reference-badges');
    badges.append(this.el('span', '', player.hero.name), this.el('span', '', FACTION_LABELS[faction] || faction), this.el('span', '', '영웅 능력'));
    identity.append(badges);
    const current = this.el('div', 'battle-card-reference-current');
    current.append(
      this.el('span', '', player.hero.powerUsed ? '이번 턴 사용 완료' : '이번 턴 미사용'),
      this.el('span', '', `현재 마나 ${player.mana}/${player.maxMana}`),
    );
    identity.append(current);
    head.append(art, identity, this.button('닫기', () => this.clearHeroPowerInspection(), 'button battle-card-reference-close'));
    panel.append(head);
    const rules = this.el('div', 'battle-card-reference-rules');
    rules.innerHTML = this.formatMechanicText(power.text || '별도의 설명이 없습니다.');
    panel.append(rules);
    const effects = this.el('div', 'battle-card-reference-effects');
    for (const effect of power.effects || []) effects.append(this.el('span', '', this.describeEffect(effect, 'heroPower')));
    if (!effects.children?.length) effects.append(this.el('span', 'muted', '별도의 실행 효과 없음'));
    panel.append(effects);
    const availability = this.el('div', 'battle-card-reference-availability');
    if (power.conditions?.length) {
      for (const condition of power.conditions) availability.append(this.el('span', '', `조건 · ${this.describeCondition(condition)}`));
    }
    if (owner === 0) {
      const issues = this.engine.heroPowerIssues?.(owner) || [];
      availability.append(this.el('strong', issues.length ? 'blocked' : 'ready', issues.length ? '사용 불가' : '사용 가능'));
      for (const issue of issues) availability.append(this.el('span', 'blocked', issue));
    }
    if (availability.children?.length) panel.append(availability);
    return panel;
  }

  renderBattleCardReference() {
    const heroReference = this.renderHeroReference();
    if (heroReference) return heroReference;
    const heroPowerReference = this.renderHeroPowerReference();
    if (heroPowerReference) return heroPowerReference;
    const resolved = this.resolvedCardInspection();
    const panel = this.el('section', `battle-card-reference-unified ${resolved ? 'has-selection' : 'empty'}`);
    panel.setAttribute?.('aria-live', 'polite');
    if (!resolved) return panel;

    const { card, entry, owner, zone, cost, attack, health, location, statuses, equipment, links, playable, playIssues, located } = resolved;
    const faction = inferCardFaction(card) || 'neutral';
    const artUrl = this.safeAssetUrl(card.artUrl || card.imageUrl);
    const header = this.el('div', 'battle-card-reference-head');
    const art = this.el('div', `battle-card-reference-art faction-${faction} ${artUrl ? 'has-art' : 'no-art'}`);
    art.dataset.assetSlot = `card:${card.id || 'unknown'}`;
    if (artUrl) {
      const crop = this.normalizeArtCrop(card.artCrop);
      art.style.backgroundImage = `url(${JSON.stringify(artUrl)})`;
      art.style.backgroundPosition = `${(crop.x * 100).toFixed(2)}% ${(crop.y * 100).toFixed(2)}%`;
      art.style.backgroundSize = `${Math.round(crop.zoom * 100)}%`;
      art.classList.add('battle-art-zoomable');
      art.setAttribute?.('role', 'button');
      art.tabIndex = 0;
      art.title = '클릭하여 원본 일러스트 확대';
      art.onclick = event => { event?.stopPropagation?.(); this.openCatalogArtViewer(card); };
      art.onkeydown = event => {
        if (!['Enter', ' '].includes(event.key)) return;
        event.preventDefault?.();
        this.openCatalogArtViewer(card);
      };
    } else art.append(this.el('span', '', card.type === 'unit' ? '◆' : card.type === 'equipment' ? '⚔' : card.type === 'project' ? '▣' : '✦'));

    const identity = this.el('div', 'battle-card-reference-identity');
    const title = this.el('div', 'battle-card-reference-title');
    title.append(
      this.el('span', 'battle-card-reference-cost', String(cost ?? card.cost ?? 0)),
      this.el('strong', '', card.name || '이름 없는 카드'),
      this.el('span', 'battle-card-reference-stat', card.type === 'unit' ? `${attack}/${health}` : CARD_TYPE_LABELS[card.type] || card.type || '카드'),
    );
    identity.append(title);
    const badges = this.el('div', 'battle-card-reference-badges');
    badges.append(
      this.el('span', '', CARD_TYPE_LABELS[card.type] || card.type || '카드'),
      this.el('span', '', FACTION_LABELS[inferCardFaction(card)] || '중립'),
      this.el('span', '', location || '위치 불명'),
    );
    identity.append(badges);
    const current = this.el('div', 'battle-card-reference-current');
    if (card.type === 'unit') {
      current.append(this.el('span', '', `현재 공격력 ${attack}`), this.el('span', '', `현재 생명력 ${health}${zone === 'board' && entry?.maxHealth ? `/${entry.maxHealth}` : ''}`));
      if (zone === 'board' && (Number(attack) !== Number(card.attack) || Number(entry?.maxHealth ?? health) !== Number(card.health))) {
        current.append(this.el('span', 'muted', `기본 ${card.attack}/${card.health}`));
      }
      if (zone === 'board' && entry) {
        const attackReady = owner === this.engine.state.active && this.engine.canUnitAttack(entry);
        current.append(this.el('span', attackReady ? 'ready' : 'muted', attackReady ? '이번 턴 공격 가능' : '공격 불가'));
      }
    }
    if (statuses.length) current.append(this.el('span', '', `상태 ${statuses.join(' · ')}`));
    if (equipment.length) current.append(this.el('span', '', `장비 ${equipment.join(' · ')}`));
    if (links.length) current.append(this.el('span', '', `연결 ${links.join(' · ')}`));
    if (!current.children?.length) current.append(this.el('span', 'muted', '추가 상태 없음'));
    identity.append(current);
    header.append(art, identity);
    if (resolved) header.append(this.button('닫기', () => this.clearCardInspection(), 'button battle-card-reference-close'));
    panel.append(header);

    const rulesText = String(card.text || '별도의 규칙 문구가 없습니다.');
    const rules = this.el('div', 'battle-card-reference-rules');
    if (rulesText.length > 260) rules.classList.add('text-very-long');
    else if (rulesText.length > 150) rules.classList.add('text-long');
    rules.innerHTML = this.formatMechanicText(rulesText);
    panel.append(rules);

    const effectLine = this.el('div', 'battle-card-reference-effects');
    for (const effect of card.effects || []) effectLine.append(this.el('span', '', this.describeEffect(effect, card.type)));
    if (!effectLine.children?.length) effectLine.append(this.el('span', 'muted', '별도의 실행 효과 없음'));
    panel.append(effectLine);
    const mechanics = this.renderBattleReferenceMechanics(card, zone === 'board' ? entry : null);
    if (mechanics) panel.append(mechanics);

    const availability = this.el('div', 'battle-card-reference-availability');
    if (playable !== null) availability.append(this.el('strong', playable ? 'ready' : 'blocked', playable ? '사용 가능' : '사용 불가'));
    if (playIssues?.length) for (const issue of playIssues) availability.append(this.el('span', 'blocked', issue));
    if (!located && this.cardInspector?.instanceId) availability.append(this.el('span', 'muted', '이 카드는 현재 손패나 전장에 없습니다.'));
    if (availability.children?.length) panel.append(availability);
    return panel;
  }

  playerFaction(index) {
    const player = this.engine?.player(index);
    if (player?.faction) return inferDeckFaction({ faction: player.faction });
    return inferHeroFaction(player?.hero) || 'neutral';
  }

  battleTension() {
    if (!this.engine || this.engine.isGameOver()) return 0;
    const ratios = this.engine.state.players.map(player => player.hero.maxHealth > 0 ? player.hero.health / player.hero.maxHealth : 0);
    const lowest = Math.max(0, Math.min(...ratios));
    const lateTurn = Math.min(1, Math.max(0, (this.engine.state.turn - 12) / 20));
    return Math.max(0, Math.min(1, (1 - lowest) * 0.78 + lateTurn * 0.22));
  }

  updateAudioScene() {
    if (!this.audio) return;
    const inBattle = Boolean(this.engine && !this.engine.isGameOver());
    const scene = inBattle ? 'battle' : this.view === 'home' ? 'lobby' : 'menu';
    const faction = inBattle ? this.playerFaction(0) : 'neutral';
    const battleHealth = inBattle ? {
      playerHealth: this.engine.player(0)?.hero?.health,
      enemyHealth: this.engine.player(1)?.hero?.health,
    } : {};
    this.audio.updateMusic(scene, inBattle ? this.battleTension() : 0, faction, battleHealth, this.view);
  }

  setAudioSetting(key, value) {
    this.audio?.setSetting(key, value);
    this.updateAudioScene();
    this.render();
  }

  playerResultForAudio() {
    const result = this.engine?.state?.result;
    if (!result || result.type === 'draw') return 'draw';
    return result.winner === 0 ? 'victory' : 'defeat';
  }

  rememberPresentation(event) {
    this.rememberStructuredCombatEvent(event);
    if (!event || ['aiStep', 'effect'].includes(event.type)) return;
    if (['cardPlay', 'attack', 'death', 'draw', 'gameEnd', 'projectComplete'].includes(event.type)) {
      const action = {
        type: event.type,
        owner: event.owner,
        cardId: event.cardId || null,
        sourceId: event.sourceId || event.attackerId || null,
        targetId: event.targetId || null,
        label: event.cardName || event.attackerName || event.label || (event.type === 'draw' ? '카드 뽑기' : event.type === 'projectComplete' ? (this.engine?.card(event.cardId)?.name || '프로젝트 완료') : event.type),
        target: event.targetName || null,
        burned: event.burned === true,
        turn: this.engine?.state?.turn || 0,
      };
      const last = this.recentActions.at(-1);
      const duplicate = last && last.type === action.type && last.label === action.label && last.turn === action.turn && last.target === action.target;
      if (!duplicate) this.recentActions.push(action);
      if (this.recentActions.length > 60) this.recentActions.splice(0, this.recentActions.length - 60);
    }
    if (event.type === 'cardPlay' || event.type === 'attack') this.endTurnWarning = false;
  }

  renderAudioControls() {
    const details = this.el('details', 'audio-controls');
    const summary = this.el('summary', '', '음악·효과음');
    details.append(summary);
    const grid = this.el('div', 'audio-control-grid');
    const settings = this.audio?.snapshot?.() || {};
    const musicToggle = this.el('input');
    musicToggle.type = 'checkbox';
    musicToggle.checked = settings.musicEnabled !== false;
    musicToggle.onchange = event => this.setAudioSetting('musicEnabled', event.target.checked);
    grid.append(this.labelWrap('배경 음악', musicToggle));
    const sfxToggle = this.el('input');
    sfxToggle.type = 'checkbox';
    sfxToggle.checked = settings.sfxEnabled !== false;
    sfxToggle.onchange = event => this.setAudioSetting('sfxEnabled', event.target.checked);
    grid.append(this.labelWrap('효과음', sfxToggle));
    const musicVolume = this.el('input');
    musicVolume.type = 'range';
    musicVolume.min = '0';
    musicVolume.max = '1';
    musicVolume.step = '0.05';
    musicVolume.value = String(settings.musicVolume ?? 0.22);
    musicVolume.oninput = event => this.audio?.setSetting('musicVolume', Number(event.target.value));
    grid.append(this.labelWrap('음악 음량', musicVolume));
    const sfxVolume = this.el('input');
    sfxVolume.type = 'range';
    sfxVolume.min = '0';
    sfxVolume.max = '1';
    sfxVolume.step = '0.05';
    sfxVolume.value = String(settings.sfxVolume ?? 0.72);
    sfxVolume.oninput = event => this.audio?.setSetting('sfxVolume', Number(event.target.value));
    grid.append(this.labelWrap('효과음 음량', sfxVolume));
    const trackSelect = this.el('select');
    for (const track of BATTLE_MUSIC_TRACKS) {
      const option = this.el('option');
      option.value = track.id;
      option.textContent = `${track.title} · ${track.mood}`;
      option.selected = track.id === (settings.battleMusicTrack || BATTLE_MUSIC_TRACK.id);
      trackSelect.append(option);
    }
    trackSelect.onchange = event => this.setAudioSetting('battleMusicTrack', event.target.value);
    grid.append(this.labelWrap('전투 음악', trackSelect));
    const selectedTrack = BATTLE_MUSIC_TRACKS.find(track => track.id === (settings.battleMusicTrack || BATTLE_MUSIC_TRACK.id)) || BATTLE_MUSIC_TRACK;
    const trackDescription = selectedTrack.silent
      ? '전투 중 배경 음악을 재생하지 않고 효과음만 사용합니다.'
      : selectedTrack.random
        ? '일반 클래식 곡을 중복 없이 무작위로 이어 재생합니다. 저생명력 전용 곡은 일반 주크박스에서 제외됩니다. 내 생명력이 10 이하이면 「진노의 날」, 상대 생명력이 10 이하이면 「라크리모사」 또는 「신세계로부터」 4악장으로 전환됩니다.'
        : `${selectedTrack.title} · ${selectedTrack.durationSeconds}초 완곡 · ${selectedTrack.credit || selectedTrack.composer || '전투 음악'} · 생명력 조건 음악은 우선 적용됩니다.`;
    const musicNote = this.el('p', 'audio-track-note', trackDescription);
    grid.append(musicNote);
    const test = this.button('효과음 시험', async () => {
      this.audioUnlocked = await this.audio.unlock();
      this.audio.playSfx('card');
    });
    const soundStudio = this.button('효과음·음악 연결 관리', () => this.navigate('sound'));
    soundStudio.disabled = Boolean(this.engine) && !this.engine?.state?.result;
    if (soundStudio.disabled) soundStudio.title = '진행 중인 대전을 마친 뒤 사운드 연결 작업실을 열 수 있습니다.';
    grid.append(test, soundStudio);
    details.append(grid);
    return details;
  }

  async present(event) {
    if (event?.type === 'effectSequenceEnd') {
      if (!event.effectResolution?.id || this.effectResolution?.id === event.effectResolution.id) this.effectResolution = null;
      this.presentation = null;
      this.render();
      return;
    }
    if (event?.effectResolution?.id) this.effectResolution = deepClone(event.effectResolution);
    else if (['cardPlay', 'attack', 'turnStart', 'gameEnd', 'mulliganStart'].includes(event?.type)) this.effectResolution = null;
    this.presentation = event;
    this.rememberPresentation(event);
    this.audio?.handlePresentation(event, { playerResult: this.playerResultForAudio() });
    if (event?.type === 'gameEnd') this.recordCurrentMatch();
    this.render();
    const delays = this.engine?.data?.settings?.presentationDelays || this.data.settings.presentationDelays || {};
    const key = ({ mulliganStart: 'turn', mulligan: 'card', secondPlayerBonus: 'card', turnStart: 'turn', cardPlay: 'card', projectProgress: 'effect', projectComplete: 'turn', draw: 'card', choice: 'effect', effect: 'effect', damage: 'damage', heal: 'damage', repair: 'damage', connect: 'effect', disconnect: 'effect', linkSpread: 'damage', attack: 'attack', death: 'death', gameEnd: 'turn', turnTimeout: 'turn', aiThink: 'aiThink', aiStep: 'aiStep' })[event.type];
    const replayRate = this.replaying ? Math.max(0.25, this.replayPlaybackRate || 1) : 1;
    let duration = Math.max(0, Math.round(((delays[key] || 0) * this.animationSpeed) / replayRate));
    const presentationOwner = Number.isInteger(event.owner) ? event.owner : Number.isInteger(event.sourceOwner) ? event.sourceOwner : null;
    const playerAction = !this.replaying && presentationOwner === 0;
    const enemyAction = presentationOwner === 1;
    event.presentationPace = playerAction ? 'player' : enemyAction ? 'enemy' : 'neutral';
    // 내가 내린 입력은 즉시 반응하고, 상대 행동은 읽을 수 있을 만큼 묵직하게 유지한다.
    const playerCaps = { cardPlay: 180, attack: 760, damage: 190, heal: 230, repair: 230, death: 420, effect: 220, linkSpread: 220 };
    const enemyFloors = { cardPlay: 700, attack: 1020, damage: 560, heal: 500, repair: 500, death: 820, effect: 320, linkSpread: 460 };
    if (playerAction && Number.isFinite(playerCaps[event.type])) duration = Math.min(duration || playerCaps[event.type], Math.round(playerCaps[event.type] * this.animationSpeed / replayRate));
    if (enemyAction && Number.isFinite(enemyFloors[event.type])) duration = Math.max(duration, Math.round(enemyFloors[event.type] * this.animationSpeed / replayRate));
    if (event.type === 'aiStep') duration = Math.max(duration, Math.round(320 * this.animationSpeed / replayRate));
    if (event.type === 'cardPlay' && event.cinematicTier === 'forbidden-magic') duration = Math.max(duration, Math.round((playerAction ? 720 : 980) * this.animationSpeed / replayRate));
    if (event.type === 'choice' && event.effectType === 'randomEffect') duration = Math.max(duration, Math.round(430 * this.animationSpeed / replayRate));
    if (event.type === 'damage' && event.lethal && event.targetKind === 'hero') {
      duration = Math.max(duration, Math.round((playerAction ? 720 : 900) * this.animationSpeed / replayRate));
    }
    if (duration) await new Promise(resolve => setTimeout(resolve, duration));
    this.presentation = null;
    this.render();
  }

  renderPresentationBanner() {
    const event = this.presentation;
    if (!event) return null;
    if (event.type === 'turnStart' && Number.isFinite(Number(event.turn)) && Number.isFinite(Number(event.maxMana))) {
      const ownerLabel = Number(event.owner) === 0 ? '내 턴' : '상대 턴';
      const banner = this.el('div', `presentation-banner turnStart pace-${event.presentationPace || 'neutral'} ${Number(event.owner) === 0 ? 'turn-owner-player' : 'turn-owner-enemy'}`);
      const turnNumber = Math.max(1, Number(event.turn) || Number(this.engine?.state?.turn) || 1);
      const currentMana = Math.max(0, Number(event.mana) || 0);
      const maxMana = Math.max(0, Number(event.maxMana) || 0);
      const previousMaxMana = Math.max(0, Number(event.previousMaxMana) || 0);
      const manaGrowth = Math.max(0, Number(event.manaGrowth) || 0);
      const manaText = manaGrowth > 0
        ? `마나 ${previousMaxMana} → ${maxMana} · ${currentMana}/${maxMana} 충전`
        : `마나 ${currentMana}/${maxMana} 충전`;
      banner.append(
        this.el('span', 'turn-start-kicker', `전체 ${turnNumber}턴`),
        this.el('strong', 'turn-start-owner-label', ownerLabel),
        this.el('span', 'turn-start-mana-label', manaText),
        this.el('span', 'turn-start-flow-label', '턴 시작 효과 처리 후 카드 1장 뽑기'),
      );
      return banner;
    }
    const text = this.presentationText();
    return text
      ? this.el('div', `presentation-banner ${event.type || ''} ${event.cinematicTier || ''} pace-${event.presentationPace || 'neutral'}`, text)
      : null;
  }

  presentationText() {
    const event = this.presentation;
    if (!event) return '';
    if (['mulliganStart', 'mulligan', 'secondPlayerBonus', 'turnStart', 'turnTimeout', 'gameEnd', 'aiThink', 'aiStep'].includes(event.type)) return event.label || '';
    if (event.type === 'cardPlay') {
      const actor = event.owner === 1 ? '상대' : '내 행동';
      if (event.cinematicTier === 'forbidden-magic') return `${actor} · 금단마도 발동 · ${event.cardName}`;
      return event.cardType === 'heroPower' ? `${actor} · 영웅 능력 · ${event.cardName}` : `${actor} · ${event.cardName}`;
    }
    if (event.type === 'projectProgress') return `프로젝트 진행 · ${event.progress}/${event.goal}`;
    if (event.type === 'projectComplete') return `프로젝트 완료 · ${this.engine?.card(event.cardId)?.name || '장기 목표'}`;
    if (event.type === 'draw') {
      if (event.burned) return `${event.owner === 0 ? '내' : '상대'} 손패 초과 · 카드 소실`;
      return event.drawReason === 'turnStart'
        ? `${event.owner === 0 ? '내' : '상대'} 턴 시작 뽑음`
        : `${event.owner === 0 ? '내' : '상대'} 카드 뽑기`;
    }
    if (event.type === 'choice' && event.effectType === 'randomEffect') return `${event.sourceCardName || '무작위 효과'} ${event.roll}/${event.rolls} · ${event.choiceLabel}`;
    if (event.type === 'effect') {
      const label = ({ damage: '피해 효과', heal: '회복 효과', repair: '봉합', draw: '카드 뽑기', buff: '강화', applyStatus: '상태 부여', summon: '소환', destroyEquipment: '장비 파괴', connect: '연결 형성', disconnect: '연결 해제', searchCard: '카드 탐색', gainMana: '마나 회복', createCard: '카드 생성', directionalBlessing: '방향에 따른 축복', forcedPlayFromHand: '통제 이탈 · 강제 출전' })[event.effectType] || '효과 처리';
      return event.randomSequence ? `${event.randomSequence.sourceCardName} ${event.randomSequence.roll}/${event.randomSequence.rolls} · ${label}` : label;
    }
    if (event.type === 'attack') return `${event.owner === 1 ? '상대' : '내'} 공격 · ${event.attackerName}${event.targetName ? ` → ${event.targetName}` : ''}`;
    if (event.type === 'connect') return '거미줄 연결 형성';
    if (event.type === 'disconnect') return '연결 해제';
    if (event.type === 'linkSpread') return `연결망 피해 분산 · ${event.amount}`;
    if (event.type === 'repair') return `${event.targetName || '대상'} · 봉합 +${event.amount}`;
    if (event.type === 'death') return `사망 · ${event.cardName || '하수인'} 파괴`;
    if (event.type === 'damage' && event.preventedReason === 'shield') return `${event.targetName || '대상'} · 보호막이 피해를 막았습니다`;
    if (event.type === 'damage') return `${event.targetName || '대상'} · 피해 ${event.amount || 0}`;
    if (event.type === 'heal') return `${event.targetName || '대상'} · 회복 +${event.amount || 0}`;
    return '';
  }

  decoratePresentation(node, targetId) {
    const event = this.presentation;
    if (!event || !targetId) return;
    node.dataset.targetId = targetId;
    if (event.type === 'turnStart') {
      if (targetId === `hero-${event.owner}`) node.classList.add('anim-turn-owner');
      if ((event.readyUnitIds || []).includes(targetId)) node.classList.add('anim-turn-ready');
    }
    if (event.type === 'attack') {
      const tier = event.impactTier || attackImpactTier(event.attackPower);
      if (event.attackerId === targetId) node.classList.add('anim-attacker', `impact-${tier}`);
      if (event.targetId === targetId) node.classList.add('anim-target', `impact-${tier}`);
    }
    if ((event.type === 'damage' || event.type === 'heal' || event.type === 'repair') && event.targetId === targetId) {
      const tier = event.type === 'damage' ? (event.impactTier || damageImpactTier(event.amount, event.preventedReason)) : 'normal';
      node.classList.add(event.type === 'damage' ? 'anim-damage' : 'anim-heal', `impact-${tier}`);
      if (event.type === 'damage' && event.preventedReason === 'shield') node.classList.add('anim-shield-break');
      if (event.type === 'damage' && event.damageType === 'poison') node.classList.add('anim-poison-damage');
      if (event.type === 'damage' && event.lethal && event.targetKind === 'hero') node.classList.add('anim-hero-lethal');
      const amount = this.el('span', `number-pop ${event.type} tier-${tier} ${event.lethal ? 'lethal' : ''}`);
      amount.textContent = event.type === 'heal' || event.type === 'repair'
        ? `+${event.amount}`
        : event.preventedReason === 'shield' ? '보호막 파괴'
          : event.preventedReason === 'immune' ? '면역'
            : event.preventedReason ? '막힘' : `-${event.amount}`;
      node.append(amount);
    }
    if (event.type === 'damage' && event.lethal && event.targetKind === 'hero' && event.sourceId === targetId) node.classList.add('anim-lethal-source');
    if ((event.type === 'connect' || event.type === 'disconnect') && (event.sourceId === targetId || event.targetId === targetId)) node.classList.add('anim-link');
    if (event.type === 'linkSpread' && (event.targetId === targetId || (event.recipientIds || []).includes(targetId))) node.classList.add('anim-link-spread');
    if (event.type === 'effect' && (event.targetIds || []).includes(targetId)) {
      node.classList.add('anim-effect');
      if (event.effectType === 'applyStatus' && ['poison', 'explosivePoison', 'lifestealPoison'].includes(event.status)) node.classList.add('anim-poison');
      if (event.effectType === 'exile' || (event.effectType === 'moveCard' && event.to === 'exile')) node.classList.add('anim-exile');
      if (event.effectType === 'buff') node.classList.add('anim-buff');
    }
    if (event.type === 'cardPlay' && event.targetId === targetId) node.classList.add(event.cardType === 'unit' ? 'anim-summon' : 'anim-equip');
    if (event.type === 'death' && event.targetId === targetId) node.classList.add('anim-death');
    if (event.sourceId === targetId && event.type === 'projectProgress') node.classList.add('anim-project-progress');
    if (event.sourceId === targetId && event.type === 'projectComplete') node.classList.add('anim-project-complete');
  }


  renderPresentationFx() {
    const event = this.presentation;
    if (!event) return null;
    const tier = event.impactTier || (event.type === 'attack' ? attackImpactTier(event.attackPower) : event.type === 'damage' ? damageImpactTier(event.amount, event.preventedReason) : 'normal');
    const isFinisher = Boolean((event.type === 'damage' && event.lethal && event.targetKind === 'hero') || (event.type === 'attack' && event.expectedLethal && event.targetKind === 'hero'));
    const stage = this.el('div', `battle-fx fx-${event.type} tier-${tier} ${event.lethal ? 'lethal' : ''} ${isFinisher ? 'finisher' : ''} ${event.targetKind === 'hero' ? 'target-hero' : ''}`);
    stage.dataset.sourceId = event.attackerId || event.sourceId || '';
    stage.dataset.targetId = event.targetId || '';
    stage.setAttribute?.('aria-hidden', 'true');
    if (event.type === 'turnStart') {
      stage.append(this.el('div', `fx-turn-sweep ${Number(event.owner) === 0 ? 'friendly' : 'enemy'}`, ''));
    }
    if (event.type === 'cardPlay') {
      const forbidden = event.cinematicTier === 'forbidden-magic';
      if (forbidden) {
        stage.classList.add('fx-forbidden-magic');
        stage.append(
          this.el('div', 'forbidden-veil', ''),
          this.el('div', 'forbidden-gate gate-left', ''),
          this.el('div', 'forbidden-gate gate-right', ''),
          this.el('div', 'forbidden-rune-ring', '◇'),
        );
      }
      const spotlight = this.el('div', `card-spotlight ${event.cardType || ''} ${forbidden ? 'forbidden-card-spotlight' : ''}`);
      if (event.cardType === 'heroPower') {
        spotlight.append(this.el('div', 'hero-power-sigil', '✦'), this.el('strong', '', event.cardName || '영웅 능력'));
      } else {
        const card = this.data.cards.find(candidate => candidate.id === event.cardId);
        if (card) spotlight.append(this.cardElement(card, { cost: event.paidMana ?? card.cost, compact: true }));
        else spotlight.append(this.el('strong', '', event.cardName || '카드 사용'));
      }
      if (forbidden) {
        const costNote = event.baseMana !== event.paidMana ? `실제 지불 ${event.paidMana} · 기본 ${event.baseMana}` : `실제 지불 ${event.paidMana}마나`;
        spotlight.append(this.el('small', 'forbidden-cost-note', costNote));
      }
      stage.append(spotlight);
    }
    if (event.type === 'attack') {
      stage.append(this.el('div', 'fx-slash primary', ''));
      if (['heavy', 'crushing', 'extreme'].includes(tier)) stage.append(this.el('div', 'fx-slash secondary', ''));
      if (['crushing', 'extreme'].includes(tier)) stage.append(this.el('div', 'fx-pressure-wave', ''));
    }
    if (event.type === 'damage') {
      stage.append(this.el('div', `fx-impact ${event.preventedReason === 'shield' ? 'shield' : event.preventedReason === 'immune' ? 'immune' : event.damageType === 'poison' ? 'poison' : ''}`, ''));
      stage.append(this.el('div', 'fx-impact-ring', ''));
      if (event.preventedReason === 'shield') stage.append(this.el('div', 'fx-shield-shards', ''));
      if (event.lethal && event.targetKind === 'hero') {
        stage.append(this.el('div', 'fx-lethal-vignette', ''));
        const finisher = this.el('div', 'fx-finisher-seal');
        finisher.append(
          this.el('small', '', '결정타'),
          this.el('strong', '', event.sourceCardName || (event.damageType === 'fatigue' ? '탈진' : event.damageType === 'poison' ? '중독' : '마지막 공격')),
        );
        stage.append(finisher);
      }
    }
    if (event.type === 'heal' || event.type === 'repair') stage.append(this.el('div', 'fx-heal-runes', '✦  ✧  ✦'));
    if (event.type === 'death') stage.append(this.el('div', 'fx-ash', ''));
    if (event.type === 'projectComplete') {
      const card = this.data.cards.find(candidate => candidate.id === event.cardId);
      const seal = this.el('div', 'fx-project-complete');
      seal.append(this.el('div', 'fx-project-sigil', '▣'), this.el('strong', '', card?.name || '프로젝트 완료'));
      stage.append(seal);
    }
    if (event.type === 'choice' && event.effectType === 'randomEffect') {
      const sequence = this.el('div', 'random-sequence-card');
      sequence.append(
        this.el('small', 'random-sequence-source', event.sourceCardName || '무작위 효과'),
        this.el('strong', 'random-sequence-choice', event.choiceLabel || '효과 발동'),
        this.el('span', 'random-sequence-count', `${event.roll}/${event.rolls}`),
      );
      const pips = this.el('div', 'random-sequence-pips');
      for (let index = 1; index <= Number(event.rolls || 1); index += 1) pips.append(this.el('span', index <= Number(event.roll || 0) ? 'filled' : '', ''));
      sequence.append(pips);
      stage.append(sequence);
    }
    if (event.type === 'effect' && event.randomSequence) {
      const marker = this.el('div', 'random-effect-marker');
      marker.append(this.el('span', '', `${event.randomSequence.roll}/${event.randomSequence.rolls}`), this.el('strong', '', event.randomSequence.choiceLabel || '효과'));
      stage.append(marker);
    }
    if (event.type === 'draw') {
      const ownerClass = Number(event.owner) === 1 ? 'draw-owner-enemy' : 'draw-owner-player';
      stage.classList.add(ownerClass);
      const draw = this.el('div', `fx-draw-card ${ownerClass} ${event.burned ? 'burned' : ''} ${event.drawReason === 'turnStart' ? 'turn-start-draw' : ''}`);
      draw.textContent = event.burned
        ? '소실'
        : event.drawReason === 'turnStart' ? (Number(event.owner) === 1 ? '상대 턴 카드 뽑기' : '턴 시작 카드 뽑기')
          : Number(event.owner) === 1 ? '상대 카드 뽑기' : '카드 뽑기';
      stage.append(draw);
    }
    if (event.type === 'effect' && (event.effectType === 'exile' || (event.effectType === 'moveCard' && event.to === 'exile'))) stage.append(this.el('div', 'fx-rift', ''));
    if (event.type === 'effect' && event.effectType === 'applyStatus' && ['poison', 'explosivePoison', 'lifestealPoison'].includes(event.status)) stage.append(this.el('div', 'fx-poison-cloud', ''));
    return stage.children.length ? stage : null;
  }

  positionPresentationFx(boardPanel, stage, event = this.presentation) {
    if (!boardPanel || !stage || !event) return false;
    const findTargetNode = id => {
      if (!id) return null;
      const searchRoot = this.root || boardPanel;
      return [...searchRoot.querySelectorAll?.('[data-target-id]') || []].find(node => node.dataset?.targetId === id) || null;
    };
    const boardRect = boardPanel.getBoundingClientRect?.();
    if (!boardRect?.width || !boardRect?.height) return false;
    const targetNode = findTargetNode(event.targetId);
    const sourceNode = findTargetNode(event.attackerId || event.sourceId);
    const center = node => {
      const rect = node?.getBoundingClientRect?.();
      if (!rect) return null;
      return { x: rect.left - boardRect.left + rect.width / 2, y: rect.top - boardRect.top + rect.height / 2 };
    };
    const target = center(targetNode) || { x: boardRect.width / 2, y: boardRect.height / 2 };
    const source = center(sourceNode) || { x: boardRect.width / 2, y: boardRect.height / 2 };
    const margin = 26;
    const tx = Math.max(margin, Math.min(boardRect.width - margin, target.x));
    const ty = Math.max(margin, Math.min(boardRect.height - margin, target.y));
    const sx = Math.max(margin, Math.min(boardRect.width - margin, source.x));
    const sy = Math.max(margin, Math.min(boardRect.height - margin, source.y));
    const dx = tx - sx;
    const dy = ty - sy;
    const distance = Math.max(48, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    stage.style.setProperty('--fx-target-x', `${tx}px`);
    stage.style.setProperty('--fx-target-y', `${ty}px`);
    stage.style.setProperty('--fx-source-x', `${sx}px`);
    stage.style.setProperty('--fx-source-y', `${sy}px`);
    stage.style.setProperty('--fx-distance', `${distance}px`);
    stage.style.setProperty('--fx-angle', `${angle}deg`);
    return true;
  }

  recentActionLabel(action) {
    if (action.type === 'attack') return `${action.label}${action.target ? ` → ${action.target}` : ''}`;
    if (action.type === 'draw') return action.burned ? '손패 초과로 카드 소실' : `${action.owner === 0 ? '플레이어' : '상대'} 카드 뽑기`;
    if (action.type === 'death') return `${action.label} 파괴`;
    if (action.type === 'projectComplete') return `프로젝트 완료 · ${action.label}`;
    return action.label;
  }

  focusRecentAction(action) {
    if (!action) return false;
    const ids = [action.sourceId, action.targetId].filter(Boolean);
    this.logFocus = { ids, cardId: action.cardId || null };
    const located = action.sourceId ? this.findCardInstance(action.sourceId) : null;
    const card = located?.entry?.cardId ? this.engine.card(located.entry.cardId) : action.cardId ? this.engine.card(action.cardId) : null;
    if (card) {
      this.cardInspector = {
        cardId: card.id,
        instanceId: located?.entry?.instanceId || null,
        owner: located?.owner ?? action.owner ?? null,
        zone: located?.zone || null,
        parentInstanceId: located?.parentUnit?.instanceId || null,
      };
    }
    this.render();
    return true;
  }

  isLogFocused(id, cardId = null) {
    if (!this.logFocus) return false;
    return Boolean(id && this.logFocus.ids?.includes(id)) || Boolean(cardId && this.logFocus.cardId === cardId);
  }

  renderRecentActions() {
    const section = this.el('section', 'recent-actions');
    const heading = this.el('div', 'recent-actions-heading');
    heading.append(this.el('h3', '', '최근 행동'), this.button('전체 기록', () => this.openCombatLog(), 'button recent-actions-open-log'));
    section.append(heading);
    const list = this.el('div', 'recent-action-list');
    const actions = this.recentActions.slice(-5).reverse();
    if (!actions.length) list.append(this.el('p', 'muted', '아직 기록된 행동이 없습니다.'));
    for (const action of actions) {
      const row = this.button('', () => this.focusRecentAction(action), `recent-action owner-${action.owner ?? 'none'}`);
      row.disabled = !action.sourceId && !action.targetId && !action.cardId;
      row.append(this.el('span', 'recent-action-turn', `T${action.turn}`), this.el('span', '', this.recentActionLabel(action)));
      list.append(row);
    }
    section.append(list);
    return section;
  }

  openCombatLog() {
    if (!this.engine) return false;
    this.combatLogOpen = true;
    this.combatLogNotice = null;
    this.combatLogSelectionId = null;
    this.combatLogScrollTop = this.combatLogOrder === 'chronological' ? Number.POSITIVE_INFINITY : 0;
    this.render();
    this.restoreCombatLogScroll();
    return true;
  }

  closeCombatLog() {
    if (!this.combatLogOpen) return false;
    this.combatLogOpen = false;
    this.combatLogSelectionId = null;
    this.combatLogScrollTop = 0;
    this.render();
    return true;
  }

  captureCombatLogScroll() {
    const list = this.root?.querySelector?.('.combat-log-full-list') || globalThis.document?.querySelector?.('.combat-log-full-list');
    if (list) this.combatLogScrollTop = Number(list.scrollTop) || 0;
    return this.combatLogScrollTop;
  }

  restoreCombatLogScroll() {
    const requestedTop = this.combatLogScrollTop;
    const apply = () => {
      const list = this.root?.querySelector?.('.combat-log-full-list') || globalThis.document?.querySelector?.('.combat-log-full-list');
      if (!list) return;
      list.scrollTop = Number.isFinite(requestedTop) ? requestedTop : list.scrollHeight;
      this.combatLogScrollTop = list.scrollTop;
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => { apply(); globalThis.requestAnimationFrame?.(apply); });
    } else setTimeout(apply, 0);
  }

  setCombatLogOrder(order) {
    const next = ['newest', 'chronological'].includes(order) ? order : 'newest';
    this.combatLogOrder = next;
    this.combatLogSelectionId = null;
    this.combatLogScrollTop = next === 'chronological' ? Number.POSITIVE_INFINITY : 0;
    try { localStorage.setItem('magia-tcg-combat-log-order', next); } catch {}
    this.render();
    this.restoreCombatLogScroll();
    return next;
  }

  scrollCombatLogToLatest() {
    this.combatLogScrollTop = this.combatLogOrder === 'chronological' ? Number.POSITIVE_INFINITY : 0;
    this.restoreCombatLogScroll();
    return true;
  }

  async copyCombatLog() {
    if (!this.engine) return false;
    const structured = Array.isArray(this.combatHistory) ? this.combatHistory : [];
    const lines = structured.length
      ? structured.map(entry => {
        const owner = entry.owner === 0 ? '나' : entry.owner === 1 ? '상대' : '전투';
        const results = entry.results?.length ? ` — ${entry.results.join(' / ')}` : '';
        return `[T${entry.turn}] [${owner}] ${entry.label || entry.type}${results}`;
      })
      : [...this.engine.state.log].reverse();
    const text = lines.join('\n');
    try {
      if (globalThis.navigator?.clipboard?.writeText) await globalThis.navigator.clipboard.writeText(text);
      else {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed'; area.style.opacity = '0';
        document.body.append(area); area.select(); document.execCommand?.('copy'); area.remove();
      }
      this.combatLogNotice = '전투 기록을 클립보드에 복사했습니다.';
      this.render();
      this.restoreCombatLogScroll();
      return true;
    } catch (error) {
      alert(`전투 기록을 복사하지 못했습니다. ${error.message}`);
      return false;
    }
  }

  combatLogTurnLabel(message) {
    const match = String(message || '').match(/(\d+)번째 전체 턴/);
    return match ? `전체 턴 ${match[1]}` : null;
  }

  renderStructuredCombatLogRow(entry, displayIndex) {
    const selected = this.combatLogSelectionId === entry.id;
    const row = this.el('article', `combat-log-structured-row owner-${entry.owner ?? 'none'} ${selected ? 'selected' : ''}`);
    const button = this.button('', () => {
      this.captureCombatLogScroll();
      this.combatLogSelectionId = selected ? null : entry.id;
      this.render();
      this.restoreCombatLogScroll();
    }, 'combat-log-structured-summary');
    button.append(
      this.el('span', 'combat-log-index', String(displayIndex)),
      this.el('span', 'combat-log-turn', `T${entry.turn}`),
      this.el('strong', 'combat-log-action-label', entry.label || entry.type),
      this.el('span', 'combat-log-owner', entry.owner === 0 ? '내 행동' : entry.owner === 1 ? '상대 행동' : '전투 처리'),
      this.el('span', 'combat-log-expand', selected ? '접기' : '효과 보기'),
    );
    row.append(button);
    if (selected) {
      const detail = this.el('div', 'combat-log-entry-detail');
      const snapshot = entry.cardSnapshot;
      if (snapshot) {
        const sourceCard = snapshot.id ? this.data.cards.find(card => card.id === snapshot.id) : null;
        const head = this.button('', event => {
          event?.stopPropagation?.();
          if (!sourceCard) return;
          this.selectCardForInspection(sourceCard, { zone: 'combatLog', anchorX: event?.clientX, anchorY: event?.clientY }, { render: false });
          this.combatLogOpen = false;
          this.render();
        }, `combat-log-card-head ${sourceCard ? 'clickable-card-reference' : ''}`);
        head.disabled = !sourceCard;
        head.append(
          this.el('span', 'combat-log-card-cost', String(entry.paidMana ?? snapshot.cost ?? 0)),
          this.el('strong', '', snapshot.name),
          this.el('span', 'badge', snapshot.type === 'unit' ? `${snapshot.attack}/${snapshot.health}` : CARD_TYPE_LABELS[snapshot.type] || snapshot.type),
        );
        if (sourceCard) head.append(this.el('span', 'combat-log-card-open-label', '카드 확대'));
        if (sourceCard) this.attachBattleQuickPeek(head, sourceCard, { owner: entry.owner, zone: 'combatLog', cost: entry.paidMana ?? sourceCard.cost });
        detail.append(head);
        const text = this.el('p', 'combat-log-card-text');
        text.innerHTML = this.formatMechanicText(snapshot.text || '효과 없음');
        detail.append(text);
        if (sourceCard) {
          const references = this.renderCardReferenceSection(sourceCard, { compact: true, onSelect: referenced => {
            this.selectCardForInspection(referenced, { zone: 'combatLog' }, { render: false });
            this.combatLogOpen = false;
            this.render();
          } });
          if (references) detail.append(references);
        }
      }
      if (entry.paidMana !== null) detail.append(this.el('p', 'combat-log-paid-cost', `지불 비용 · ${entry.paidMana}마나`));
      if (entry.targets?.length) detail.append(this.el('p', 'combat-log-targets', `선택 대상 · ${entry.targets.join(' · ')}`));
      const results = this.el('div', 'combat-log-results');
      results.append(this.el('strong', '', '실제 처리 결과'));
      if (entry.results?.length) for (const result of entry.results) results.append(this.el('p', '', result));
      else results.append(this.el('p', 'muted', '별도의 수치 결과가 기록되지 않은 행동입니다.'));
      detail.append(results);
      if (snapshot?.id && this.data.cards.some(card => card.id === snapshot.id)) {
        detail.append(this.button('우측 카드 정보에 고정', () => {
          const card = this.data.cards.find(candidate => candidate.id === snapshot.id);
          this.selectCardForInspection(card, { zone: 'combatLog' }, { render: false });
          this.combatLogOpen = false;
          this.render();
        }, 'button combat-log-pin-card'));
      }
      row.append(detail);
    }
    return row;
  }

  renderCombatLogOverlay() {
    if (!this.combatLogOpen || !this.engine) return null;
    const overlay = this.el('section', 'combat-log-overlay');
    overlay.setAttribute?.('role', 'dialog');
    overlay.setAttribute?.('aria-modal', 'true');
    overlay.setAttribute?.('aria-label', '전체 전투 기록');
    const panel = this.el('div', 'combat-log-panel');
    const head = this.el('div', 'combat-log-panel-head');
    const heading = this.el('div', 'combat-log-panel-heading');
    const structuredHistory = Array.isArray(this.combatHistory) ? this.combatHistory : [];
    const order = ['newest', 'chronological'].includes(this.combatLogOrder) ? this.combatLogOrder : 'newest';
    const recordCount = structuredHistory.length || this.engine.state.log.length;
    heading.append(this.el('span', 'section-eyebrow', '전투 복기'), this.el('h2', '', '전체 전투 기록'), this.el('p', 'muted', `시드 ${this.engine.seed} · 현재 ${this.engine.state.turn || 0}턴 · ${recordCount}개 기록`));
    const orderTools = this.el('div', 'combat-log-order-tools');
    orderTools.append(
      this.button('최신순', () => this.setCombatLogOrder('newest'), this.combatLogOrder === 'newest' ? 'button primary' : 'button'),
      this.button('시간순', () => this.setCombatLogOrder('chronological'), this.combatLogOrder === 'chronological' ? 'button primary' : 'button'),
      this.button('최신 위치', () => this.scrollCombatLogToLatest(), 'button'),
      this.button('전체 복사', () => this.copyCombatLog(), 'button'),
      this.button('닫기', () => this.closeCombatLog(), 'button'),
    );
    head.append(heading, orderTools);
    panel.append(head);
    const list = this.el('div', 'combat-log-full-list');
    list.tabIndex = 0;
    list.setAttribute?.('role', 'log');
    list.setAttribute?.('aria-label', `전체 전투 기록 ${recordCount}개`);
    list.onscroll = () => { this.combatLogScrollTop = Number(list.scrollTop) || 0; };
    if (structuredHistory.length) {
      const rows = order === 'newest' ? [...structuredHistory].reverse() : [...structuredHistory];
      for (const [index, entry] of rows.entries()) list.append(this.renderStructuredCombatLogRow(entry, index + 1));
    } else {
      const source = order === 'newest' ? [...this.engine.state.log] : [...this.engine.state.log].reverse();
      if (!source.length) list.append(this.el('p', 'muted', '아직 기록된 행동이 없습니다.'));
      for (const [index, message] of source.entries()) {
        const turnLabel = this.combatLogTurnLabel(message);
        const row = this.el('div', `${this.battleLogEntryClass(message)} combat-log-full-row`);
        row.append(this.el('span', 'combat-log-index', String(index + 1)), this.el('span', 'combat-log-message', message));
        if (turnLabel) row.setAttribute?.('aria-label', turnLabel);
        list.append(row);
      }
    }
    const helpText = order === 'newest'
      ? `최신 행동이 위에 표시됩니다. ${recordCount}개 기록을 모두 보존하며, 행을 눌러 실제 처리 결과를 확인할 수 있습니다.`
      : `시간순에서는 최신 기록이 아래에 있습니다. ${recordCount}개 기록을 모두 보존하며 창을 열 때 자동으로 맨 아래로 이동합니다.`;
    const footer = this.el('div', 'combat-log-footer');
    footer.append(this.el('p', 'combat-log-help', helpText));
    if (this.combatLogNotice) footer.append(this.el('span', 'combat-log-copy-notice', this.combatLogNotice));
    panel.append(list, footer);
    overlay.append(panel);
    overlay.onclick = event => { if (event.target === overlay) this.closeCombatLog(); };
    return overlay;
  }

  battleLogEntryClass(message) {
    const text = String(message || '');
    if (text.startsWith('【금단마도 발동】')) return 'log-entry forbidden-cast';
    if (/^【.+ \d+\/\d+회차】/.test(text)) return 'log-entry random-sequence';
    if (text.includes('번째 전체 턴')) return 'log-entry turn-marker';
    if (text.includes('피해') || text.includes('전투했습니다')) return 'log-entry damage-entry';
    if (text.includes('회복') || text.includes('봉합')) return 'log-entry heal-entry';
    if (text.includes('소환') || text.includes('생성')) return 'log-entry summon-entry';
    return 'log-entry';
  }

  availableHumanActions() {
    if (!this.engine || this.engine.isGameOver() || this.engine.state.phase !== 'playing' || this.engine.state.active !== 0) return { total: 0, attackers: 0, cards: 0, heroPower: false };
    const player = this.engine.player(0);
    const attackers = player.board.filter(unit => this.engine.canUnitAttack(unit) && this.engine.legalAttackTargets(unit).length).length;
    const cards = player.hand.filter((_entry, index) => this.engine.canPlayCard(0, index)).length;
    const heroPower = this.engine.canUseHeroPower(0);
    return { attackers, cards, heroPower, total: attackers + cards + (heroPower ? 1 : 0) };
  }

  renderEndTurnWarning() {
    if (!this.endTurnWarning) return null;
    const actions = this.availableHumanActions();
    const box = this.el('section', 'end-turn-warning');
    box.append(this.el('strong', '', '아직 사용할 수 있는 행동이 남아 있습니다.'));
    box.append(this.el('p', 'muted', `공격 ${actions.attackers} · 카드 ${actions.cards} · 영웅 능력 ${actions.heroPower ? '가능' : '불가'}`));
    const tools = this.el('div', 'toolbar');
    tools.append(
      this.button('그래도 턴 종료', () => this.finishHumanTurn(), 'button danger'),
      this.button('계속 플레이', () => { this.endTurnWarning = false; this.render(); }, 'button primary'),
    );
    box.append(tools);
    return box;
  }

  async finishHumanTurn() {
    if (this.replaying || !this.engine || this.engine.state.phase !== 'playing' || this.engine.state.active !== 0 || this.engine.isGameOver() || this.pendingTarget) return false;
    if (this.tutorial?.active) {
      if (!this.tutorialActionAllowed('endTurn')) return false;
      this.endTurnWarning = false;
      this.playPreview = null;
      this.engine.log(`${this.playerName()}이 턴을 종료했습니다.`);
      this.engine.changed();
      this.tutorialAfterAction('endTurn');
      return true;
    }
    this.endTurnWarning = false;
    this.playPreview = null;
    await this.engine.endTurn({ reason: 'manual' });
    this.render();
    await this.engine.runAiTurn();
    this.render();
    return true;
  }

  escape(value) { const d = document.createElement('div'); d.textContent = value; return d.innerHTML; }


  formatMechanicText(value) {
    const text = String(value || '');
    let html = '';
    let cursor = 0;
    for (const match of text.matchAll(MECHANIC_PATTERN)) {
      const index = Number(match.index) || 0;
      const term = match[0];
      html += this.escape(text.slice(cursor, index));
      html += `<span class="mechanic-term" tabindex="0" data-tooltip="${this.escape(MECHANIC_GLOSSARY[term] || '')}">${this.escape(term)}</span>`;
      cursor = index + term.length;
    }
    html += this.escape(text.slice(cursor));
    return html.replace(/\n/g, '<br>');
  }

  configuredTurnTimeMs() {
    return Math.max(0, Math.round((Number(this.turnTimeSeconds) || 0) * 1000));
  }

  turnClockKey() {
    if (!this.engine || this.engine.state.phase !== 'playing' || this.engine.isGameOver()) return null;
    return `${this.engine.seed}:${this.engine.state.turn}:${this.engine.state.active}`;
  }

  resetTurnClock() {
    this.turnClock.key = this.turnClockKey();
    this.turnClock.remainingMs = this.configuredTurnTimeMs();
    this.turnClock.lastTick = null;
    this.turnClock.timingOut = false;
    this.updateTurnTimerDom();
  }

  turnClockPaused() {
    return !this.engine
      || this.replaying
      || this.engine.state.phase !== 'playing'
      || this.engine.isGameOver()
      || this.engine.state.active !== 0
      || this.engine.state.actionLocked
      || Boolean(this.pendingTarget)
      || Boolean(this.presentation)
      || (typeof document !== 'undefined' && document.hidden === true);
  }

  turnClockLabel() {
    if (!this.engine || this.engine.state.phase !== 'playing' || this.engine.isGameOver()) return '';
    if (!this.configuredTurnTimeMs()) return '턴 타이머 꺼짐';
    if (this.engine.state.active !== 0) return '상대 턴 진행 중';
    const seconds = Math.max(0, Math.ceil(this.turnClock.remainingMs / 1000));
    const suffix = this.turnClockPaused() ? ' · 일시정지' : '';
    return `남은 시간 ${seconds}초${suffix}`;
  }

  updateTurnTimerDom() {
    if (typeof document === 'undefined') return;
    const label = document.querySelector?.('#turn-timer-label');
    const bar = document.querySelector?.('#turn-timer-fill');
    if (label) label.textContent = this.turnClockLabel();
    if (bar) {
      const total = this.configuredTurnTimeMs();
      const ratio = total ? Math.max(0, Math.min(1, this.turnClock.remainingMs / total)) : 1;
      bar.style.width = `${Math.round(ratio * 100)}%`;
      bar.className = `turn-timer-fill${ratio <= 0.25 ? ' danger' : ratio <= 0.5 ? ' warning' : ''}`;
    }
  }

  async tickTurnClock(now = Date.now()) {
    const key = this.turnClockKey();
    if (key !== this.turnClock.key) {
      this.turnClock.key = key;
      this.turnClock.remainingMs = this.configuredTurnTimeMs();
      this.turnClock.lastTick = now;
      this.turnClock.timingOut = false;
      this.updateTurnTimerDom();
      return;
    }
    if (!key || !this.configuredTurnTimeMs()) {
      this.turnClock.lastTick = now;
      this.updateTurnTimerDom();
      return;
    }
    if (this.turnClockPaused()) {
      this.turnClock.lastTick = now;
      this.updateTurnTimerDom();
      return;
    }
    if (this.turnClock.lastTick === null) this.turnClock.lastTick = now;
    const elapsed = Math.max(0, Math.min(2000, now - this.turnClock.lastTick));
    this.turnClock.lastTick = now;
    this.turnClock.remainingMs = Math.max(0, this.turnClock.remainingMs - elapsed);
    this.updateTurnTimerDom();
    if (this.turnClock.remainingMs <= 0 && !this.turnClock.timingOut) {
      this.turnClock.timingOut = true;
      await this.handleTurnTimeout();
    }
  }

  async handleTurnTimeout() {
    if (!this.engine || this.replaying || this.engine.state.active !== 0 || this.engine.state.phase !== 'playing' || this.engine.isGameOver()) return false;
    this.playPreview = null;
    this.surrenderPrompt = false;
    const ended = await this.engine.endTurn({ reason: 'timeout' });
    this.render();
    if (ended && !this.engine.isGameOver()) await this.engine.runAiTurn();
    this.resetTurnClock();
    this.render();
    return ended;
  }

  renderTurnTimer() {
    if (!this.engine || this.engine.state.phase !== 'playing' || this.engine.isGameOver()) return null;
    const box = this.el('div', 'turn-timer');
    const label = this.el('div', 'turn-timer-label', this.turnClockLabel());
    label.id = 'turn-timer-label';
    const track = this.el('div', 'turn-timer-track');
    const fill = this.el('div', 'turn-timer-fill');
    fill.id = 'turn-timer-fill';
    const total = this.configuredTurnTimeMs();
    fill.style.width = `${Math.round((total ? this.turnClock.remainingMs / total : 1) * 100)}%`;
    track.append(fill);
    box.append(label, track);
    return box;
  }

  createEndTurnButton(className = 'button primary') {
    const end = this.button('턴 종료', async () => {
      if (this.replaying || this.engine.state.phase !== 'playing' || this.engine.state.active !== 0 || this.engine.isGameOver() || this.pendingTarget) return;
      const actions = this.availableHumanActions();
      if (actions.total > 0 && !this.endTurnWarning) {
        this.endTurnWarning = true;
        this.render();
        return;
      }
      await this.finishHumanTurn();
    }, className);
    if (this.tutorial?.active && !this.tutorialResult && this.tutorial.step?.action === 'endTurn') end.classList.add('tutorial-highlight');
    end.disabled = this.replaying || Boolean(this.tutorialResult) || this.engine.state.phase !== 'playing' || this.engine.state.active !== 0 || this.engine.isGameOver() || this.engine.state.actionLocked || Boolean(this.pendingTarget);
    return end;
  }

  renderBattleMidline({ includeEndTurn = true } = {}) {
    const bar = this.el('div', `battle-midline ${includeEndTurn ? 'with-end-turn' : 'timer-only'}`);
    const timer = this.tutorial?.active ? null : this.renderTurnTimer();
    if (timer) bar.append(timer);
    else bar.append(this.el('div', 'battle-midline-label', this.engine?.state?.active === 0 ? '내 턴' : '상대 턴'));
    if (includeEndTurn) bar.append(this.createEndTurnButton('button primary battle-midline-end-turn'));
    return bar;
  }

  async runBalanceSimulation(gamesPerVariant = 50) {
    if (this.balanceRunning || this.cardAnalyticsRunning || this.projectAnalyticsRunning || (this.engine && !this.engine.isGameOver())) return false;
    const deckA = this.data.decks.find(deck => deck.id === this.gameSetup.playerDeck);
    const deckB = this.data.decks.find(deck => deck.id === this.gameSetup.enemyDeck);
    if (!deckA || !deckB) return false;
    this.balanceRunning = true;
    this.balanceStats = null;
    this.balanceProgress = { completed: 0, total: gamesPerVariant * SECOND_PLAYER_BONUS_VARIANTS.length };
    this.render();
    try {
      const data = deepClone(this.data);
      this.balanceStats = await simulateSecondPlayerBonusExperiments(data, deepClone(deckA), deepClone(deckB), {
        gamesPerVariant,
        seed: 0x17000000,
        onProgress: progress => {
          this.balanceProgress = progress;
          if (progress.completed === progress.total || progress.completed % 10 === 0) this.render();
        },
        yieldEvery: 5,
      });
      return true;
    } catch (error) {
      alert(error.message);
      return false;
    } finally {
      this.balanceRunning = false;
      this.balanceProgress = null;
      this.render();
    }
  }

  renderBalanceStats() {
    if (!this.balanceRunning && !this.balanceStats) return null;
    const panel = this.el('section', 'panel balance-report');
    panel.append(this.el('h3', '', '후공 보상 A/B 자동 대전'));
    if (this.balanceRunning) {
      const done = this.balanceProgress?.completed || 0;
      const total = this.balanceProgress?.total || 0;
      const label = this.balanceProgress?.variantLabel ? ` · ${this.balanceProgress.variantLabel}` : '';
      panel.append(this.el('div', 'notice', `시뮬레이션 진행 중 · ${done}/${total}판${label}`));
      return panel;
    }
    const experiment = this.balanceStats;
    const recommendation = experiment.results.find(row => row.id === experiment.recommendation);
    panel.append(this.el('div', 'notice success', `각 후보 ${experiment.gamesPerVariant}판 · 추천 후보: ${experiment.recommendationLabel || '없음'}${recommendation ? ` · 선공 승률 ${(recommendation.firstWinRate * 100).toFixed(1)}%` : ''}`));
    const rows = this.el('div', 'balance-grid bonus-experiment-grid');
    for (const stats of experiment.results) {
      const firstRate = stats.firstWinRate * 100;
      const className = `balance-row ${stats.id === experiment.recommendation ? 'recommended' : ''}`;
      rows.append(this.el('div', className,
        `${stats.label} · 선공 ${stats.firstWins}승 / 후공 ${stats.secondWins}승 / 무 ${stats.draws} · 선공 승률 ${firstRate.toFixed(1)}% · 50% 편차 ${(stats.balanceDistance * 100).toFixed(1)}%p · 평균 ${stats.averageTurns.toFixed(1)}턴`));
    }
    panel.append(rows, this.el('p', 'muted', '동일한 시드 묶음과 좌석 교대 방식으로 후보를 비교합니다. 추천은 선공 승률이 50%에 가장 가까운 후보이며, 현재 전투 평가 AI를 사용하지만 덱별 장기 계획은 아직 없으므로 최종 규칙 확정 전 인간 플레이테스트가 필요합니다.'));
    return panel;
  }

  async runCardAnalytics(games = 100) {
    if (this.cardAnalyticsRunning || this.balanceRunning || this.projectAnalyticsRunning || (this.engine && !this.engine.isGameOver())) return false;
    const deckA = this.data.decks.find(deck => deck.id === this.gameSetup.playerDeck);
    const deckB = this.data.decks.find(deck => deck.id === this.gameSetup.enemyDeck);
    if (!deckA || !deckB) return false;
    this.cardAnalyticsRunning = true;
    this.cardAnalytics = null;
    this.cardAnalyticsProgress = { completed: 0, total: games };
    this.render();
    try {
      this.cardAnalytics = await simulateCardAnalytics(deepClone(this.data), deepClone(deckA), deepClone(deckB), {
        games,
        seed: 0x20000000,
        secondPlayerBonus: this.secondPlayerBonus,
        onProgress: progress => {
          this.cardAnalyticsProgress = progress;
          if (progress.completed === progress.total || progress.completed % 10 === 0) this.render();
        },
        yieldEvery: 5,
      });
      return true;
    } catch (error) {
      alert(error.message);
      return false;
    } finally {
      this.cardAnalyticsRunning = false;
      this.cardAnalyticsProgress = null;
      this.render();
    }
  }

  downloadCardAnalytics() {
    if (!this.cardAnalytics) return;
    const csv = cardAnalyticsToCsv(this.cardAnalytics);
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `magia-tcg-card-analytics-${this.cardAnalytics.games}games.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  analyticsRate(value) {
    return value === null || value === undefined ? '—' : `${(value * 100).toFixed(1)}%`;
  }

  renderCardAnalytics() {
    if (!this.cardAnalyticsRunning && !this.cardAnalytics) return null;
    const panel = this.el('section', 'panel card-analytics-report');
    panel.append(this.el('h3', '', '카드별 카드 뽑기·사용·승리 기여 통계'));
    if (this.cardAnalyticsRunning) {
      const done = this.cardAnalyticsProgress?.completed || 0;
      const total = this.cardAnalyticsProgress?.total || 0;
      panel.append(this.el('div', 'notice', `카드 통계 계산 중 · ${done}/${total}판`));
      return panel;
    }

    const report = this.cardAnalytics;
    const tools = this.el('div', 'toolbar analytics-tools');
    const sortSelect = this.el('select');
    const sortOptions = [
      ['playImpact', '사용 승률차'], ['drawImpact', '카드 뽑기 승률차'], ['playedGames', '사용 경기 수'],
      ['heroDamage', '영웅 피해'], ['unitDamage', '하수인 피해'], ['healing', '회복'], ['unitsDestroyed', '처치'],
    ];
    for (const [value, label] of sortOptions) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = this.cardAnalyticsSort === value;
      sortSelect.append(option);
    }
    sortSelect.onchange = event => { this.cardAnalyticsSort = event.target.value; this.render(); };
    tools.append(this.labelWrap('정렬', sortSelect), this.button('CSV 저장', () => this.downloadCardAnalytics()));
    panel.append(
      this.el('div', 'notice success', `${report.games}판 · 플레이어 경기 ${report.playerGames}건 · 평균 ${report.averageTurns ?? '—'}턴`),
      tools,
      this.el('p', 'muted', '승률차는 해당 카드가 사용되거나 카드를 뽑은 경기의 승률에서 그 덱의 전체 승률을 뺀 값입니다. 양수라고 해서 카드가 승리의 직접 원인이라는 뜻은 아니며, 표본 30경기 미만은 흐리게 표시됩니다.'),
    );

    const numeric = value => Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
    const rows = [...report.cards]
      .filter(row => row.copies > 0 || row.playCount > 0 || row.normalDrawCount > 0)
      .sort((a, b) => numeric(b[this.cardAnalyticsSort]) - numeric(a[this.cardAnalyticsSort]) || b.playedGames - a.playedGames)
      .slice(0, 40);
    const scroll = this.el('div', 'analytics-table-wrap');
    const table = this.el('table', 'analytics-table');
    const thead = document.createElement('thead');
    const header = document.createElement('tr');
    for (const text of ['덱 / 카드', '덱 승률', '멀리건 유지', '카드를 뽑은 경기', '카드 뽑기 승률차', '사용 경기', '사용 승률', '사용 승률차', '평균 사용 턴', '피해 영웅/하수인', '회복', '상태', '처치']) {
      header.append(this.el('th', '', text));
    }
    thead.append(header);
    const tbody = document.createElement('tbody');
    for (const row of rows) {
      const tr = document.createElement('tr');
      if (!row.sampleReliable) tr.classList.add('low-sample');
      const name = this.el('td', 'analytics-card-name');
      name.append(this.el('strong', '', row.cardName), this.el('small', '', `${row.deckName} · ${row.cardType} · ${row.cost ?? '—'}코스트`));
      tr.append(
        name,
        this.el('td', '', this.analyticsRate(row.baselineWinRate)),
        this.el('td', '', `${this.analyticsRate(row.mulliganKeepRate)} (${row.mulliganKeeps}/${row.mulliganOffers})`),
        this.el('td', '', `${row.normalDrawGames} · ${row.normalDrawCount}회`),
        this.el('td', row.drawImpact > 0 ? 'positive' : row.drawImpact < 0 ? 'negative' : '', row.drawImpact === null ? '—' : `${row.drawImpact >= 0 ? '+' : ''}${(row.drawImpact * 100).toFixed(1)}%p`),
        this.el('td', '', `${row.playedGames} · ${row.playCount}회`),
        this.el('td', '', this.analyticsRate(row.playedWinRate)),
        this.el('td', row.playImpact > 0 ? 'positive' : row.playImpact < 0 ? 'negative' : '', row.playImpact === null ? '—' : `${row.playImpact >= 0 ? '+' : ''}${(row.playImpact * 100).toFixed(1)}%p`),
        this.el('td', '', row.averagePlayTurn ?? '—'),
        this.el('td', '', `${row.heroDamage} / ${row.unitDamage}`),
        this.el('td', '', String(row.healing)),
        this.el('td', '', String(row.statusStacksApplied)),
        this.el('td', '', String(row.unitsDestroyed)),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);
    scroll.append(table);
    panel.append(scroll);
    return panel;
  }


  async runProjectAnalytics(games = 100) {
    if (this.projectAnalyticsRunning || this.cardAnalyticsRunning || this.balanceRunning || (this.engine && !this.engine.isGameOver())) return false;
    const deckA = this.data.decks.find(deck => deck.id === this.gameSetup.playerDeck);
    const deckB = this.data.decks.find(deck => deck.id === this.gameSetup.enemyDeck);
    if (!deckA || !deckB) return false;
    this.projectAnalyticsRunning = true;
    this.projectAnalytics = null;
    this.projectAnalyticsProgress = { completed: 0, total: games };
    this.render();
    try {
      this.projectAnalytics = await simulateProjectAnalytics(deepClone(this.data), deepClone(deckA), deepClone(deckB), {
        games,
        seed: 0x50200000,
        secondPlayerBonus: this.secondPlayerBonus,
        aiDifficulty: 'hard',
        onProgress: progress => {
          this.projectAnalyticsProgress = progress;
          if (progress.completed === progress.total || progress.completed % 10 === 0) this.render();
        },
        yieldEvery: 5,
      });
      return true;
    } catch (error) {
      alert(error.message);
      return false;
    } finally {
      this.projectAnalyticsRunning = false;
      this.projectAnalyticsProgress = null;
      this.render();
    }
  }

  downloadProjectAnalytics() {
    if (!this.projectAnalytics) return;
    const csv = projectAnalyticsToCsv(this.projectAnalytics);
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `magia-tcg-project-analytics-${this.projectAnalytics.games}games.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  renderProjectAnalytics() {
    if (!this.projectAnalyticsRunning && !this.projectAnalytics) return null;
    const panel = this.el('section', 'panel project-analytics-report');
    panel.append(this.el('h3', '', '프로젝트 착수·완료 통계'));
    if (this.projectAnalyticsRunning) {
      const done = this.projectAnalyticsProgress?.completed || 0;
      const total = this.projectAnalyticsProgress?.total || 0;
      panel.append(this.el('div', 'notice', `프로젝트 통계 계산 중 · ${done}/${total}판`));
      return panel;
    }
    const report = this.projectAnalytics;
    const tools = this.el('div', 'toolbar analytics-tools');
    tools.append(this.button('CSV 저장', () => this.downloadProjectAnalytics()));
    panel.append(
      this.el('div', 'notice success', `${report.games}판 · 플레이어 경기 ${report.playerGames}건 · 평균 ${report.averageTurns ?? '—'}턴`),
      tools,
      this.el('p', 'muted', '착수율은 프로젝트를 실제로 손패에서 사용한 경기 비율이고, 착수 후 완료율은 착수한 경기만을 분모로 계산합니다. 완료 경기 승률차는 상관관계이며 프로젝트의 순수한 인과 효과를 뜻하지 않습니다.'),
    );
    const scroll = this.el('div', 'analytics-table-wrap');
    const table = this.el('table', 'analytics-table project-analytics-table');
    const thead = document.createElement('thead');
    const header = document.createElement('tr');
    for (const text of ['덱 / 프로젝트', '덱 승률', '착수율', '착수 후 완료율', '경기당 완료율', '평균 착수 턴', '평균 완료 턴', '완료 소요 턴', '종료 진행률', '완료 경기 승률', '완료 승률차', '선공/후공 완료율']) header.append(this.el('th', '', text));
    thead.append(header);
    const tbody = document.createElement('tbody');
    for (const row of report.projects || []) {
      const tr = document.createElement('tr');
      if (!row.sampleReliable) tr.classList.add('low-sample');
      const name = this.el('td', 'analytics-card-name');
      name.append(this.el('strong', '', row.projectName), this.el('small', '', row.deckName));
      const impact = row.completedWinImpact;
      tr.append(
        name,
        this.el('td', '', this.analyticsRate(row.baselineWinRate)),
        this.el('td', '', `${this.analyticsRate(row.startRate)} (${row.startedGames}/${row.games})`),
        this.el('td', '', `${this.analyticsRate(row.completionWhenStarted)} (${row.completedGames}/${row.startedGames})`),
        this.el('td', '', this.analyticsRate(row.completionPerGame)),
        this.el('td', '', row.averageStartTurn ?? '—'),
        this.el('td', '', row.averageCompletionTurn ?? '—'),
        this.el('td', '', row.averageTurnsFromStart ?? '—'),
        this.el('td', '', this.analyticsRate(row.averageProgressRatio)),
        this.el('td', '', this.analyticsRate(row.completedWinRate)),
        this.el('td', impact > 0 ? 'positive' : impact < 0 ? 'negative' : '', impact === null ? '—' : `${impact >= 0 ? '+' : ''}${(impact * 100).toFixed(1)}%p`),
        this.el('td', '', `${this.analyticsRate(row.firstCompletionRate)} / ${this.analyticsRate(row.secondCompletionRate)}`),
      );
      tbody.append(tr);
    }
    table.append(thead, tbody);
    scroll.append(table);
    panel.append(scroll);
    return panel;
  }

  applyGameMode(modeId, { navigate = false } = {}) {
    const mode = GAME_MODES.find(candidate => candidate.id === modeId) || GAME_MODES[1];
    const selectedEnemy = this.data.decks.find(deck => deck.id === this.gameSetup.enemyDeck);
    if (selectedEnemy?.hellfireOpponent) {
      this.gameSetup.enemyDeck = null;
      this.opponentFaction = null;
      this.opponentSource = 'official';
    }
    this.gameMode = mode.id;
    this.aiDifficulty = mode.difficulty;
    this.turnTimeSeconds = mode.turnTime;
    localStorage.setItem('magia-tcg-game-mode', this.gameMode);
    localStorage.setItem('magia-tcg-ai-difficulty', this.aiDifficulty);
    localStorage.setItem('magia-tcg-turn-time', String(this.turnTimeSeconds));
    this.resetTurnClock();
    if (navigate) this.view = 'game';
    this.renderNav();
    this.render();
    return mode;
  }

  async launchGameMode(modeId) {
    this.applyGameMode(modeId, { navigate: true });
    this.engine = null;
    this.matchIntro = null;
    this.render();
    return true;
  }

  renderDeckSetupSummary(deck, side) {
    const faction = inferDeckFaction(deck) || 'neutral';
    const hero = resolveDeckHero(deck, this.data);
    const card = this.el('article', `deck-setup-summary faction-${faction}`);
    const portraitUrl = this.safeAssetUrl(hero?.portraitUrl || hero?.imageUrl);
    const portrait = this.el('span', `hero-choice-portrait ${portraitUrl ? 'has-art' : ''}`, portraitUrl ? '' : String(hero?.name || '?').slice(0, 1));
    if (portraitUrl) this.applyHeroPortraitFrame(portrait, portraitUrl, hero?.portraitCrop);
    const copy = this.el('div', 'deck-setup-copy');
    copy.append(
      this.el('span', 'matchup-side', side === 'player' ? '내 진영' : '상대 진영'),
      this.el('strong', '', deck?.name || '덱 없음'),
      this.el('small', '', side === 'enemy'
        ? `${FACTION_LABELS[faction] || faction} · ${deck?.hellfireOpponent ? '지옥불 상대' : deck?.official !== true && deck?.systemOpponent !== true ? '사용자 덱 AI' : 'AI 상대'}`
        : `${FACTION_LABELS[faction] || faction}${deck?.starterRecommended ? ' · 초보자 추천' : deck?.official ? ' · 추천 구성' : ' · 내 덱'}`),
      this.el('span', 'hero-choice-power', hero ? `${hero.name} · ${hero.power?.name || '영웅 능력'}` : '영웅 없음'),
      this.el('small', 'hero-choice-text', hero?.power?.text || '덱 편집에서 같은 세력의 영웅을 선택하세요.'),
    );
    const tags = this.el('div', 'deck-setup-tags');
    for (const tag of deck?.archetypeTags || []) tags.append(this.el('span', 'badge', tag));
    if (deck?.difficulty) tags.append(this.el('span', 'badge deck-difficulty-badge', `난이도 ${deck.difficulty}`));
    copy.append(tags);
    if (deck?.playstyle) copy.append(this.el('small', 'deck-playstyle', deck.playstyle));
    const keyCards = this.deckKeyCards(deck, 3);
    if (keyCards.length) {
      const keyRow = this.el('div', 'deck-key-cards');
      keyRow.append(this.el('small', 'deck-key-label', '핵심 카드'));
      for (const keyCard of keyCards) keyRow.append(this.el('span', 'badge', keyCard.name));
      copy.append(keyRow);
    }
    if (side === 'enemy') {
      const matchup = this.matchupRecord(this.gameSetup.playerDeck, deck?.id);
      const warning = this.el('div', 'opponent-tactical-warning');
      const userDeckOpponent = deck?.official !== true && deck?.systemOpponent !== true;
      warning.append(
        this.el('strong', '', `상대 전술 · ${AI_DIFFICULTY_LABELS[deck?.hellfireOpponent ? 'hellfire' : this.aiDifficulty]} AI${userDeckOpponent ? ' · 덱 구성 자동 분석' : ''}`),
        this.el('p', '', this.deckTacticalWarning(deck)),
      );
      copy.append(
        warning,
        this.el('small', 'matchup-record-line', matchup.games ? `이 상대 전적 · ${matchup.games}전 ${matchup.wins}승 ${matchup.losses}패 ${matchup.draws}무` : '이 상대와의 전적이 없습니다.'),
      );
    }
    card.append(portrait, copy);
    return card;
  }

  renderMatchSetup() {
    const section = this.el('section', 'match-setup-shell battle-preparation-shell');
    const heading = this.el('div', 'match-setup-heading panel');
    heading.append(
      this.el('span', 'section-eyebrow', '솔로 대전'),
      this.el('h2', '', '대전 준비'),
      this.el('p', '', '내 덱을 고른 뒤 공식 상대 또는 직접 만든 덱을 AI 상대로 선택하세요.'),
    );
    section.append(heading);

    const preferredDecks = playerDecksForSelection(this.data.decks);
    const sourceA = preferredDecks.find(deck => deck.id === this.gameSetup.playerDeck) || preferredDecks[0] || null;
    if (sourceA && sourceA.id !== this.gameSetup.playerDeck) this.gameSetup.playerDeck = sourceA.id;

    const allEnemyCandidates = this.availableAiOpponentDecks();
    const hellfireCandidates = this.availableHellfireOpponentDecks();
    const userEnemyCandidates = this.userOpponentDecks({ validOnly: false });
    const allSelectableEnemies = [...allEnemyCandidates, ...hellfireCandidates, ...userEnemyCandidates];
    let sourceB = allSelectableEnemies.find(deck => deck.id === this.gameSetup.enemyDeck) || null;
    const userOpponentSelected = Boolean(sourceB && sourceB.official !== true && sourceB.systemOpponent !== true);
    const hellfireSelected = Boolean(sourceB?.hellfireOpponent);
    if (hellfireSelected) {
      this.opponentSource = 'official';
      this.aiDifficulty = 'hellfire';
    } else if (userOpponentSelected) {
      this.opponentSource = 'user';
      this.opponentFaction = null;
    }
    if (!sourceB && this.gameSetup.enemyDeck) this.gameSetup.enemyDeck = null;
    if (this.opponentSource === 'official' && !hellfireSelected && this.opponentFaction && !this.availableAiOpponentDecks(this.opponentFaction).length) {
      this.opponentFaction = null;
      this.gameSetup.enemyDeck = null;
      sourceB = null;
    }

    const steps = this.el('div', 'battle-preparation-steps');

    const playerStep = this.el('section', 'panel preparation-step preparation-player');
    playerStep.append(this.el('span', 'preparation-step-number', '1'), this.el('h3', '', '내 덱'));
    const playerSelect = this.makeDeckSelect(sourceA?.id, value => this.setGameSetupDeck('player', value));
    playerStep.append(this.labelWrap('사용할 덱', playerSelect));
    if (sourceA) playerStep.append(this.renderDeckSetupSummary(sourceA, 'player'));
    const playerTools = this.el('div', 'toolbar compact-toolbar');
    playerTools.append(this.button('덱 조정', () => this.openPlayerDeckForMatchEdit({ source: 'setup', autoStart: false })), this.button('덱과 카드 보기', () => this.openDeckLibrary('my')));
    playerStep.append(playerTools);
    steps.append(playerStep);

    const enemyStep = this.el('section', 'panel preparation-step preparation-opponent');
    const enemyHeading = this.el('div', 'preparation-step-heading');
    const enemyTitle = this.el('div', 'preparation-step-title');
    const enemyStepTitle = hellfireSelected
      ? '지옥불 도전'
      : this.opponentSource === 'user'
        ? '내 덱 상대 선택'
        : this.opponentFaction ? '상대 선택' : '적 세력 선택';
    enemyTitle.append(this.el('span', 'preparation-step-number', '2'), this.el('h3', '', enemyStepTitle));
    const enemyActions = this.el('div', 'toolbar compact-toolbar');
    if (hellfireSelected) {
      enemyActions.append(this.button('일반 상대 선택', () => this.returnToOpponentFactions()));
    } else if (this.opponentSource === 'user') {
      const randomUserOpponent = this.button('내 덱에서 무작위', () => this.chooseRandomUserEnemyDeck());
      randomUserOpponent.disabled = !this.userOpponentDecks().length;
      enemyActions.append(
        this.button('공식 상대 선택', () => this.chooseOfficialOpponents()),
        randomUserOpponent,
      );
    } else if (this.opponentFaction) {
      enemyActions.append(
        this.button('세력 다시 선택', () => this.returnToOpponentFactions()),
        this.button('이 세력에서 무작위', () => this.chooseRandomEnemyDeck(this.opponentFaction)),
      );
    } else {
      enemyActions.append(
        this.button('내 덱으로 상대하기', () => this.chooseUserDeckOpponents()),
        this.button('전체에서 무작위', () => this.chooseRandomEnemyDeck()),
      );
    }
    enemyHeading.append(enemyTitle, enemyActions);
    enemyStep.append(enemyHeading);

    if (hellfireSelected) {
      const hellfireDeck = sourceB;
      const nameParts = officialDeckNameParts(hellfireDeck);
      const hellfireFaction = inferDeckFaction(hellfireDeck) || 'neutral';
      const challenge = this.el('article', `hellfire-selected-card faction-${hellfireFaction}`);
      const title = this.el('span', 'opponent-deck-title');
      title.append(this.el('strong', 'opponent-deck-signature', nameParts.signature));
      if (nameParts.archetype) title.append(this.el('small', 'opponent-deck-archetype', nameParts.archetype));
      challenge.append(
        this.el('span', 'hellfire-mark', '地獄火'),
        title,
        this.el('p', '', hellfireDeck.playstyle || ''),
        this.el('small', '', '규칙 보너스 없음 · 공개 정보만 기억 · 지옥불 전용 덱'),
      );
      enemyStep.append(challenge, this.renderDeckSetupSummary(hellfireDeck, 'enemy'));
    } else if (this.opponentSource === 'user') {
      enemyStep.append(this.el('p', 'opponent-selection-guide', '직접 만든 덱의 현재 저장본을 복사해 AI가 사용합니다. 원본 덱은 대전 중 변경되지 않으며, 같은 덱끼리의 모의전도 가능합니다.'));
      const opponentGrid = this.el('div', 'opponent-deck-grid user-opponent-deck-grid');
      if (!userEnemyCandidates.length) {
        enemyStep.append(this.el('div', 'notice', '사용자 제작 덱이 없습니다. 덱 편집기에서 덱을 만든 뒤 다시 선택하세요.'));
      } else {
        for (const deck of userEnemyCandidates) {
          const faction = inferDeckFaction(deck) || 'neutral';
          const hero = resolveDeckHero(deck, this.data);
          const validation = validateDeck(deck, this.data);
          if (!hero && !validation.includes('선택한 영웅이 존재하지 않습니다.')) validation.push('사용할 수 있는 영웅이 없습니다.');
          const selectable = validation.length === 0 && Boolean(hero);
          const selected = deck.id === this.gameSetup.enemyDeck;
          const card = this.button('', () => this.setGameSetupDeck('enemy', deck.id), `opponent-deck-card user-opponent-card faction-${faction} ${selected ? 'selected' : ''} ${selectable ? '' : 'invalid'}`);
          card.disabled = !selectable;
          card.append(
            this.el('strong', 'opponent-deck-signature', deck.name || '이름 없는 덱'),
            this.el('small', '', `${hero?.name || '영웅 없음'} · ${FACTION_LABELS[faction] || faction}`),
            this.el('span', 'opponent-deck-style', deck.playstyle || this.deckTacticalWarning(deck)),
            this.el('span', 'opponent-deck-meta', selectable ? '덱 구성 자동 분석 AI' : `사용 불가 · ${validation[0] || '덱 오류'}`),
          );
          if (!selectable) card.title = validation.join('\n');
          opponentGrid.append(card);
        }
        enemyStep.append(opponentGrid);
      }
      sourceB = userEnemyCandidates.find(deck => deck.id === this.gameSetup.enemyDeck) || null;
      if (sourceB) {
        const selectedBox = this.el('div', 'selected-opponent-summary');
        const selectedIssues = validateDeck(sourceB, this.data);
        selectedBox.append(
          this.el('strong', '', `선택됨 · ${sourceB.name}`),
          this.el('p', 'muted', selectedIssues.length ? selectedIssues.join(' ') : `${this.deckTacticalWarning(sourceB)} 대전 시작 시 이 저장본을 별도 복사합니다.`),
        );
        enemyStep.append(selectedBox);
        if (!selectedIssues.length && resolveDeckHero(sourceB, this.data)) enemyStep.append(this.renderDeckSetupSummary(sourceB, 'enemy'));
      } else if (userEnemyCandidates.length) {
        enemyStep.append(this.el('div', 'notice', 'AI가 사용할 사용자 덱을 하나 선택하세요.'));
      }
    } else if (!this.opponentFaction) {
      if (hellfireCandidates.length) {
        const hellfireGrid = this.el('div', 'hellfire-challenge-grid');
        for (const hellfire of hellfireCandidates) {
          const hellfireName = officialDeckNameParts(hellfire);
          const faction = inferDeckFaction(hellfire) || 'neutral';
          const hellfireButton = this.button('', () => this.chooseHellfireOpponent(hellfire.id), `hellfire-challenge-card faction-${faction}`);
          const hellfireTitle = this.el('span', 'opponent-deck-title');
          hellfireTitle.append(this.el('strong', 'opponent-deck-signature', hellfireName.signature));
          if (hellfireName.archetype) hellfireTitle.append(this.el('small', 'opponent-deck-archetype', hellfireName.archetype));
          hellfireButton.append(
            this.el('span', 'hellfire-mark', '지옥불 도전'),
            hellfireTitle,
            this.el('small', '', hellfire.playstyle || '공개된 전술을 학습하는 특수 AI'),
          );
          hellfireGrid.append(hellfireButton);
        }
        enemyStep.append(hellfireGrid);
      }
      const factionGrid = this.el('div', 'opponent-faction-grid');
      for (const faction of AI_FACTION_ORDER) {
        const factionDecks = allEnemyCandidates.filter(deck => inferDeckFaction(deck) === faction);
        if (!factionDecks.length) continue;
        const profile = AI_FACTION_PROFILES[faction] || { sigil: '◇', summary: '' };
        const card = this.button('', () => this.chooseOpponentFaction(faction), `opponent-faction-card faction-${faction}`);
        card.append(
          this.el('span', 'opponent-faction-sigil', profile.sigil),
          this.el('strong', '', FACTION_LABELS[faction] || faction),
          this.el('small', '', `${factionDecks.length}명의 상대`),
          this.el('span', 'opponent-faction-style', profile.summary),
        );
        factionGrid.append(card);
      }
      enemyStep.append(
        this.el('p', 'opponent-selection-guide', '먼저 맞설 세력을 선택하면 그 세력의 AI 상대만 표시됩니다.'),
        factionGrid,
      );
    } else {
      const factionProfile = AI_FACTION_PROFILES[this.opponentFaction] || { sigil: '◇', summary: '' };
      const path = this.el('div', `opponent-selection-path faction-${this.opponentFaction}`);
      path.append(
        this.el('span', 'opponent-selection-path-sigil', factionProfile.sigil),
        this.el('strong', '', FACTION_LABELS[this.opponentFaction] || this.opponentFaction),
        this.el('small', '', factionProfile.summary),
      );
      enemyStep.append(path);

      const opponentGrid = this.el('div', 'opponent-deck-grid');
      const candidates = this.availableAiOpponentDecks(this.opponentFaction);
      for (const deck of candidates) {
        const faction = inferDeckFaction(deck) || 'neutral';
        const hero = resolveDeckHero(deck, this.data);
        const selected = deck.id === this.gameSetup.enemyDeck;
        const card = this.button('', () => this.setGameSetupDeck('enemy', deck.id), `opponent-deck-card faction-${faction} ${selected ? 'selected' : ''}`);
        const nameParts = officialDeckNameParts(deck);
        const deckTitle = this.el('span', 'opponent-deck-title');
        deckTitle.append(this.el('strong', 'opponent-deck-signature', nameParts.signature));
        if (nameParts.archetype) deckTitle.append(this.el('small', 'opponent-deck-archetype', nameParts.archetype));
        card.append(
          deckTitle,
          this.el('small', '', hero?.name || '영웅 없음'),
          this.el('span', 'opponent-deck-style', deck.playstyle || this.deckTacticalWarning(deck)),
          this.el('span', 'opponent-deck-meta', `${deck.difficulty || '보통'} 난이도`),
        );
        opponentGrid.append(card);
      }
      enemyStep.append(opponentGrid);
      sourceB = candidates.find(deck => deck.id === this.gameSetup.enemyDeck) || null;
      if (sourceB) {
        const selectedBox = this.el('div', 'selected-opponent-summary');
        selectedBox.append(
          this.el('strong', '', `선택됨 · ${sourceB.name}`),
          this.el('p', 'muted', this.deckTacticalWarning(sourceB)),
        );
        enemyStep.append(selectedBox);
      } else {
        enemyStep.append(this.el('div', 'notice', '이 세력에서 대전할 상대를 하나 선택하세요.'));
      }
    }
    steps.append(enemyStep);

    const difficultyStep = this.el('section', `panel preparation-step preparation-difficulty ${hellfireSelected ? 'hellfire-locked' : ''}`);
    difficultyStep.append(this.el('span', 'preparation-step-number', '3'), this.el('h3', '', '난이도'));
    const difficultyButtons = this.el('div', 'quick-difficulty-buttons');
    if (hellfireSelected) {
      difficultyButtons.append(this.el('span', 'hellfire-difficulty-lock', '지옥불 · 전용 AI 고정'));
    } else {
      for (const mode of GAME_MODES) {
        const button = this.button(`${mode.label} · ${AI_DIFFICULTY_LABELS[mode.difficulty]}`, () => this.applyGameMode(mode.id), this.gameMode === mode.id ? 'button primary' : 'button');
        difficultyButtons.append(button);
      }
    }
    difficultyStep.append(difficultyButtons, this.el('p', 'quick-difficulty-description', AI_DIFFICULTY_DESCRIPTIONS[hellfireSelected ? 'hellfire' : this.aiDifficulty] || 'AI 난이도를 선택하세요.'));
    steps.append(difficultyStep);
    section.append(steps);

    const advanced = this.el('details', 'panel match-advanced-options');
    advanced.open = this.matchSetupAdvanced;
    const advancedSummary = this.el('summary', '', '고급 설정과 리플레이');
    advanced.ontoggle = () => {
      this.matchSetupAdvanced = Boolean(advanced.open);
      localStorage.setItem('magia-tcg-match-advanced', this.matchSetupAdvanced ? '1' : '0');
    };
    advanced.append(advancedSummary);
    const optionGrid = this.el('div', 'quick-option-grid');
    const timer = this.el('select');
    for (const [value, label] of [['0', '시간 제한 없음'], ['45', '45초'], ['75', '75초'], ['120', '120초']]) {
      const option = this.el('option', '', label); option.value = value; option.selected = Number(value) === this.turnTimeSeconds; timer.append(option);
    }
    timer.onchange = event => { this.turnTimeSeconds = Number(event.target.value); this.gameMode = 'custom'; localStorage.setItem('magia-tcg-game-mode', this.gameMode); localStorage.setItem('magia-tcg-turn-time', String(this.turnTimeSeconds)); this.resetTurnClock(); this.render(); };
    const speed = this.el('select');
    for (const [value, label] of [['0.25', '거의 즉시'], ['0.55', '매우 빠름'], ['0.75', '빠름'], ['1', '보통'], ['1.35', '느림']]) {
      const option = this.el('option', '', label); option.value = value; option.selected = Number(value) === this.animationSpeed; speed.append(option);
    }
    speed.onchange = event => { this.animationSpeed = Number(event.target.value); localStorage.setItem('magia-tcg-animation-speed', String(this.animationSpeed)); this.render(); };
    const startingPlayer = this.el('select');
    for (const [value, label] of STARTING_PLAYER_OPTIONS) {
      const option = this.el('option', '', label); option.value = value; option.selected = value === this.startingPlayerPreference; startingPlayer.append(option);
    }
    startingPlayer.onchange = event => { this.startingPlayerPreference = event.target.value; localStorage.setItem('magia-tcg-starting-player', this.startingPlayerPreference); this.render(); };
    const bonus = this.el('div', 'fixed-rule-value', '후공: 시작 패 4장 + 마나 결정');
    optionGrid.append(this.labelWrap('선공 설정', startingPlayer), this.labelWrap('턴 제한', timer), this.labelWrap('연출 속도', speed), this.labelWrap('후공 보상', bonus));
    advanced.append(optionGrid);
    const advancedTools = this.el('div', 'toolbar compact-toolbar');
    advancedTools.append(this.button('리플레이 파일 불러오기', () => this.importReplay()), this.button('음향 설정', () => this.openSettings('game')));
    advanced.append(advancedTools);
    section.append(advanced);

    const playerIssues = sourceA ? validateDeck(sourceA, this.data) : ['내 덱이 없습니다.'];
    const enemyIssues = sourceB
      ? validateDeck(sourceB, this.data)
      : [this.opponentSource === 'user'
        ? 'AI가 사용할 사용자 덱을 선택하세요.'
        : this.opponentFaction ? '상대를 선택하세요.' : '먼저 적 세력 또는 지옥불 도전을 선택하세요.'];
    const ready = Boolean(sourceA && sourceB && resolveDeckHero(sourceA, this.data) && resolveDeckHero(sourceB, this.data) && !playerIssues.length && !enemyIssues.length);
    if (!ready) {
      const issues = this.el('div', 'notice error match-validation');
      issues.append(this.el('strong', '', '대전을 시작할 수 없습니다.'));
      for (const issue of [...playerIssues.map(value => `내 덱: ${value}`), ...enemyIssues.map(value => `상대: ${value}`)]) issues.append(this.el('p', '', issue));
      section.append(issues);
    }

    const tools = this.el('div', 'toolbar match-setup-tools panel battle-start-bar');
    const start = this.button('대전 시작', () => this.startGame(), 'button primary match-start-button');
    start.disabled = !ready;
    tools.append(start, this.button('홈으로', () => this.navigate('home')));
    section.append(tools);
    return section;
  }

  renderMatchIntroOverlay() {
    if (!this.matchIntro) return null;
    const overlay = this.el('section', 'match-intro-overlay');
    const stage = this.el('div', 'match-intro-stage');
    const renderSide = (entry, label) => {
      const side = this.el('article', `match-intro-side faction-${entry.faction || 'neutral'}`);
      const portraitUrl = this.safeAssetUrl(entry.hero?.portraitUrl || entry.hero?.imageUrl);
      const portrait = this.el('div', `match-intro-portrait ${portraitUrl ? 'has-art' : ''}`, portraitUrl ? '' : String(entry.hero?.name || '?').slice(0, 1));
      if (portraitUrl) this.applyHeroPortraitFrame(portrait, portraitUrl, entry.hero?.portraitCrop);
      side.append(
        this.el('span', 'match-intro-label', label),
        this.el('span', `match-intro-order ${entry.order === '선공' ? 'first' : 'second'}`, entry.order || ''),
        portrait,
        this.el('strong', '', entry.hero?.name || '영웅 없음'),
        this.el('small', '', entry.deckName || '덱 없음'),
      );
      return side;
    };
    stage.append(renderSide(this.matchIntro.player, 'PLAYER'), this.el('div', 'match-intro-vs', 'VS'), renderSide(this.matchIntro.enemy, 'RIVAL'));
    overlay.append(stage, this.el('div', 'match-intro-loading', '전장을 전개하는 중…'));
    return overlay;
  }

  renderDeveloperHub() {
    const shell = this.el('section', 'developer-hub');
    const header = this.el('section', 'panel developer-hero');
    header.append(
      this.el('span', 'section-eyebrow', '개발 기능'),
      this.el('h2', '', '제작 도구'),
      this.el('p', 'muted', '일러스트·효과음·배경음악 연결과 카드 효과 검증, 밸런스 분석 도구를 제공합니다.'),
      this.el('div', 'layout-diagnostic', `레이아웃 ${this.layoutProfile?.mode || 'normal'} · ${Math.round(this.layoutProfile?.width || globalThis.innerWidth || 0)}×${Math.round(this.layoutProfile?.height || globalThis.innerHeight || 0)} · UI ${Math.round((this.layoutProfile?.scale || 1) * 100)}%`),
    );
    shell.append(header);
    const grid = this.el('div', 'developer-tool-grid developer-tool-grid-compact');
    const tools = [
      ['art', '일러스트 설정', '카드 이미지 연결, 표시 영역 조절과 프로젝트 파일 저장', '▧'],
      ['sound', '음향 설정', '효과음과 로비·메뉴·대전 상황별 음악 연결 및 팩 백업', '♪'],
      ['test', '테스트 보드', '카드 효과를 지정된 전장에서 직접 실행하고 진단', '⚗'],
    ];
    for (const [view, title, description, icon] of tools) {
      const card = this.el('article', 'panel developer-tool-card');
      card.append(this.el('div', 'developer-tool-icon', icon), this.el('h3', '', title), this.el('p', 'muted', description), this.button('열기', () => this.navigate(view), 'button primary'));
      grid.append(card);
    }
    shell.append(grid);

    const analytics = this.el('section', 'panel developer-analytics-panel');
    analytics.append(this.el('h3', '', '밸런스 분석'));
    const analyticsTools = this.el('div', 'toolbar');
    const balance = this.button(this.balanceRunning ? '실험 계산 중…' : '후공 보상 A/B · 50판씩', () => this.runBalanceSimulation(50));
    balance.disabled = this.balanceRunning || this.cardAnalyticsRunning || this.projectAnalyticsRunning;
    const cardStats = this.button(this.cardAnalyticsRunning ? '카드 통계 계산 중…' : '카드 통계 · 100판', () => this.runCardAnalytics(100));
    cardStats.disabled = this.cardAnalyticsRunning || this.balanceRunning || this.projectAnalyticsRunning;
    const projectStats = this.button(this.projectAnalyticsRunning ? '프로젝트 통계 계산 중…' : '프로젝트 통계 · 100판', () => this.runProjectAnalytics(100));
    projectStats.disabled = this.projectAnalyticsRunning || this.cardAnalyticsRunning || this.balanceRunning;
    analyticsTools.append(balance, cardStats, projectStats);
    analytics.append(analyticsTools, this.el('p', 'muted', '분석 기능은 실제 플레이 기록과 분리되어 실행됩니다.'));
    const balancePanel = this.renderBalanceStats(); if (balancePanel) analytics.append(balancePanel);
    const cardAnalyticsPanel = this.renderCardAnalytics(); if (cardAnalyticsPanel) analytics.append(cardAnalyticsPanel);
    const projectAnalyticsPanel = this.renderProjectAnalytics(); if (projectAnalyticsPanel) analytics.append(projectAnalyticsPanel);
    shell.append(analytics);
    const utility = this.el('section', 'panel developer-utility-links');
    utility.append(this.el('h3', '', '관련 관리'), this.el('p', 'muted', '저장 파일 관리는 설정으로, 규칙 안내와 튜토리얼은 도움말과 훈련으로 이동했습니다.'));
    const links = this.el('div', 'toolbar');
    links.append(this.button('데이터 관리', () => this.openSettings('dev')), this.button('도움말과 훈련', () => this.openHelp('dev')));
    utility.append(links);
    shell.append(utility);
    this.root.append(shell);
  }

  resetLocalUiPreferences() {
    const keys = [
      'magia-tcg-animation-speed',
      'magia-tcg-replay-speed',
      'magia-tcg-turn-time',
      'magia-tcg-ui-scale',
      'magia-tcg-battle-theme',
      'magia-tcg-battle-quick-peek',
      'magia-tcg-battle-quick-peek-delay',
      'magia-tcg-hand-sort',
      'magia-tcg-status-tooltip-delay',
    ];
    for (const key of keys) {
      try { globalThis.localStorage?.removeItem?.(key); } catch {}
    }
    this.animationSpeed = 1;
    this.replayPlaybackRate = 1;
    this.turnTimeSeconds = Number(this.data.settings.turnTimeSeconds ?? 75);
    this.uiScalePreference = 'auto';
    this.battleThemePreference = 'cathedral';
    this.battleQuickPeekEnabled = true;
    this.battleQuickPeekDelay = 250;
    this.handSortPreference = 'arrival';
    this.preferenceRecovery = [];
    this.updateResponsiveLayout();
    return true;
  }

  renderSettings() {
    const shell = this.el('section', 'settings-shell');
    const header = this.el('section', 'panel settings-header');
    header.append(this.el('h2', '', '설정'), this.el('p', 'muted', '프로필, 음향, 화면과 저장 데이터를 한곳에서 관리합니다.'));
    shell.append(header);

    const grid = this.el('div', 'settings-grid');
    const profilePanel = this.el('section', 'panel settings-panel settings-profile-panel');
    const emblem = this.playerEmblem();
    profilePanel.append(this.el('h3', '', '프로필'), this.el('div', 'settings-profile-badge', `${emblem.sigil} ${this.playerName()}`), this.el('p', 'muted', `${emblem.label} 인장 · 이 기기에만 저장됨`));
    const profileTools = this.el('div', 'toolbar compact-toolbar');
    profileTools.append(this.button('프로필 카드', () => this.openAllianceIdentity('settings'), 'button primary'), this.button('닉네임·인장 변경', () => this.openProfileSetup('settings')));
    profilePanel.append(profileTools);

    const audioPanel = this.el('section', 'panel settings-panel');
    audioPanel.append(this.el('h3', '', '음향'));
    const audio = this.renderAudioControls(); audio.open = true; audioPanel.append(audio);

    const playPanel = this.el('section', 'panel settings-panel');
    playPanel.append(this.el('h3', '', '게임과 화면'));
    const animation = this.el('select');
    for (const [value, label] of [['0.25', '즉시'], ['0.55', '매우 빠르게'], ['0.75', '빠르게'], ['1', '보통'], ['1.35', '느리게']]) { const option = this.el('option', '', label); option.value = value; option.selected = Number(value) === this.animationSpeed; animation.append(option); }
    animation.onchange = event => { this.animationSpeed = Number(event.target.value); localStorage.setItem('magia-tcg-animation-speed', String(this.animationSpeed)); this.render(); };
    const uiScale = this.el('select');
    for (const [value, label] of [['auto', '자동'], ['small', '작게'], ['normal', '보통'], ['large', '크게']]) { const option = this.el('option', '', label); option.value = value; option.selected = value === this.uiScalePreference; uiScale.append(option); }
    uiScale.onchange = event => { this.uiScalePreference = event.target.value; localStorage.setItem('magia-tcg-ui-scale', this.uiScalePreference); this.updateResponsiveLayout(); this.render(); };
    const battleTheme = this.el('select');
    for (const theme of BATTLE_THEME_OPTIONS) {
      const option = this.el('option', '', theme.label);
      option.value = theme.id;
      option.selected = theme.id === this.battleThemePreference;
      battleTheme.append(option);
    }
    battleTheme.onchange = event => {
      const value = BATTLE_THEME_IDS.includes(event.target.value) ? event.target.value : 'cathedral';
      this.battleThemePreference = value;
      localStorage.setItem('magia-tcg-battle-theme', value);
      this.render();
    };
    const selectedBattleTheme = BATTLE_THEME_OPTIONS.find(theme => theme.id === this.battleThemePreference) || BATTLE_THEME_OPTIONS[0];
    const battleThemePreview = this.el('div', `battle-theme-preview preview-${selectedBattleTheme.id}`);
    battleThemePreview.append(
      this.el('span', 'battle-theme-preview-label', selectedBattleTheme.label),
      this.el('small', '', selectedBattleTheme.description),
      this.el('em', '', '지옥불 도전에서는 지옥불 테마가 자동 적용됩니다.'),
    );
    const quickPeek = this.el('input');
    quickPeek.type = 'checkbox';
    quickPeek.checked = this.battleQuickPeekEnabled;
    quickPeek.onchange = event => { this.battleQuickPeekEnabled = event.target.checked; localStorage.setItem('magia-tcg-battle-quick-peek', this.battleQuickPeekEnabled ? '1' : '0'); this.clearBattleQuickPeek(); this.render(); };
    const tooltipDelay = this.el('select');
    for (const [value, label] of [['0', '즉시'], ['250', '0.25초'], ['500', '0.5초'], ['800', '0.8초']]) { const option = this.el('option', '', label); option.value = value; option.selected = Number(value) === this.battleQuickPeekDelay; tooltipDelay.append(option); }
    tooltipDelay.onchange = event => { this.battleQuickPeekDelay = Number(event.target.value); localStorage.setItem('magia-tcg-battle-quick-peek-delay', String(this.battleQuickPeekDelay)); this.render(); };
    const handSort = this.el('select');
    for (const optionDefinition of HAND_SORT_OPTIONS) {
      const option = this.el('option', '', optionDefinition.label);
      option.value = optionDefinition.id;
      option.selected = optionDefinition.id === this.handSortPreference;
      handSort.append(option);
    }
    const selectedHandSort = HAND_SORT_OPTIONS.find(option => option.id === this.handSortPreference) || HAND_SORT_OPTIONS[0];
    const handSortNote = this.el('p', 'muted settings-field-note', selectedHandSort.description);
    handSort.onchange = event => {
      const value = HAND_SORT_IDS.includes(event.target.value) ? event.target.value : 'arrival';
      this.handSortPreference = value;
      localStorage.setItem('magia-tcg-hand-sort', value);
      const selected = HAND_SORT_OPTIONS.find(option => option.id === value) || HAND_SORT_OPTIONS[0];
      handSortNote.textContent = selected.description;
      this.clearBattleQuickPeek();
      this.render();
    };
    const timer = this.el('select');
    for (const [value, label] of [['0', '시간 제한 없음'], ['45', '45초'], ['75', '75초'], ['120', '120초']]) { const option = this.el('option', '', label); option.value = value; option.selected = Number(value) === this.turnTimeSeconds; timer.append(option); }
    timer.onchange = event => { this.turnTimeSeconds = Number(event.target.value); localStorage.setItem('magia-tcg-turn-time', String(this.turnTimeSeconds)); this.resetTurnClock(); this.render(); };
    const replaySpeed = this.el('select');
    for (const [value, label] of [['0.5', '0.5×'], ['1', '1×'], ['1.5', '1.5×'], ['2', '2×']]) { const option = this.el('option', '', label); option.value = value; option.selected = Number(value) === this.replayPlaybackRate; replaySpeed.append(option); }
    replaySpeed.onchange = event => { this.replayPlaybackRate = Number(event.target.value); localStorage.setItem('magia-tcg-replay-speed', String(this.replayPlaybackRate)); this.render(); };
    const fullscreen = this.button('전체화면 전환', async () => {
      try {
        if (globalThis.document?.fullscreenElement) await globalThis.document.exitFullscreen?.();
        else await globalThis.document?.documentElement?.requestFullscreen?.();
      } catch (error) {
        if (typeof alert === 'function') alert(`전체화면을 전환하지 못했습니다: ${error?.message || error}`);
      }
    }, 'button');
    const appliedUiScale = (this.layoutProfile?.scale || 1) * uiScaleMultiplier(this.uiScalePreference);
    const diagnostic = this.el('div', 'layout-diagnostic', `현재 레이아웃 · ${this.layoutProfile?.mode || 'normal'} · ${Math.round(this.layoutProfile?.width || globalThis.innerWidth || 0)}×${Math.round(this.layoutProfile?.height || globalThis.innerHeight || 0)} · 적용 배율 ${Math.round(appliedUiScale * 100)}%`);
    playPanel.append(
      this.labelWrap('전투 연출 속도', animation),
      this.labelWrap('UI 크기', uiScale),
      this.labelWrap('전장 테마', battleTheme),
      battleThemePreview,
      this.labelWrap('카드 간단 설명', quickPeek),
      this.labelWrap('카드 간단 설명 지연', tooltipDelay),
      this.labelWrap('패 카드 정렬', handSort),
      handSortNote,
      this.labelWrap('기본 턴 제한', timer),
      this.labelWrap('리플레이 속도', replaySpeed),
      fullscreen,
      diagnostic,
    );
    if (this.preferenceRecovery.length) playPanel.append(this.el('p', 'settings-recovery-note', `복구됨 · ${this.preferenceRecovery.join(' ')}`));

    const dataPanel = this.el('section', 'panel settings-panel settings-data-panel');
    dataPanel.append(this.el('h3', '', '데이터 관리'), this.el('p', 'muted', '사용자 덱과 플레이 설정을 백업하거나 복구합니다. 카드와 영웅 정의는 현재 버전을 사용합니다.'));
    const backup = backupInfo();
    const dataTools = this.el('div', 'settings-action-stack');
    dataTools.append(this.button('저장 파일 내보내기', () => this.downloadUserSave(), 'button primary'), this.button('저장 파일 불러오기', () => this.importUserSaveFile()));
    const restore = this.button('이전 저장 복구', () => { if (!confirm('마지막 정상 백업으로 되돌릴까요? 현재 덱과 설정은 교체됩니다.')) return; try { this.engine = null; this.setData(restoreBackupData(), { persist: false }); } catch (error) { alert(error.message); } });
    restore.disabled = !backup.available;
    dataTools.append(restore);
    dataPanel.append(dataTools, this.el('p', 'muted', backup.available ? `마지막 정상 백업: ${backup.savedAt ? new Date(backup.savedAt).toLocaleString() : '시간 정보 없음'}` : '아직 복구 가능한 이전 저장이 없습니다.'));

    const recordPanel = this.el('section', 'panel settings-panel settings-danger-panel');
    recordPanel.append(this.el('h3', '', '초기화와 위험 구역'), this.el('p', 'muted', `솔로 전적 ${this.soloRecord.total || 0}전 · 사용자 덱은 별도로 보존하거나 초기화할 수 있습니다.`));
    const dangerTools = this.el('div', 'settings-action-stack');
    dangerTools.append(
      this.button('튜토리얼 진행 초기화', () => { if (typeof confirm === 'function' && !confirm('튜토리얼 진행 기록을 초기화하시겠습니까?')) return; this.tutorial.progress = resetTutorialProgress(); this.syncTutorialProfile(this.tutorial.progress); this.render(); }, 'button danger'),
      this.button('솔로 전적 초기화', () => { if (typeof confirm === 'function' && !confirm('저장된 솔로 전적을 모두 초기화하시겠습니까?')) return; this.resetSoloRecord(); }, 'button danger'),
      this.button('사용자 덱과 설정 초기화', () => { if (confirm('사용자 덱과 설정을 기본 상태로 초기화할까요?')) { this.engine = null; this.resetLocalUiPreferences(); this.setData(resetData()); } }, 'button danger'),
    );
    recordPanel.append(dangerTools);

    grid.append(profilePanel, audioPanel, playPanel, dataPanel, recordPanel);
    shell.append(grid);
    const footer = this.el('div', 'toolbar settings-footer');
    footer.append(this.button('타이틀 화면', () => this.navigate('title')), this.button('도움말과 훈련', () => this.openHelp('settings')));
    const returnView = this.settingsReturnView && this.settingsReturnView !== 'settings' ? this.settingsReturnView : 'home';
    footer.append(this.button('돌아가기', () => this.navigate(returnView), 'button primary'));
    shell.append(footer);
    this.root.append(shell);
  }

  openCatalogArtViewer(card, { mode = 'original' } = {}) {
    const cardId = String(card?.id || '');
    const artUrl = this.safeAssetUrl(card?.artUrl || card?.imageUrl);
    if (!cardId || !artUrl) return false;
    this.catalogArtViewer = { cardId, zoom: 1, mode: mode === 'cropped' ? 'cropped' : 'original' };
    this.render();
    return true;
  }

  closeCatalogArtViewer() {
    if (!this.catalogArtViewer) return false;
    this.catalogArtViewer = null;
    this.render();
    return true;
  }

  setCatalogArtZoom(value) {
    if (!this.catalogArtViewer) return false;
    const zoom = Math.min(2.5, Math.max(0.5, Number(value) || 1));
    this.catalogArtViewer = { ...this.catalogArtViewer, zoom: Math.round(zoom * 100) / 100 };
    this.render();
    return true;
  }

  setCatalogArtMode(mode) {
    if (!this.catalogArtViewer) return false;
    const nextMode = mode === 'cropped' ? 'cropped' : 'original';
    if (this.catalogArtViewer.mode === nextMode) return false;
    this.catalogArtViewer = { ...this.catalogArtViewer, mode: nextMode, zoom: 1 };
    this.render();
    return true;
  }

  renderCatalogArtViewer() {
    if (!this.catalogArtViewer) return null;
    const card = this.data.cards.find(candidate => candidate.id === this.catalogArtViewer.cardId);
    const artUrl = this.safeAssetUrl(card?.artUrl || card?.imageUrl);
    if (!card || !artUrl) {
      this.catalogArtViewer = null;
      return null;
    }
    const mode = this.catalogArtViewer.mode === 'cropped' ? 'cropped' : 'original';
    const zoom = Math.min(2.5, Math.max(0.5, Number(this.catalogArtViewer.zoom) || 1));
    const overlay = this.el('section', 'catalog-art-viewer-overlay');
    overlay.setAttribute?.('role', 'dialog');
    overlay.setAttribute?.('aria-modal', 'true');
    overlay.setAttribute?.('aria-label', `${card.name} ${mode === 'cropped' ? '카드 표시 영역' : '원본 일러스트'} 확대`);

    const panel = this.el('div', 'catalog-art-viewer-panel');
    const head = this.el('div', 'catalog-art-viewer-head');
    const heading = this.el('div', 'catalog-art-viewer-heading');
    heading.append(this.el('span', 'section-eyebrow', mode === 'cropped' ? '카드 표시 영역' : '원본 일러스트'), this.el('h2', '', card.name));
    head.append(heading, this.button('닫기', () => this.closeCatalogArtViewer(), 'button catalog-art-viewer-close'));

    const stage = this.el('div', `catalog-art-viewer-stage mode-${mode}`);
    const dimension = this.el('span', 'catalog-art-dimension', '원본 크기 확인 중…');
    const imageProbe = this.el('img');
    imageProbe.src = artUrl;
    imageProbe.alt = '';
    imageProbe.hidden = true;
    imageProbe.onload = () => {
      const width = Number(imageProbe.naturalWidth) || 0;
      const height = Number(imageProbe.naturalHeight) || 0;
      dimension.textContent = width && height ? `${width.toLocaleString()} × ${height.toLocaleString()}px` : '원본 크기 정보 없음';
    };
    imageProbe.onerror = () => { dimension.textContent = '일러스트를 불러오지 못했습니다.'; };

    let visual;
    if (mode === 'cropped') {
      visual = this.el('div', 'catalog-art-viewer-cropped-frame');
      this.applyCardArtFrame(visual, artUrl, card.artCrop);
      visual.style.width = `${Math.round(42 * zoom)}vh`;
      visual.style.height = `${Math.round(63 * zoom)}vh`;
      visual.setAttribute?.('aria-label', `${card.name} 카드 표시 영역`);
    } else {
      visual = this.el('img', 'catalog-art-viewer-image');
      visual.src = artUrl;
      visual.alt = `${card.name} 원본 일러스트`;
      visual.draggable = false;
      visual.style.width = `${Math.round(86 * zoom)}vw`;
      visual.style.height = `${Math.round(72 * zoom)}vh`;
    }
    visual.ondblclick = event => {
      event.preventDefault?.();
      this.setCatalogArtZoom(zoom >= 1.75 ? 1 : 2);
    };
    stage.onwheel = event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault?.();
      this.setCatalogArtZoom(zoom + (Number(event.deltaY) < 0 ? 0.15 : -0.15));
    };
    let drag = null;
    stage.onpointerdown = event => {
      if (event.button !== undefined && event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY, left: stage.scrollLeft || 0, top: stage.scrollTop || 0 };
      stage.classList?.add?.('is-dragging');
      stage.setPointerCapture?.(event.pointerId);
    };
    stage.onpointermove = event => {
      if (!drag) return;
      stage.scrollLeft = drag.left - (event.clientX - drag.x);
      stage.scrollTop = drag.top - (event.clientY - drag.y);
    };
    const stopDrag = event => {
      if (!drag) return;
      drag = null;
      stage.classList?.remove?.('is-dragging');
      stage.releasePointerCapture?.(event?.pointerId);
    };
    stage.onpointerup = stopDrag;
    stage.onpointercancel = stopDrag;
    stage.append(visual, imageProbe);

    const controls = this.el('div', 'catalog-art-viewer-controls');
    const croppedMode = this.button('카드 표시 영역', () => this.setCatalogArtMode('cropped'), `button ${mode === 'cropped' ? 'primary' : ''}`.trim());
    const originalMode = this.button('원본', () => this.setCatalogArtMode('original'), `button ${mode === 'original' ? 'primary' : ''}`.trim());
    const minus = this.button('−', () => this.setCatalogArtZoom(zoom - 0.25), 'button catalog-art-zoom-button');
    minus.setAttribute?.('aria-label', '일러스트 축소');
    minus.disabled = zoom <= 0.5;
    const plus = this.button('+', () => this.setCatalogArtZoom(zoom + 0.25), 'button catalog-art-zoom-button');
    plus.setAttribute?.('aria-label', '일러스트 확대');
    plus.disabled = zoom >= 2.5;
    const reset = this.button('화면 맞춤', () => this.setCatalogArtZoom(1), 'button');
    controls.append(croppedMode, originalMode, minus, this.el('strong', 'catalog-art-zoom-label', `${Math.round(zoom * 100)}%`), plus, reset, dimension);

    const help = mode === 'cropped'
      ? '현재 카드에 적용된 크롭 위치입니다. 마우스 휠로 확대·축소하고, 드래그로 화면을 이동할 수 있습니다.'
      : '크롭을 적용하지 않은 원본 파일입니다. 마우스 휠로 확대·축소하고, 드래그로 화면을 이동할 수 있습니다.';
    panel.append(head, stage, controls, this.el('p', 'catalog-art-viewer-help', `${help} 더블클릭하면 100%와 200%를 전환합니다.`));
    overlay.append(panel);
    overlay.onclick = event => { if (event.target === overlay) this.closeCatalogArtViewer(); };
    return overlay;
  }

  renderCardCatalog({ embedded = false } = {}) {
    const state = this.catalogState;
    state.availability ||= 'collectible';
    const shell = this.el('section', 'catalog-shell');
    if (!embedded) {
      const header = this.el('section', 'panel catalog-header');
      header.append(this.el('h2', '', '카드 도감'), this.el('p', 'muted', '수집 카드와 생성 전용 카드의 일러스트·규칙·참조 관계를 확인합니다.'));
      shell.append(header);
    }

    const filters = this.el('section', 'panel catalog-filters');
    const search = this.el('input');
    search.id = 'card-catalog-search';
    search.placeholder = '이름·ID·효과·키워드·생성 카드명 검색';
    search.value = state.search;
    const makeSelect = (values, selected) => {
      const select = this.el('select');
      for (const [value, label] of values) {
        const option = this.el('option', '', label);
        option.value = value;
        option.selected = value === selected;
        select.append(option);
      }
      return select;
    };
    const availability = makeSelect([['collectible', '수집 가능 카드'], ['token', '생성 전용 카드'], ['all', '전체 카드']], state.availability || 'collectible');
    const faction = makeSelect([['all','모든 세력'], ...FACTION_OPTIONS.filter(([id]) => id !== 'system')], state.faction);
    const type = makeSelect([['all','모든 종류'], ['unit','하수인'], ['spell','주문'], ['equipment','장비'], ['project','프로젝트']], state.type);
    const cost = makeSelect([['all','모든 비용'], ['0-1','0~1'], ['2','2'], ['3','3'], ['4','4'], ['5','5'], ['6','6'], ['7+','7 이상']], state.cost);
    const rarity = makeSelect([['all','모든 희귀도'], ['lead','주역 카드'], ['unique','유일 카드'], ['normal','일반 카드']], state.rarity);
    filters.append(
      this.labelWrap('검색', search),
      this.labelWrap('카드 범위', availability),
      this.labelWrap('세력', faction),
      this.labelWrap('종류', type),
      this.labelWrap('비용', cost),
      this.labelWrap('희귀도', rarity),
    );
    shell.append(filters);

    const workspace = this.el('div', 'catalog-workspace');
    const browser = this.el('section', 'panel catalog-browser');
    const detail = this.el('aside', 'panel catalog-detail');
    workspace.append(browser, detail);
    shell.append(workspace);
    this.root.append(shell);

    const filteredCards = () => this.data.cards.filter(card => {
      const collectible = card.collectible !== false;
      if (state.availability === 'collectible' && !collectible) return false;
      if (state.availability === 'token' && collectible) return false;
      if (state.faction !== 'all' && inferCardFaction(card) !== state.faction) return false;
      if (state.type !== 'all' && card.type !== state.type) return false;
      if (!cardMatchesDeckFilters(card, { cost: state.cost })) return false;
      const unique = isUniqueCard(card);
      const lead = isLeadCard(card);
      if (state.rarity === 'lead' && !lead) return false;
      if (state.rarity === 'unique' && !unique) return false;
      if (state.rarity === 'normal' && unique) return false;
      return cardMatchesSearch(card, state.search, this.cardSearchIndex);
    }).sort((a, b) => inferCardFaction(a).localeCompare(inferCardFaction(b))
      || Number(a.collectible !== false) - Number(b.collectible !== false)
      || Number(a.cost || 0) - Number(b.cost || 0)
      || String(a.name || '').localeCompare(String(b.name || ''), 'ko'));

    const selectReference = referenced => {
      state.selectedCardId = referenced.id;
      if (referenced.collectible === false && state.availability === 'collectible') {
        state.availability = 'all';
        availability.value = 'all';
      }
      renderResults();
    };

    const renderDetail = selected => {
      detail.innerHTML = '';
      if (!selected) {
        detail.append(this.el('h3', '', '카드를 선택하세요'));
        return;
      }
      const bigCard = this.cardElement(selected, { showReferences: false });
      bigCard.classList.add?.('catalog-large-card');
      const originalArtUrl = this.safeAssetUrl(selected.artUrl || selected.imageUrl);
      const bigArt = bigCard.querySelector?.('.card-art');
      if (bigArt && originalArtUrl) {
        bigArt.classList?.add?.('catalog-art-zoomable');
        bigArt.setAttribute?.('role', 'button');
        bigArt.setAttribute?.('tabindex', '0');
        bigArt.setAttribute?.('aria-label', `${selected.name} 원본 일러스트 확대`);
        bigArt.title = '클릭하여 원본 일러스트 확대';
        bigArt.onclick = event => { event.stopPropagation?.(); this.openCatalogArtViewer(selected); };
        bigArt.onkeydown = event => {
          if (!['Enter', ' '].includes(event.key)) return;
          event.preventDefault?.();
          event.stopPropagation?.();
          this.openCatalogArtViewer(selected);
        };
      }
      const factionId = inferCardFaction(selected);
      const decks = this.data.decks.filter(deck => deck.official && deck.retiredOfficial !== true && (Array.isArray(deck.cards)
        ? deck.cards.some(row => row.cardId === selected.id && Number(row.count) > 0)
        : Number(deck.cards?.[selected.id] || 0) > 0));
      detail.append(bigCard);
      const artAction = this.button(originalArtUrl ? '원본 일러스트 확대' : '등록된 원본 일러스트 없음', () => this.openCatalogArtViewer(selected), 'button catalog-art-open-button');
      artAction.disabled = !originalArtUrl;
      detail.append(artAction, this.el('h3', '', selected.name));
      const badges = this.el('div', 'catalog-detail-badges');
      badges.append(
        this.el('span', 'badge', CARD_TYPE_LABELS[selected.type] || selected.type),
        this.el('span', 'badge', FACTION_LABELS[factionId] || factionId),
        this.el('span', 'badge', `${selected.cost || 0}마나`),
        this.el('span', 'badge', isLeadCard(selected) ? '주역' : (selected.tags || []).includes('unique') ? '유일' : '일반'),
        ...(isLeadCard(selected) ? [this.el('span', 'badge warning', `주역 · 덱당 최대 ${this.data.settings.maxLeadCards}장`)] : []),
        this.el('span', `badge ${selected.collectible === false ? 'warning' : 'success'}`, selected.collectible === false ? '생성 전용 · 덱 편입 불가' : '수집 가능'),
      );
      const fullText = this.el('p', 'catalog-full-text');
      fullText.innerHTML = this.formatMechanicText(selected.text || '효과 없음');
      detail.append(badges, fullText);
      const references = this.renderCardReferenceSection(selected, { includeIncoming: true, onSelect: selectReference });
      if (references) detail.append(references);
      const selectedVisibleTags = visibleCardTagLabels(selected.tags);
      if (selectedVisibleTags.length) detail.append(this.el('p', 'muted', `키워드 · ${selectedVisibleTags.join(' · ')}`));
      if (isLeadCard(selected)) detail.append(this.el('div', 'notice warning', `주의: 주역 카드는 유일과 별도로 계산되며, 한 덱에 최대 ${this.data.settings.maxLeadCards}장까지만 넣을 수 있습니다.`));
      detail.append(this.el('h4', '', '포함된 추천 구성'));
      if (selected.collectible === false) detail.append(this.el('p', 'muted', '생성 전용 카드는 덱에 직접 넣을 수 없습니다.'));
      else if (decks.length) {
        const list = this.el('div', 'catalog-deck-list');
        for (const deck of decks) {
          const count = Array.isArray(deck.cards) ? Number(deck.cards.find(row => row.cardId === selected.id)?.count || 0) : Number(deck.cards?.[selected.id] || 0);
          list.append(this.el('span', 'badge', `${deck.name} ×${count}`));
        }
        detail.append(list);
      } else detail.append(this.el('p', 'muted', '추천 구성에는 포함되지 않습니다.'));
    };

    const renderResults = () => {
      const cards = filteredCards();
      if (!cards.some(card => card.id === state.selectedCardId)) state.selectedCardId = cards[0]?.id || null;
      const selected = this.data.cards.find(card => card.id === state.selectedCardId) || cards[0] || null;
      browser.innerHTML = '';
      const title = this.el('div', 'catalog-browser-title');
      title.append(this.el('h3', '', `검색 결과 · ${cards.length}장`), this.el('span', 'muted', state.availability === 'token' ? '생성 전용 카드만 표시' : state.availability === 'all' ? '수집·생성 카드 모두 표시' : '수집 가능 카드만 표시'));
      browser.append(title);
      const cardGrid = this.el('div', 'catalog-card-grid');
      for (const card of cards) {
        const wrapper = this.el('button', `catalog-card-button ${selected?.id === card.id ? 'selected' : ''} ${card.collectible === false ? 'generated-only' : ''}`);
        wrapper.type = 'button';
        const cardNode = this.cardElement(card, { compact: true });
        wrapper.append(cardNode);
        if (card.collectible === false) wrapper.append(this.el('span', 'catalog-generated-badge', '생성 전용'));
        wrapper.onclick = () => { state.selectedCardId = card.id; renderResults(); };
        cardGrid.append(wrapper);
      }
      if (!cards.length) cardGrid.append(this.el('p', 'muted', '조건에 맞는 카드가 없습니다.'));
      browser.append(cardGrid);
      renderDetail(selected);
    };

    let composing = false;
    let searchTimer = null;
    const clearSearchTimer = () => {
      if (!searchTimer) return;
      clearTimeout(searchTimer);
      searchTimer = null;
    };
    const queueSearch = (delay = 120) => {
      clearSearchTimer();
      searchTimer = setTimeout(() => {
        searchTimer = null;
        if (composing) return;
        renderResults();
      }, delay);
    };
    search.oncompositionstart = () => {
      composing = true;
      clearSearchTimer();
    };
    search.oncompositionend = event => {
      composing = false;
      state.search = String(event.currentTarget?.value ?? event.target?.value ?? '').normalize('NFC');
      queueSearch(0);
    };
    search.oninput = event => {
      state.search = String(event.currentTarget?.value ?? event.target?.value ?? '');
      if (composing || event.isComposing || event.inputType === 'insertCompositionText') return;
      queueSearch();
    };
    search.onkeydown = event => {
      if (event.key !== 'Enter' || composing || event.isComposing || event.keyCode === 229) return;
      event.preventDefault?.();
      clearSearchTimer();
      state.search = String(event.currentTarget?.value ?? event.target?.value ?? '').normalize('NFC');
      renderResults();
    };
    availability.onchange = event => { state.availability = event.target.value; renderResults(); };
    faction.onchange = event => { state.faction = event.target.value; renderResults(); };
    type.onchange = event => { state.type = event.target.value; renderResults(); };
    cost.onchange = event => { state.cost = event.target.value; renderResults(); };
    rarity.onchange = event => { state.rarity = event.target.value; renderResults(); };
    renderResults();
  }

  renderLobby() {
    const lobby = this.el('section', 'lobby-shell game-lobby');
    const preferredDecks = playerDecksForSelection(this.data.decks);
    const playerDeck = preferredDecks.find(deck => deck.id === this.gameSetup.playerDeck) || preferredDecks[0];
    const enemyDeck = this.availableAllOpponentDecks().find(deck => deck.id === this.gameSetup.enemyDeck) || null;
    const playerHero = playerDeck ? resolveDeckHero(playerDeck, this.data) : null;
    const enemyHero = enemyDeck ? resolveDeckHero(enemyDeck, this.data) : null;
    const profileMark = this.playerEmblem();

    const hero = this.el('section', 'lobby-hero panel game-lobby-hero');
    const copy = this.el('div', 'lobby-hero-copy');
    copy.append(this.el('span', 'section-eyebrow', `${profileMark.sigil} ${profileMark.label}`), this.el('h2', '', `${this.playerName()}님, 다음 대전을 준비하십시오.`));
    copy.append(this.el('p', '', playerDeck ? `${playerHero?.name || '영웅'}와 「${playerDeck.name}」 덱이 선택되어 있습니다.` : '대전에 사용할 덱을 선택해야 합니다.'));
    const actions = this.el('div', 'toolbar lobby-primary-actions');
    actions.append(this.button('대전 준비', () => this.navigate('game'), 'button primary lobby-main-cta'), this.button('덱 변경', () => this.openDeckLibrary('my')));
    copy.append(actions);
    const emblem = this.el('div', `lobby-emblem profile-${profileMark.id}`, profileMark.sigil); emblem.setAttribute?.('aria-hidden', 'true');
    hero.append(copy, emblem);
    lobby.append(hero);

    const matchup = this.el('section', 'panel lobby-current-match');
    matchup.append(this.el('h3', '', '구성'));
    const row = this.el('div', 'lobby-matchup-row');
    const renderDeck = (deck, label, heroData) => {
      const faction = deck ? (inferDeckFaction(deck) || 'neutral') : 'neutral';
      const slot = this.el('article', `matchup-deck faction-${faction}`);
      slot.append(this.el('span', 'matchup-side', label), this.el('strong', '', deck?.name || '덱 없음'), this.el('small', '', heroData ? `${heroData.name} · ${heroData.power?.name || '영웅 능력'}` : '영웅 없음'));
      return slot;
    };
    row.append(renderDeck(playerDeck, this.playerName(), playerHero), this.el('div', 'matchup-versus', 'VS'), renderDeck(enemyDeck, enemyDeck ? '상대' : '미선택', enemyHero));
    matchup.append(row);
    const matchTools = this.el('div', 'toolbar compact-toolbar');
    matchTools.append(this.button('상대 선택', () => this.navigate('game')), this.button('이 구성으로 시작', () => this.navigate('game'), 'button primary'));
    matchup.append(matchTools);
    lobby.append(matchup);

    const lower = this.el('section', 'lobby-support-grid');
    const recentPanel = this.el('article', 'panel lobby-support-card');
    recentPanel.append(this.el('h3', '', '최근 경기'));
    const recent = this.soloRecord.recent?.[0];
    if (recent) {
      const outcome = recent.outcome === 'win' ? '승리' : recent.outcome === 'loss' ? '패배' : '무승부';
      recentPanel.append(this.el('strong', `recent-outcome ${recent.outcome}`, outcome), this.el('p', 'muted', `${recent.playerDeckName} vs ${recent.enemyDeckName} · ${recent.turn}턴`));
    } else recentPanel.append(this.el('p', 'muted', '아직 기록된 경기가 없습니다.'));
    recentPanel.append(this.el('small', 'muted', `누적 ${this.soloRecord.total || 0}전 · ${this.soloRecord.wins || 0}승 ${this.soloRecord.losses || 0}패`));

    const training = this.el('article', 'panel lobby-support-card');
    const completed = this.tutorial.completedCount;
    training.append(this.el('h3', '', completed >= TUTORIAL_CHAPTERS.length ? '기초 훈련 완료' : '기초 훈련'), this.el('p', 'muted', `${completed}/${TUTORIAL_CHAPTERS.length}장 완료 · 손패, 전투와 승리 계산을 연습합니다.`), this.button(completed ? '훈련 다시 보기' : '훈련 이어하기', () => this.navigate('tutorial')));

    const identityCard = this.el('article', 'panel lobby-support-card alliance-lobby-card');
    identityCard.append(this.el('h3', '', '프로필 카드'), this.el('p', 'muted', '프로필 이미지, 자주 쓰는 카드와 플레이스타일을 꾸며 공유용 이미지로 저장합니다.'), this.button('프로필 카드 편집', () => this.openAllianceIdentity('home'), 'button primary'));

    const guide = this.el('article', 'panel lobby-support-card');
    guide.append(this.el('h3', '', '도움말'), this.el('p', 'muted', '규칙, 키워드와 조작 방법을 확인합니다.'), this.button('도움말 열기', () => this.openHelp('home')));
    lower.append(recentPanel, training, identityCard, guide);
    lobby.append(lower);
    this.root.append(lobby);
  }

  renderBattleZoneStack(index, { enemy = false } = {}) {
    const p = this.engine.player(index);
    const stack = this.el('section', `battle-zone-stack ${enemy ? 'enemy' : 'friendly'}`);
    const deckButton = this.zoneCounterButton({
      label: '덱',
      count: p.deck.length,
      icon: '▤',
      description: index === 0 ? '클릭하여 내 덱에 남은 카드의 종류와 수량을 확인합니다. 카드 순서는 공개하지 않습니다.' : '상대 덱의 남은 장수',
      className: `deck-zone-button ${index === 0 ? 'inspectable' : 'hidden-info'}`,
      onClick: () => this.openDeckInspector(index),
    });
    const graveyard = this.zoneCounterButton({
      label: '무덤',
      count: p.graveyard.length,
      icon: '†',
      description: '파괴되거나 죽은 카드가 놓이는 공개 영역',
      className: 'graveyard-button',
      onClick: () => this.openZoneInspector(index, 'graveyard'),
    });
    const exile = this.zoneCounterButton({
      label: '유폐',
      count: p.exile.length,
      icon: '◌',
      description: '무덤과 분리되어 일반적인 죽음·회수 효과를 피하는 영역',
      className: 'exile',
      onClick: () => this.openZoneInspector(index, 'exile'),
    });
    if (this.pendingTarget?.candidates.some(candidate => candidate.kind === 'card' && candidate.owner === index && candidate.zone === 'graveyard')) graveyard.classList.add('zone-has-targets');
    if (this.pendingTarget?.candidates.some(candidate => candidate.kind === 'card' && candidate.owner === index && candidate.zone === 'exile')) exile.classList.add('zone-has-targets');
    stack.append(deckButton, graveyard, exile);
    return stack;
  }

  effectResolutionStepLabel(step = {}) {
    const labels = {
      chooseOne: '효과 선택', damage: '피해', heal: '회복', repair: '봉합', draw: '카드 뽑기',
      buff: '능력치 강화', stat: '능력치 변경', applyStatus: '상태 부여', summon: '하수인 소환',
      revive: '하수인 소생', reviveEngineerHearts: '엔지니어 하트 소생', moveCard: '카드 이동',
      moveTarget: '대상 이동', exile: '유폐', returnExiled: '유폐 카드 회수', destroy: '파괴',
      destroyEquipment: '장비 파괴', equip: '장비 장착', createCard: '카드 생성', searchCard: '카드 탐색',
      discoverCard: '카드 발견', gainMana: '마나 획득', connect: '연결 형성', disconnect: '연결 해제',
      directionalBlessing: '방향 축복', forcedPlayFromHand: '강제 출전', randomEffect: '무작위 효과',
      engineerHeartUnitedStar: '선택한 무대 효과', engineerHeartCodeCycle: '손패 순환',
      buffAllByEngineerHeartCount: '합동 강화', temporaryExileFacingEngineerHearts: '맞은편 유폐',
      branchByTargetKind: '대상별 효과', consumeHandFuelForDamage: '연료 비례 피해',
    };
    let label = labels[step.type] || '효과 처리';
    if (step.type === 'damage' && Number.isFinite(step.amount)) label += ` ${step.amount}`;
    else if (step.type === 'heal' && Number.isFinite(step.amount)) label += ` ${step.amount}`;
    else if (step.type === 'buff' && (Number.isFinite(step.attack) || Number.isFinite(step.health))) {
      label += ` +${Number(step.attack || 0)}/+${Number(step.health || 0)}`;
    } else if (step.type === 'summon' && step.cardId) {
      label += ` · ${this.engine?.card(step.cardId)?.name || this.data.cards.find(card => card.id === step.cardId)?.name || '하수인'}`;
    }
    if (step.conditional) label = `조건부 · ${label}`;
    return label;
  }

  renderEffectResolutionQueue() {
    const resolution = this.effectResolution;
    const steps = Array.isArray(resolution?.steps) ? resolution.steps : [];
    if (!resolution?.id || steps.length < 2) return null;
    const currentIndex = Math.max(0, Math.min(steps.length - 1, Number(resolution.currentIndex) || 0));
    const panel = this.el('section', 'effect-resolution-queue');
    panel.setAttribute?.('aria-live', 'polite');
    panel.setAttribute?.('aria-label', `${resolution.sourceCardName || '카드'} 효과 처리 ${currentIndex + 1}/${steps.length}`);
    const meta = this.el('div', 'effect-resolution-meta');
    meta.append(
      this.el('strong', 'effect-resolution-source', resolution.sourceCardName || '연쇄 효과'),
      this.el('span', 'effect-resolution-counter', `${currentIndex + 1}/${steps.length}`),
    );
    panel.append(meta);

    const progress = this.el('div', 'effect-resolution-progress');
    steps.forEach((step, index) => {
      const dot = this.el('span', `effect-resolution-dot ${index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'upcoming'}`);
      dot.setAttribute?.('aria-hidden', 'true');
      progress.append(dot);
    });
    panel.append(progress);

    const start = Math.max(0, Math.min(currentIndex - 1, steps.length - 3));
    const visibleSteps = steps.slice(start, start + 3);
    const list = this.el('div', 'effect-resolution-list');
    visibleSteps.forEach((step, offset) => {
      const index = start + offset;
      const state = index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'upcoming';
      const row = this.el('div', `effect-resolution-row ${state}`);
      row.append(
        this.el('span', 'effect-resolution-step-index', state === 'done' ? '✓' : String(index + 1)),
        this.el('span', 'effect-resolution-step-label', this.effectResolutionStepLabel(step)),
      );
      list.append(row);
    });
    panel.append(list);
    return panel;
  }

  renderBattleLogDock() {
    const dock = this.el('section', 'battle-log-dock');
    const effectQueue = this.renderEffectResolutionQueue();
    if (effectQueue) dock.classList.add('showing-effect-resolution');
    const logHead = this.el('div', 'battle-log-heading');
    logHead.append(this.el('h3', 'battle-log-title', effectQueue ? '효과 처리' : '최근 전투 기록'));
    if (effectQueue) logHead.append(this.el('span', 'battle-log-meta effect-resolution-head-meta', '처리 순서'));
    else if (this.tutorial?.active) logHead.append(this.el('span', 'battle-log-meta', `훈련 제${this.tutorial.chapter?.number || 1}장`));
    logHead.append(this.button('전체', () => this.openCombatLog(), 'button battle-log-open'));
    dock.append(logHead);
    if (effectQueue) {
      dock.append(effectQueue);
      return dock;
    }
    if (this.heroSpeech?.text) {
      const message = this.el('div', 'battle-hero-message');
      message.append(this.el('strong', '', this.engine.player(this.heroSpeech.owner)?.hero?.name || '영웅'), this.el('span', '', this.heroSpeech.text));
      dock.append(message);
    }
    const replayControls = this.renderReplayControls();
    if (replayControls) dock.append(replayControls);
    const log = this.el('div', 'log battle-log-compact');
    log.setAttribute?.('aria-label', '최근 전투 기록');
    const recentStructured = Array.isArray(this.combatHistory) ? this.combatHistory.slice(-3).reverse() : [];
    if (recentStructured.length) {
      for (const entry of recentStructured) {
        const sourceCard = entry.cardId ? this.data.cards.find(card => card.id === entry.cardId) : null;
        const row = this.button('', event => {
          event?.stopPropagation?.();
          if (sourceCard) {
            this.selectCardForInspection(sourceCard, { zone: 'combatLog', anchorX: event?.clientX, anchorY: event?.clientY });
          } else this.openCombatLog();
        }, `battle-log-card-row ${sourceCard ? 'has-card-preview' : ''} ${this.battleLogEntryClass(entry.label || entry.type)}`);
        row.append(
          this.el('span', 'battle-log-row-turn', `T${entry.turn}`),
          this.el('span', 'battle-log-row-copy', entry.label || entry.type),
          sourceCard ? this.el('span', 'battle-log-row-open', '확대') : this.el('span', 'battle-log-row-open', '전체'),
        );
        if (sourceCard) this.attachBattleQuickPeek(row, sourceCard, { owner: entry.owner, zone: 'combatLog', cost: entry.paidMana ?? sourceCard.cost });
        log.append(row);
      }
    } else {
      const grouped = [];
      for (const row of this.engine.state.log.slice(0, 8)) {
        const last = grouped[grouped.length - 1];
        if (last && last.text === row) last.count += 1;
        else grouped.push({ text: row, count: 1 });
        if (grouped.length >= 3) break;
      }
      for (const row of grouped) {
        const label = row.count > 1 ? `${row.text} ×${row.count}` : row.text;
        const item = this.button(label, () => this.openCombatLog(), `battle-log-text-row ${this.battleLogEntryClass(row.text)}`);
        log.append(item);
      }
    }
    dock.append(log);
    return dock;
  }

  renderBattleFieldMana() {
    if (!this.engine) return null;
    const player = this.engine.player(0);
    const refreshing = this.presentation?.type === 'turnStart' && Number(this.presentation.owner) === 0;
    const panel = this.el('section', `battle-field-mana ${refreshing ? 'turn-refresh' : ''}`);
    panel.setAttribute?.('aria-label', `남은 마나 ${player.mana}/${player.maxMana}`);
    const copy = this.el('div', 'battle-field-mana-copy');
    copy.append(
      this.el('span', 'battle-field-mana-label', '남은 마나'),
      this.el('strong', 'battle-field-mana-value', `${player.mana}/${player.maxMana}`),
    );
    panel.append(copy, this.renderManaGems(player, false));
    return panel;
  }

  renderBattleCommandRail(statusText, resetMatch) {
    const rail = this.el('aside', 'panel battle-command-rail battle-floating-controls');
    const tools = this.el('div', 'battle-command-tools');
    tools.append(this.el('span', 'battle-mode-chip', statusText));
    const infoToggle = this.button(this.battleSidebarOpen ? '정보 닫기' : '카드 정보', () => {
      this.battleSidebarOpen = !this.battleSidebarOpen;
      this.render();
    }, 'button battle-info-toggle battle-utility-button');
    infoToggle.setAttribute?.('aria-expanded', String(Boolean(this.battleSidebarOpen)));
    tools.append(infoToggle);
    if (!this.engine.isGameOver() && !this.replaying) {
      const leave = this.button(this.tutorial?.active ? '훈련 나가기' : '새 대전', resetMatch, 'button battle-utility-button');
      leave.disabled = Boolean(this.pendingTarget) || Boolean(this.engine?.state.actionLocked);
      tools.append(leave);
    }
    if (!this.engine.isGameOver() && !this.tutorial?.active && !this.replaying) {
      const surrender = this.button('항복', () => { this.surrenderPrompt = !this.surrenderPrompt; this.render(); }, 'button danger battle-utility-button');
      surrender.disabled = this.engine.state.actionLocked || Boolean(this.pendingTarget);
      tools.append(surrender);
    }
    rail.append(tools);

    const enemyStack = this.renderBattleZoneStack(1, { enemy: true });
    rail.append(enemyStack);

    const turnControl = this.el('section', `battle-turn-control ${this.engine.state.active === 0 ? 'human-turn' : 'enemy-turn'}`);
    const flow = this.currentBattleActionFlow();
    const actionState = flow?.label
      || (this.engine.state.active === 0 ? '행동 가능' : '상대 턴');
    turnControl.append(
      this.el('span', 'battle-turn-owner', this.engine.state.active === 0 ? '내 턴' : '상대 턴'),
      this.el('span', 'battle-action-state', actionState),
      this.createEndTurnButton('button primary battle-command-end-turn'),
    );
    rail.append(turnControl);

    rail.classList.add('no-decision');

    const playerStack = this.renderBattleZoneStack(0, { enemy: false });
    rail.append(playerStack);

    return rail;
  }

  renderGame() {
    const battleTheme = this.activeBattleTheme();
    const wrap = this.el('section', `grid quick-match-shell ${this.engine ? `battle-theme-${battleTheme}` : ''} ${this.engine && this.engine.state?.phase !== 'mulligan' ? 'battle-shell-v081' : 'battle-preparation-view'}`.trim());
    if (this.engine) wrap.dataset.battleTheme = battleTheme;
    if (!this.engine) {
      wrap.append(this.renderMatchSetup());
      this.root.append(wrap);
      return;
    }

    const statusText = this.tutorial?.active
      ? `훈련 · 제${this.tutorial.chapter?.number || 1}장`
      : this.replaying
      ? (this.replaySession?.paused ? '리플레이 일시정지' : '리플레이 재생')
      : this.engine.state.phase === 'mulligan' ? '시작 패 교체'
        : this.engine.isGameOver() ? '대전 종료' : `AI · ${AI_DIFFICULTY_LABELS[this.aiDifficulty]}`;
    const resetMatch = () => {
      if (this.tutorial?.active) return this.exitTutorial('tutorial');
      this.engine = null;
      this.matchIntro = null;
      this.playPreview = null;
      this.resetBattleActionFlow();
      this.activeActionSource = null;
      this.summonPlacement = null;
      this.cardInspector = null;
      this.heroPowerInspector = null;
      this.heroInspector = null;
      this.deckInspector = null;
      this.resetCombatHistory();
      this.mulliganSelection.clear();
      this.surrenderPrompt = false;
      this.endTurnWarning = false;
      this.render();
    };

    if (this.engine.state.phase === 'mulligan') {
      const setup = this.el('div', 'panel toolbar battle-top-tools mulligan-tools');
      setup.append(this.el('span', 'notice battle-status', statusText));
      const leave = this.button(this.tutorial?.active ? '훈련 나가기' : '새 대전 설정', resetMatch);
      leave.disabled = this.replaying || Boolean(this.pendingTarget) || Boolean(this.engine?.state.actionLocked);
      setup.append(leave, this.renderAudioControls());
      wrap.append(setup, this.renderMulliganScreen());
      this.root.append(wrap);
      return;
    }

    const layout = this.el('div', `game-layout battle-layout-v081 battle-layered-shell battle-stage-canvas ${this.battleSidebarOpen ? 'sidebar-open' : ''}`);
    layout.dataset.actionProtocolVersion = String(ACTION_PROTOCOL_VERSION);
    const playerArenaFaction = this.playerFaction(0);
    const enemyArenaFaction = this.playerFaction(1);
    const presentationTier = this.presentation?.impactTier || (this.presentation?.type === 'attack' ? attackImpactTier(this.presentation?.attackPower) : this.presentation?.type === 'damage' ? damageImpactTier(this.presentation?.amount, this.presentation?.preventedReason) : 'normal');

    this.clearStaleBattleInspection();
    const hasBattleInspection = Boolean(this.cardInspector || this.heroPowerInspector || this.heroInspector);
    layout.classList.add(hasBattleInspection ? 'has-inspection' : 'no-inspection');
    const battleLogOverlay = this.el('aside', 'battle-log-floating battle-layer-panel');
    battleLogOverlay.append(this.renderBattleLogDock());
    const inspectionOverlay = hasBattleInspection ? this.el('aside', 'battle-card-inspection-overlay battle-layer-panel') : null;
    if (inspectionOverlay) {
      const anchor = this.battleInspectionAnchor || { xRatio: .5, yRatio: .72 };
      inspectionOverlay.dataset.openSide = anchor.xRatio < .5 ? 'right' : 'left';
      inspectionOverlay.dataset.openVertical = anchor.yRatio < .5 ? 'bottom' : 'top';
      inspectionOverlay.classList.add('inspection-floating');
      inspectionOverlay.append(this.renderBattleCardReference());
    }

    const centerStage = this.el('main', `battle-center-stage faction-${this.playerFaction(this.engine.state.active)} arena-player-${playerArenaFaction} arena-enemy-${enemyArenaFaction} ${this.engine.state.active === 0 ? 'human-turn' : 'enemy-turn'}`);
    centerStage.dataset.playerFaction = playerArenaFaction;
    centerStage.dataset.enemyFaction = enemyArenaFaction;
    centerStage.dataset.aiDifficulty = this.aiDifficulty;
    centerStage.dataset.battleTheme = battleTheme;
    const currentActionFlow = this.currentBattleActionFlow();
    centerStage.dataset.actionStage = currentActionFlow?.stage || 'idle';
    centerStage.dataset.actionKind = currentActionFlow?.kind || 'none';

    const enemyHeader = this.el('section', 'battle-enemy-header');
    enemyHeader.append(this.renderPlayerHead(1, true));
    centerStage.append(enemyHeader);

    const presentationFinisher = Boolean((this.presentation?.type === 'damage' && this.presentation?.lethal && this.presentation?.targetKind === 'hero') || (this.presentation?.type === 'attack' && this.presentation?.expectedLethal && this.presentation?.targetKind === 'hero'));
    const boardPanel = this.el('div', `panel board battle-center-board faction-${this.playerFaction(this.engine.state.active)} arena-player-${playerArenaFaction} arena-enemy-${enemyArenaFaction} ${this.engine.state.active === 0 ? 'human-turn' : 'enemy-turn'} presentation-${this.presentation?.presentationPace || 'neutral'} presentation-type-${this.presentation?.type || 'none'} presentation-tier-${presentationTier} ${this.presentation?.lethal ? 'presentation-lethal' : ''} ${presentationFinisher ? 'presentation-finisher' : ''}`);
    boardPanel.dataset.playerFaction = playerArenaFaction;
    boardPanel.dataset.enemyFaction = enemyArenaFaction;
    boardPanel.dataset.aiDifficulty = this.aiDifficulty;
    boardPanel.dataset.battleTheme = battleTheme;
    boardPanel.style.position = 'relative';
    this.enableBattleDrop(boardPanel, { kind: 'field', owner: 0 });
    boardPanel.onclick = event => {
      if (!isBattlefieldBackgroundClick(event.target)) return;
      const cancelled = this.cancelInteractionSelection({ render: false });
      const hadInspection = Boolean(this.cardInspector || this.heroPowerInspector || this.heroInspector);
      if (this.cardInspector) { this.cardInspector = null; this.battleInspectionAnchor = null; }
      if (this.heroPowerInspector) this.heroPowerInspector = null;
      if (this.heroInspector) this.heroInspector = null;
      this.logFocus = null;
      if (cancelled || hadInspection) this.render();
    };
    boardPanel.oncontextmenu = event => {
      if (!this.hasCancelableInteraction()) return;
      event.preventDefault?.();
      this.cancelInteractionSelection();
    };
    if (this.replaying) {
      const replayStateLabel = this.replaySession?.completed ? '리플레이 완료' : this.replaySession?.paused ? '리플레이 일시정지' : '리플레이 재생 중';
      boardPanel.append(this.el('div', 'replay-banner', `${replayStateLabel} · 행동 ${this.replaySession?.actionIndex || 0}/${this.replaySession?.replay?.actions?.length || 0} · 시드 ${this.engine.seed}`));
    }
    const enemyBattleZone = this.renderPlayerZone(1, true, { showHead: false, showHand: false, showDecision: false });
    const playerBattleZone = this.renderPlayerZone(0, false, { showHead: false, showHand: false, showDecision: false });
    const fieldMana = this.renderBattleFieldMana();
    if (fieldMana) playerBattleZone.append(fieldMana);
    boardPanel.append(enemyBattleZone);
    boardPanel.append(this.renderBattleMidline({ includeEndTurn: false }));
    boardPanel.append(playerBattleZone);
    const fieldInteractionLayer = this.renderBattleFieldInteractionLayer();
    if (fieldInteractionLayer) boardPanel.append(fieldInteractionLayer);
    centerStage.append(boardPanel);

    const playerFooter = this.el('section', 'battle-player-footer layered-player-footer');
    const playerHeroDock = this.el('div', 'battle-player-hero-dock battle-layer-panel');
    playerHeroDock.append(this.renderPlayerHead(0, false));
    const handDock = this.el('div', 'battle-hand-dock battle-layer-panel');
    handDock.append(this.renderPlayerHand(0));
    playerFooter.append(playerHeroDock, handDock);
    centerStage.append(playerFooter);

    const connectionOverlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    connectionOverlay.setAttribute('class', 'connection-overlay battle-stage-connections');
    connectionOverlay.setAttribute('aria-hidden', 'true');
    centerStage.append(connectionOverlay);

    const presentationBanner = this.renderPresentationBanner();
    if (presentationBanner) boardPanel.append(presentationBanner);
    const presentationFx = this.renderPresentationFx();
    if (presentationFx) boardPanel.append(presentationFx);

    const resultOverlay = this.tutorial?.active ? this.renderTutorialCompletionOverlay() : this.renderResultOverlay();
    if (resultOverlay) centerStage.append(resultOverlay);
    const matchIntroOverlay = this.renderMatchIntroOverlay();
    if (matchIntroOverlay) centerStage.append(matchIntroOverlay);
    const zoneInspector = this.renderZoneInspector();
    if (zoneInspector) centerStage.append(zoneInspector);
    const deckInspector = this.renderDeckInspector();
    if (deckInspector) centerStage.append(deckInspector);

    const commandRail = this.renderBattleCommandRail(statusText, resetMatch);
    const battleRailMenuToggle = this.renderBattleTopbarToggle();
    if (battleRailMenuToggle) {
      battleRailMenuToggle.classList.add('battle-rail-menu-toggle');
      commandRail.prepend(battleRailMenuToggle);
    }
    const scrim = this.el('button', 'battle-sidebar-scrim');
    scrim.setAttribute?.('aria-label', '카드 정보 닫기');
    scrim.onclick = () => {
      this.battleSidebarOpen = false;
      this.cardInspector = null;
      this.heroPowerInspector = null;
      this.heroInspector = null;
      this.render();
    };

    layout.append(centerStage, battleLogOverlay, commandRail);
    if (inspectionOverlay) layout.append(inspectionOverlay);
    layout.append(scrim);
    wrap.append(layout);
    this.root.append(wrap);
    requestAnimationFrame(() => {
      this.drawConnectionLines(centerStage, connectionOverlay);
      if (fieldInteractionLayer) this.positionBattleFieldInteractionLayer(centerStage, boardPanel, fieldInteractionLayer);
      if (presentationFx) this.positionPresentationFx(boardPanel, presentationFx, this.presentation);
    });
  }

  positionBattleInspectionOverlay(layout, centerStage, overlay) {
    if (!layout?.isConnected || !centerStage?.isConnected || !overlay?.isConnected) return false;
    const layoutRect = layout.getBoundingClientRect();
    const stageRect = centerStage.getBoundingClientRect();
    const overlayRect = overlay.getBoundingClientRect();
    const anchor = this.battleInspectionAnchor || { xRatio: .5, yRatio: .72 };
    const gap = 10;
    const width = Math.min(overlayRect.width || 500, Math.max(320, stageRect.width - gap * 2));
    const height = Math.min(overlayRect.height || 520, Math.max(240, stageRect.height - gap * 2));
    const openRight = anchor.xRatio < .5;
    const openBottom = anchor.yRatio < .5;
    let left = openRight ? stageRect.right - layoutRect.left - width - gap : stageRect.left - layoutRect.left + gap;
    let top = openBottom ? stageRect.bottom - layoutRect.top - height - gap : stageRect.top - layoutRect.top + gap;
    left = Math.max(gap, Math.min(layoutRect.width - width - gap, left));
    top = Math.max(gap, Math.min(layoutRect.height - height - gap, top));
    overlay.style.left = `${Math.round(left)}px`;
    overlay.style.top = `${Math.round(top)}px`;
    overlay.style.right = 'auto';
    overlay.style.bottom = 'auto';
    overlay.style.maxHeight = `${Math.max(240, Math.floor(stageRect.height - gap * 2))}px`;
    return true;
  }

  renderTutorialGuidePanel() {
    if (!this.tutorial?.active || !this.tutorial.chapter) return null;
    const chapter = this.tutorial.chapter;
    const step = this.tutorial.step;
    const panel = this.el('section', `tutorial-guide-panel ${this.tutorialResult ? 'chapter-complete' : ''}`);
    const head = this.el('div', 'tutorial-guide-head');
    head.append(
      this.el('span', 'tutorial-guide-chapter', `제${chapter.number}장 · ${chapter.title}`),
      this.el('span', 'tutorial-guide-progress', this.tutorialResult ? '완료' : `${Math.min(chapter.steps.length, this.tutorial.stepIndex + 1)} / ${chapter.steps.length}`),
    );
    panel.append(head);
    if (this.tutorialResult) {
      panel.append(this.el('strong', 'tutorial-guide-title', '훈련 목표를 달성했습니다.'), this.el('p', 'muted', '다음 장으로 이동하거나 훈련 목록으로 돌아가세요.'));
    } else if (step) {
      panel.append(this.el('strong', 'tutorial-guide-title', step.title), this.el('p', 'tutorial-guide-copy', step.text));
      if (this.tutorial.notice) panel.append(this.el('p', 'tutorial-guide-notice', this.tutorial.notice));
      const hint = this.button('힌트', () => {
        this.tutorial.notice = step.target === 'enemy-hero' ? '공격 가능한 아군을 선택한 다음 상대 영웅을 누르세요.'
          : step.target === 'friendly-unit' ? '카드를 선택해 사용한 뒤 아군 하수인 하나를 대상으로 지정하세요.'
            : '금빛 테두리로 강조된 카드나 조작 버튼을 확인하세요.';
        this.render();
      });
      const restart = this.button('현재 장면 다시 시작', () => this.restartTutorialChapter());
      const tools = this.el('div', 'toolbar tutorial-guide-tools');
      tools.append(hint, restart);
      panel.append(tools);
    }
    return panel;
  }

  renderTutorialCompletionOverlay() {
    if (!this.tutorial?.active || !this.tutorialResult) return null;
    const chapter = this.tutorial.chapter;
    const overlay = this.el('section', 'tutorial-completion-overlay');
    const card = this.el('div', 'tutorial-completion-card');
    card.append(
      this.el('span', 'lobby-kicker', 'TRAINING COMPLETE'),
      this.el('div', 'tutorial-completion-sigil', '✓'),
      this.el('h2', '', `제${chapter?.number || ''}장 완료`),
      this.el('p', '', chapter?.title || '기초 훈련'),
    );
    const tools = this.el('div', 'toolbar tutorial-completion-tools');
    if (this.tutorialResult.nextChapterId) tools.append(this.button('다음 장 시작', () => this.startTutorialChapter(this.tutorialResult.nextChapterId), 'button primary'));
    else tools.append(this.button('홈으로', () => this.exitTutorial('home'), 'button primary'));
    tools.append(this.button('훈련 목록', () => this.exitTutorial('tutorial')));
    card.append(tools);
    overlay.append(card);
    return overlay;
  }



  resetBattleActionFlow({ keepAnchor = false } = {}) {
    this.actionFlow = null;
    this.actionFlowSteps = [];
    this.actionFlowSourceKey = null;
    if (!keepAnchor) this.actionAnchorSnapshot = null;
  }

  actionStepFromRequest(request, stage = 'awaiting-choice', choice = null) {
    if (!request) return null;
    return {
      id: request.id || `step-${this.actionFlowSteps.length + 1}`,
      kind: request.kind || 'choose-target',
      label: request.label || actionStageLabel(request.kind),
      stage,
      choiceId: choice?.id || null,
      choiceLabel: choice?.label || null,
    };
  }

  beginActionRequest(request) {
    if (!request) return null;
    const sourceKey = request.sourceKey || actionSourceKey(request.source);
    const continuing = Boolean(this.actionFlowSourceKey && this.actionFlowSourceKey === sourceKey && (this.activeActionSource || this.actionFlowSteps.length));
    if (!continuing) this.actionFlowSteps = [];
    this.actionFlowSourceKey = sourceKey;
    const step = this.actionStepFromRequest(request, 'awaiting-choice');
    const existing = this.actionFlowSteps.findIndex(item => item.id === step.id);
    if (existing >= 0) this.actionFlowSteps[existing] = step;
    else this.actionFlowSteps.push(step);
    this.actionFlow = createActionFlow({
      id: request.id,
      stage: 'awaiting-choice',
      request,
      steps: this.actionFlowSteps,
      anchor: this.actionAnchorSnapshot,
    });
    return this.actionFlow;
  }

  resolveActionRequestStep(request, choice = null) {
    if (!request) return null;
    const index = this.actionFlowSteps.findIndex(item => item.id === request.id);
    const step = this.actionStepFromRequest(request, 'resolved', choice);
    if (index >= 0) this.actionFlowSteps[index] = step;
    else this.actionFlowSteps.push(step);
    this.actionFlow = createActionFlow({
      id: request.id,
      stage: 'resolving',
      request,
      steps: this.actionFlowSteps,
      anchor: this.actionAnchorSnapshot,
    });
    return this.actionFlow;
  }

  captureBattleActionAnchor(source = null) {
    if (!this.root?.querySelector) return null;
    const board = this.root.querySelector('.battle-center-board');
    if (!board?.getBoundingClientRect) return null;
    const normalizedSource = source?.source || source || null;
    const instanceId = normalizedSource?.instanceId || null;
    let node = null;
    if (instanceId) {
      const wanted = String(instanceId);
      node = [...this.root.querySelectorAll('[data-hand-instance-id]')].find(item => item.dataset?.handInstanceId === wanted)
        || [...this.root.querySelectorAll('[data-instance-id]')].find(item => item.dataset?.instanceId === wanted)
        || null;
    }
    if (!node && (normalizedSource?.kind === 'heroPower' || normalizedSource?.kind === 'hero-power')) {
      node = this.root.querySelector('.battle-player-footer .hero-power-button.active, .battle-player-footer .hero-power-button.action-ready, .battle-player-footer .hero-power-button');
    }
    if (!node?.getBoundingClientRect) return null;
    const boardRect = board.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    if (!(boardRect.width > 0)) return null;
    const centerX = rect.left + rect.width / 2;
    const xRatio = Math.max(0, Math.min(1, (centerX - boardRect.left) / boardRect.width));
    this.actionAnchorSnapshot = {
      xRatio,
      side: xRatio < .5 ? 'left' : 'right',
      sourceKey: actionSourceKey(normalizedSource),
    };
    return this.actionAnchorSnapshot;
  }

  renderActionFlowTrail(action = null) {
    const steps = this.actionFlowSteps || [];
    if (steps.length < 2) return null;
    const trail = this.el('div', `action-flow-trail action-flow-count-${steps.length}`);
    const visibleSteps = steps.length > 3 ? steps.slice(-2) : steps;
    if (steps.length > 3) {
      const resolvedCount = Math.max(0, steps.slice(0, -2).filter(step => step.stage === 'resolved').length);
      const summary = this.el('span', 'action-flow-summary');
      summary.append(
        this.el('span', 'action-flow-number', String(resolvedCount)),
        this.el('span', 'action-flow-label', `이전 ${steps.length - 2}단계 완료`),
      );
      trail.append(summary, this.el('span', 'action-flow-separator', '›'));
    }
    visibleSteps.forEach((step, index) => {
      const absoluteIndex = steps.length - visibleSteps.length + index;
      const item = this.el('span', `action-flow-step ${step.stage}`);
      item.append(this.el('span', 'action-flow-number', String(absoluteIndex + 1)), this.el('span', 'action-flow-label', step.choiceLabel || step.label));
      trail.append(item);
      if (index < visibleSteps.length - 1) trail.append(this.el('span', 'action-flow-separator', '›'));
    });
    return trail;
  }

  handleEngineActionState(state) {
    if (!state) return false;
    if (state.stage === 'awaiting-choice' && state.request) {
      this.beginActionRequest(state.request);
      return true;
    }
    if (state.stage === 'choice-resolved' && state.request) {
      if (!state.choice && !this.pendingTarget) {
        this.resetBattleActionFlow();
        return true;
      }
      this.resolveActionRequestStep(state.request, state.choice || null);
      return true;
    }
    if (state.stage === 'action-complete' && !this.pendingTarget) {
      this.resetBattleActionFlow();
      return true;
    }
    return false;
  }

  currentBattleActionFlow() {
    if (this.pendingTarget?.action) return createActionFlow({
      id: this.pendingTarget.action.id,
      stage: 'awaiting-choice',
      request: this.pendingTarget.action,
      steps: this.actionFlowSteps,
      anchor: this.actionAnchorSnapshot,
    });
    if (this.summonPlacement) return createActionFlow({
      id: `placement-${this.summonPlacement.instanceId}`,
      stage: 'choose-slot',
      source: { kind: 'card', instanceId: this.summonPlacement.instanceId, owner: 0 },
      request: { kind: 'choose-slot', label: actionStageLabel('choose-slot') },
      steps: this.actionFlowSteps,
      anchor: this.actionAnchorSnapshot,
    });
    if (this.playPreview) return createActionFlow({
      id: `preview-${this.playPreview.instanceId || this.playPreview.kind}`,
      stage: 'selected',
      source: this.playPreview,
      request: { kind: 'confirm', label: '사용 확인' },
      steps: this.actionFlowSteps,
      anchor: this.actionAnchorSnapshot,
    });
    if (this.engine?.state?.selectedAttacker) return createActionFlow({
      id: `attack-${this.engine.state.selectedAttacker}`,
      stage: 'choose-target',
      source: { kind: 'unit', instanceId: this.engine.state.selectedAttacker, owner: 0 },
      request: { kind: 'choose-board-target', label: '공격 대상' },
      steps: this.actionFlowSteps,
      anchor: this.actionAnchorSnapshot,
    });
    return this.actionFlow;
  }


  battleInteractionAnchorNode(centerStage) {
    if (!centerStage?.querySelector) return null;
    const pendingSourceId = this.pendingTarget?.action?.source?.instanceId
      || this.actionFlow?.source?.instanceId
      || this.pendingTarget?.metadata?.source?.instanceId
      || this.pendingTarget?.metadata?.choiceContext?.source?.instanceId
      || null;
    const sourceId = pendingSourceId
      || this.activeActionSource?.instanceId
      || this.summonPlacement?.instanceId
      || this.playPreview?.instanceId
      || this.engine?.state?.selectedAttacker
      || null;
    if (sourceId) {
      const wanted = String(sourceId);
      const handNode = [...centerStage.querySelectorAll('[data-hand-instance-id]')]
        .find(node => node.dataset?.handInstanceId === wanted);
      if (handNode) return handNode;
      const boardNode = [...centerStage.querySelectorAll('[data-instance-id]')]
        .find(node => node.dataset?.instanceId === wanted);
      if (boardNode) return boardNode;
    }
    if (this.activeActionSource?.kind === 'heroPower' || this.playPreview?.kind === 'heroPower') {
      return centerStage.querySelector('.battle-player-footer .hero-power-button.active, .battle-player-footer .hero-power-button.action-ready');
    }
    return null;
  }

  positionBattleFieldInteractionLayer(centerStage, boardPanel, layer) {
    if (!centerStage?.isConnected || !boardPanel?.isConnected || !layer?.isConnected) return false;
    const boardRect = boardPanel.getBoundingClientRect();
    const anchor = this.battleInteractionAnchorNode(centerStage);
    let anchorX = boardRect.width / 2;
    if (anchor?.getBoundingClientRect) {
      const rect = anchor.getBoundingClientRect();
      anchorX = rect.left + rect.width / 2 - boardRect.left;
      const ratio = boardRect.width > 0 ? Math.max(0, Math.min(1, anchorX / boardRect.width)) : .5;
      this.actionAnchorSnapshot = {
        xRatio: ratio,
        side: ratio < .5 ? 'left' : 'right',
        sourceKey: this.actionFlowSourceKey || this.actionAnchorSnapshot?.sourceKey || null,
      };
      layer.classList.add('has-context-anchor');
      layer.classList.add(ratio < .5 ? 'anchor-left' : 'anchor-right');
    } else if (this.actionAnchorSnapshot && Number.isFinite(Number(this.actionAnchorSnapshot.xRatio))) {
      const ratio = Math.max(0, Math.min(1, Number(this.actionAnchorSnapshot.xRatio)));
      anchorX = boardRect.width * ratio;
      layer.classList.add('has-context-anchor', 'uses-saved-anchor', ratio < .5 ? 'anchor-left' : 'anchor-right');
    }
    const promptHalf = Math.min(290, Math.max(190, boardRect.width * .24));
    const clamped = Math.max(promptHalf + 12, Math.min(boardRect.width - promptHalf - 12, anchorX));
    layer.style.setProperty('--field-context-x', `${Math.round(clamped)}px`);
    return true;
  }

  shouldRenderFieldTargetPrompt() {
    const pending = this.pendingTarget;
    if (!pending) return false;
    return true;
  }

  renderBattleFieldInteractionLayer() {
    const pending = this.pendingTarget;
    const summonPlacement = this.summonPlacement;
    const selectedAttacker = this.findSelectedAttacker?.();
    const hasCombatPreview = Boolean(selectedAttacker);
    const showPrompt = this.shouldRenderFieldTargetPrompt();
    const showPlacement = Boolean(summonPlacement);
    if (!showPrompt && !showPlacement && !hasCombatPreview) return null;

    const layer = this.el('div', 'battle-field-interaction-layer');
    if (showPrompt) {
      const prompt = this.renderTargetPrompt();
      if (prompt) {
        prompt.classList.add('field-target-prompt');
        const action = pending?.action || null;
        const layout = action?.layout || 'context-list';
        if (layout === 'board-banner') prompt.classList.add('field-target-banner');
        else prompt.classList.add('field-choice-prompt');
        prompt.classList.add(`field-action-layout-${layout}`);
        if (action?.kind) prompt.dataset.actionKind = action.kind;
        layer.append(prompt);
      }
    }
    if (showPlacement) {
      const placement = this.renderSummonPlacementPrompt();
      if (placement) {
        placement.classList.add('field-summon-prompt');
        layer.append(placement);
      }
    }
    if (hasCombatPreview) {
      const preview = this.renderCombatPreview();
      if (preview) {
        preview.classList.add('field-combat-preview');
        layer.append(preview);
      }
    }
    return layer.children?.length ? layer : null;
  }

  renderBattleDecisionRail({ sidebar = false } = {}) {
    const rail = this.el('section', `battle-decision-rail battle-decision-dock ${sidebar ? 'sidebar-decision' : 'board-decision'}`);
    const heading = this.el('div', 'battle-decision-heading');
    heading.append(this.el('span', 'battle-decision-kicker', 'ACTION'), this.el('h3', '', '전투 조작'));
    rail.append(heading);

    const content = this.el('div', 'battle-decision-content');
    const panels = [
      this.renderTutorialGuidePanel(),
      this.renderEndTurnWarning(),
    ].filter(Boolean);
    rail.classList.add(panels.length ? 'has-content' : 'is-idle');
    const pendingAction = this.pendingTarget?.action || null;
    if (pendingAction?.layout === 'board-banner') rail.classList.add('board-targeting');
    for (const panel of panels) content.append(panel);

    if (this.surrenderPrompt && !this.engine.isGameOver() && !this.tutorial?.active) {
      const confirmBox = this.el('div', 'surrender-confirm');
      confirmBox.append(this.el('strong', '', '정말 항복하시겠습니까?'));
      const confirmTools = this.el('div', 'toolbar');
      confirmTools.append(
        this.button('항복하고 대전 종료', () => this.confirmSurrender(), 'button danger'),
        this.button('계속 플레이', () => { this.surrenderPrompt = false; this.render(); }),
      );
      confirmBox.append(confirmTools);
      content.append(confirmBox);
      rail.classList.remove('is-idle');
      rail.classList.add('has-content');
    }

    if (!content.children?.length) return null;
    rail.append(content);

    const controls = this.el('div', 'battle-decision-controls');
    const needsGlobalCancel = Boolean(this.pendingTarget || this.summonPlacement || this.engine?.state?.selectedAttacker);
    if (needsGlobalCancel) controls.append(this.button('취소', () => this.cancelInteractionSelection(), 'button danger battle-cancel-any'));
    if (controls.children?.length) rail.append(controls);
    return rail;
  }

  drawConnectionLines(boardPanel, overlay) {
    if (!this.engine || !boardPanel?.isConnected || !overlay?.isConnected) return;
    overlay.innerHTML = '';
    const panelRect = boardPanel.getBoundingClientRect();
    overlay.setAttribute('viewBox', `0 0 ${Math.max(1, panelRect.width)} ${Math.max(1, panelRect.height)}`);
    const rendered = new Set();
    for (const player of this.engine.state.players) {
      for (const unit of player.board.filter(Boolean)) {
        for (const linkedId of unit.links || []) {
          const linked = this.engine.findBoardUnit(linkedId);
          if (!linked) continue;
          const key = [unit.instanceId, linked.instanceId].sort().join('::');
          if (rendered.has(key)) continue;
          rendered.add(key);
          const first = boardPanel.querySelector(`[data-instance-id="${unit.instanceId}"]`);
          const second = boardPanel.querySelector(`[data-instance-id="${linked.instanceId}"]`);
          if (!first || !second) continue;
          const firstRect = first.getBoundingClientRect();
          const secondRect = second.getBoundingClientRect();
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('x1', String(firstRect.left + firstRect.width / 2 - panelRect.left));
          line.setAttribute('y1', String(firstRect.top + firstRect.height / 2 - panelRect.top));
          line.setAttribute('x2', String(secondRect.left + secondRect.width / 2 - panelRect.left));
          line.setAttribute('y2', String(secondRect.top + secondRect.height / 2 - panelRect.top));
          line.setAttribute('class', unit.owner === linked.owner ? 'friendly-link' : 'duel-link');
          overlay.append(line);
        }
      }
    }
    const selected = this.findSelectedAttacker();
    if (selected) {
      const sourceNode = boardPanel.querySelector(`[data-instance-id="${selected.instanceId}"]`);
      if (sourceNode) {
        const sourceRect = sourceNode.getBoundingClientRect();
        for (const target of this.engine.legalAttackTargets(selected)) {
          const targetNode = target.kind === 'hero'
            ? boardPanel.querySelector(`[data-target-id="${target.id}"]`)
            : boardPanel.querySelector(`[data-instance-id="${target.id}"]`);
          if (!targetNode) continue;
          const targetRect = targetNode.getBoundingClientRect();
          const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          line.setAttribute('x1', String(sourceRect.left + sourceRect.width / 2 - panelRect.left));
          line.setAttribute('y1', String(sourceRect.top + sourceRect.height / 2 - panelRect.top));
          line.setAttribute('x2', String(targetRect.left + targetRect.width / 2 - panelRect.left));
          line.setAttribute('y2', String(targetRect.top + targetRect.height / 2 - panelRect.top));
          line.setAttribute('class', 'attack-vector');
          overlay.append(line);
        }
      }
    }
  }

  makeDeckSelect(value, handler) {
    const select = this.el('select', 'deck-selection-control');
    for (const deck of playerDecksForSelection(this.data.decks)) {
      const hero = resolveDeckHero(deck, this.data);
      const faction = FACTION_LABELS[inferDeckFaction(deck)] || inferDeckFaction(deck);
      const suffix = deck.starterRecommended ? ' · 초보자 추천' : '';
      const heroLabel = hero && !deck.official ? ` · ${hero.name}` : '';
      const option = this.el('option', '', `${deck.name} · ${faction}${heroLabel}${suffix}`);
      option.value = deck.id;
      option.selected = deck.id === value;
      select.append(option);
    }
    select.onchange = e => handler(e.target.value);
    return select;
  }

  labelWrap(text, control) { const l = this.el('label', '', text); l.append(control); return l; }

  async startGame({ startingPlayerOverride = null } = {}) {
    if (this.tutorial?.active) this.tutorial.stop();
    if (this.replaying || this.pendingTarget || this.engine?.state.actionLocked) return;
    this.playPreview = null;
    this.resetBattleActionFlow();
    this.activeActionSource = null;
    this.summonPlacement = null;
    this.cardInspector = null;
    this.heroPowerInspector = null;
    this.heroInspector = null;
    this.deckInspector = null;
    this.preselectedTargetIds = [];
    this.dragPayload = null;
    this.zoneInspector = null;
    this.mulliganSelection.clear();
    this.surrenderPrompt = false;
    this.endTurnWarning = false;
    this.resetCombatHistory();
    this.lastRecordedMatchSeed = null;
    this.replayNotice = null;
    this.replaySaveDecisionSeed = null;
    this.replaySavedSeed = null;
    const sourceA = playerDecksForSelection(this.data.decks).find(d => d.id === this.gameSetup.playerDeck);
    const sourceB = [...aiOpponentDecksForSelection(this.data.decks), ...hellfireOpponentDecksForSelection(this.data.decks), ...userAiOpponentDecksForSelection(this.data.decks)]
      .find(d => d.id === this.gameSetup.enemyDeck);
    if (!sourceA || !sourceB) return alert('덱을 선택하세요.');
    const playerIssues = validateDeck(sourceA, this.data);
    const enemyIssues = validateDeck(sourceB, this.data);
    if (playerIssues.length || enemyIssues.length) {
      const messages = [
        ...playerIssues.map(issue => `내 덱: ${issue}`),
        ...enemyIssues.map(issue => `상대 덱: ${issue}`),
      ];
      return alert(`대전을 시작할 수 없습니다.\n${messages.join('\n')}`);
    }
    const a = deepClone(sourceA);
    const b = deepClone(sourceB);
    a.heroId = resolveDeckHero(sourceA, this.data)?.id;
    b.heroId = resolveDeckHero(sourceB, this.data)?.id;
    b.aiSnapshot = true;
    b.sourceDeckId = sourceB.id;
    const playerHero = this.data.heroes.find(hero => hero.id === a.heroId);
    const enemyHero = this.data.heroes.find(hero => hero.id === b.heroId);
    if (!playerHero || !enemyHero) return alert('덱에 저장된 영웅 정보를 확인하세요.');
    try {
      const matchData = deepClone(this.data);
      matchData.settings.secondPlayerBonus = 'manaToken';
      const startingPlayer = this.resolveStartingPlayer(startingPlayerOverride);
      this.lastStartingPlayer = startingPlayer;
      this.matchIntro = {
        player: { deckName: a.name, hero: deepClone(playerHero), faction: inferDeckFaction(a) || 'neutral', order: startingPlayer === 0 ? '선공' : '후공' },
        enemy: { deckName: b.name, hero: deepClone(enemyHero), faction: inferDeckFaction(b) || 'neutral', order: startingPlayer === 1 ? '선공' : '후공' },
      };
      if (this.matchIntroTimer) clearTimeout(this.matchIntroTimer);
      this.engine = new GameEngine(matchData, a, b, {
        onChange: () => this.render(),
        requestAction: request => this.requestAction(request),
        requestTarget: (candidates, message, metadata) => this.requestTarget(candidates, message, metadata),
        onActionState: state => this.handleEngineActionState(state),
        present: event => this.present(event),
        aiDifficulty: sourceB.hellfireOpponent ? 'hellfire' : this.aiDifficulty,
        startingPlayer,
      });
      this.engine.player(0).name = this.playerName();
      const userDeckOpponent = sourceB.official !== true && sourceB.systemOpponent !== true;
      this.engine.player(1).name = sourceB.hellfireOpponent ? '추기경 아브라함' : userDeckOpponent ? '모의 상대 AI' : '상대 AI';
      this.engine.refreshReplayInitialFrame();
      this.audio?.playSfx('versus');
      this.render();
      const introTimer = setTimeout(() => {
        if (this.matchIntro) {
          this.matchIntro = null;
          this.render();
        }
      }, Math.max(700, Math.round(1250 * this.animationSpeed)));
      introTimer?.unref?.();
      this.matchIntroTimer = introTimer;
      await this.engine.start({ manualMulligan: true });
      this.resetTurnClock();
      this.render();
    } catch (error) {
      this.matchIntro = null;
      alert(error.message);
    }
  }

  replayActionCount() {
    return this.engine?.recordActions
      ? this.engine.actionLog.length
      : (this.lastReplay?.actions?.length || 0);
  }

  currentReplayRecord() {
    let replay = null;
    if (this.engine?.recordActions) {
      try { replay = this.engine.exportReplay(); } catch { return null; }
    } else if (this.lastReplay) replay = deepClone(this.lastReplay);
    if (replay) replay.playerProfile = { nickname: this.playerName(), emblem: this.profile?.emblem || 'neutral' };
    return replay;
  }

  validateReplayRecord(replay) {
    if (!replay || replay.format !== 'magia-tcg-replay') throw new Error('재생할 리플레이 기록이 없습니다.');
    if (!Array.isArray(replay.actions) || !replay.actions.length) throw new Error('리플레이에 기록된 행동이 없습니다.');
    if (replay.actions[0]?.type !== 'start') throw new Error('리플레이의 경기 시작 기록이 손상되었습니다.');
    GameEngine.fromReplay(this.data, replay, { onChange: () => {}, present: async () => {}, requestTarget: async () => null });
    return true;
  }

  downloadReplay({ markDecision = true } = {}) {
    try {
      const replay = this.currentReplayRecord();
      if (!replay) return false;
      this.validateReplayRecord(replay);
      const blob = new Blob([JSON.stringify(replay)], { type: 'application/x-magia-tcg-replay+json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `magia-tcg-replay-${replay.seed}.magiareplay`;
      a.click();
      URL.revokeObjectURL(a.href);
      if (markDecision) {
        const seedKey = String(replay.seed || this.engine?.seed || '');
        this.replaySaveDecisionSeed = seedKey;
        this.replaySavedSeed = seedKey;
        this.replayNotice = '리플레이를 저장했습니다.';
        this.render();
      }
      return true;
    } catch (error) {
      alert(`리플레이를 저장하지 못했습니다. ${error.message}`);
      return false;
    }
  }

  dismissReplaySavePrompt() {
    const seedKey = String(this.engine?.seed || '');
    this.replaySaveDecisionSeed = seedKey;
    this.replaySavedSeed = null;
    this.replayNotice = '이번 대전의 리플레이는 저장하지 않았습니다.';
    this.render();
    return true;
  }

  createReplayEngine(replay, { silent = false } = {}) {
    return GameEngine.fromReplay(this.data, replay, {
      onChange: silent ? () => {} : () => this.render(),
      present: silent ? async () => {} : event => this.present(event),
      requestTarget: async () => null,
    });
  }

  replayActionLabel(action, index) {
    const payload = action?.payload || {};
    const labels = {
      start: '경기 시작', mulligan: '멀리건', playCard: '카드 사용', heroPower: '영웅 능력',
      attack: '공격', endTurn: '턴 종료', surrender: '항복',
    };
    let detail = '';
    if (action?.type === 'playCard') detail = payload.cardName ? ` · ${payload.cardName}` : payload.instanceId ? ` · ${payload.instanceId}` : '';
    if (action?.type === 'heroPower' && payload.powerName) detail = ` · ${payload.powerName}`;
    if (action?.type === 'attack') detail = ` · ${payload.attackerName || payload.attackerId || '?'} → ${payload.targetLabel || payload.targetId || '?'}`;
    if (action?.type === 'mulligan') detail = ` · ${payload.playerIndex === 0 ? '플레이어' : '상대'}`;
    if (action?.type === 'endTurn' && payload.reason === 'timeout') detail = ' · 시간 초과';
    return `${index + 1}. ${labels[action?.type] || action?.type || '행동'}${detail}`;
  }

  renderReplayControls() {
    const session = this.replaySession;
    if (!this.replaying || !session) return null;
    const replay = session.replay;
    const total = replay.actions?.length || 0;
    const panel = this.el('section', 'replay-controls');
    panel.append(this.el('h3', '', '리플레이 탐색'));
    panel.append(this.el('div', 'notice replay-progress', `행동 ${session.actionIndex} / ${total} · 현재 턴 ${this.engine?.state.turn || 0}`));
    if (GameEngine.isRecordedResultReplay(replay)) {
      const frameCount = (replay.actions || []).reduce((sum, action) => sum + (action.resultFrames?.length || 0) + 1, 1);
      panel.append(this.el('div', 'notice replay-rules recorded-results', `기록 재생 · 장면 ${frameCount}개 · 당시 결과를 그대로 재생합니다.`));
    } else if (replay.rulesSnapshot) {
      const sizeKb = Math.max(1, Math.round((replay.rulesSnapshot.byteLength || JSON.stringify(replay.rulesSnapshot).length) / 1024));
      panel.append(this.el('div', 'notice replay-rules', `구형 명령 재생 · 내장 규칙 ${replay.rulesSnapshot.cards?.length || 0}장 · ${sizeKb}KB · 규칙 지문 ${String(replay.rulesSnapshot.fingerprint || '').slice(0, 8)}`));
    } else {
      panel.append(this.el('div', 'notice replay-rules legacy', '구버전 리플레이 · 현재 카드 데이터 필요'));
    }

    const slider = this.el('input', 'replay-slider');
    slider.type = 'range';
    slider.min = '0';
    slider.max = String(total);
    slider.step = '1';
    slider.value = String(session.actionIndex);
    slider.disabled = session.running;
    slider.onchange = event => this.seekReplayTo(Number(event.target.value));
    panel.append(slider);

    const tools = this.el('div', 'toolbar replay-tools');
    const first = this.button('⏮', () => this.seekReplayTo(0));
    const previous = this.button('◀', () => this.stepReplayBackward());
    const toggle = this.button(session.paused ? '▶ 재생' : '⏸ 일시정지', () => session.paused ? this.resumeReplay() : this.pauseReplay(), 'button primary');
    const next = this.button('▶|', () => this.stepReplayForward());
    const last = this.button('⏭', () => this.seekReplayTo(total));
    first.disabled = previous.disabled = next.disabled = last.disabled = session.running;
    toggle.disabled = session.actionIndex >= total;
    tools.append(first, previous, toggle, next, last);

    const speed = this.el('select');
    for (const [value, label] of [['0.5','0.5×'], ['1','1×'], ['2','2×'], ['4','4×']]) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = Number(value) === this.replayPlaybackRate;
      speed.append(option);
    }
    speed.onchange = event => {
      this.replayPlaybackRate = Number(event.target.value) || 1;
      localStorage.setItem('magia-tcg-replay-speed', String(this.replayPlaybackRate));
      this.render();
    };
    tools.append(this.labelWrap('배속', speed));
    tools.append(this.button('리플레이 종료', () => this.exitReplay(), 'button danger'));
    panel.append(tools);

    const list = this.el('div', 'replay-action-list');
    (replay.actions || []).forEach((action, index) => {
      const actionIndex = index + 1;
      const marker = (replay.snapshots || []).some(snapshot => snapshot.actionIndex === actionIndex) ? ' ◆' : '';
      const button = this.button(`${this.replayActionLabel(action, index)}${marker}`, () => this.seekReplayTo(actionIndex), `replay-action ${session.actionIndex === actionIndex ? 'current' : ''}`);
      button.disabled = session.running;
      list.append(button);
    });
    panel.append(list);
    return panel;
  }

  async playReplayRecord(replay, { returnToCurrentMatch = false } = {}) {
    if (this.replaying || this.replayStarting || this.pendingTarget) return false;
    this.replayStarting = true;
    const replayCopy = deepClone(replay);
    const previous = returnToCurrentMatch && this.engine ? {
      engine: this.engine,
      combatHistory: deepClone(this.combatHistory || []),
      recentActions: deepClone(this.recentActions || []),
      lastRecordedMatchSeed: this.lastRecordedMatchSeed,
    } : null;
    try {
      this.validateReplayRecord(replayCopy);
      const replayEngine = this.createReplayEngine(replayCopy);
      this.replayReturnState = previous;
      this.lastReplay = deepClone(replayCopy);
      this.playPreview = null;
      this.zoneInspector = null;
      this.cardInspector = null;
      this.heroPowerInspector = null;
      this.heroInspector = null;
      this.combatLogOpen = false;
      this.mulliganSelection.clear();
      this.surrenderPrompt = false;
      this.endTurnWarning = false;
      this.resetCombatHistory();
      this.engine = replayEngine;
      this.replaying = true;
      this.replaySession = { replay: this.lastReplay, actionIndex: 0, paused: false, running: false, completed: false };
      this.replayNotice = '리플레이를 처음부터 재생합니다.';
      this.renderNav();
      this.render();
      return await this.runReplayLoop();
    } catch (error) {
      this.replaying = false;
      this.replayStarting = false;
      this.replaySession = null;
      this.replayReturnState = null;
      if (previous?.engine) {
        this.engine = previous.engine;
        this.combatHistory = previous.combatHistory;
        this.recentActions = previous.recentActions;
        this.lastRecordedMatchSeed = previous.lastRecordedMatchSeed;
      }
      alert(`리플레이를 시작하지 못했습니다. ${error.message}`);
      this.renderNav();
      this.render();
      return false;
    } finally {
      this.replayStarting = false;
    }
  }

  async runReplayLoop() {
    const session = this.replaySession;
    if (!this.replaying || !session || session.running || session.paused) return false;
    session.running = true;
    try {
      const total = session.replay.actions?.length || 0;
      while (this.replaying && this.replaySession === session && !session.paused && session.actionIndex < total) {
        const index = session.actionIndex;
        await this.engine.playReplayAction(session.replay, index);
        session.actionIndex = index + 1;
        this.render();
      }
      if (session.actionIndex >= total) {
        this.engine.verifyReplayFinal(session.replay);
        session.completed = true;
        session.paused = true;
      }
      return true;
    } catch (error) {
      session.paused = true;
      alert(error.message);
      return false;
    } finally {
      session.running = false;
      this.render();
    }
  }

  pauseReplay() {
    if (!this.replaySession) return false;
    this.replaySession.paused = true;
    this.render();
    return true;
  }

  resumeReplay() {
    const session = this.replaySession;
    if (!session || session.running) return false;
    if (session.actionIndex >= (session.replay.actions?.length || 0)) return false;
    session.paused = false;
    session.completed = false;
    this.render();
    this.runReplayLoop();
    return true;
  }

  async seekReplayTo(actionIndex) {
    const session = this.replaySession;
    if (!this.replaying || !session || session.running) return false;
    const target = Math.max(0, Math.min(Number(actionIndex) || 0, session.replay.actions?.length || 0));
    session.paused = true;
    const engine = this.createReplayEngine(session.replay, { silent: true });
    try {
      await engine.seekReplay(session.replay, target);
      engine.hooks.onChange = () => this.render();
      engine.hooks.present = event => this.present(event);
      this.engine = engine;
      session.actionIndex = target;
      session.completed = target >= (session.replay.actions?.length || 0);
      this.presentation = null;
      this.effectResolution = null;
      this.render();
      return true;
    } catch (error) {
      alert(error.message);
      return false;
    }
  }

  async stepReplayForward() {
    const session = this.replaySession;
    if (!session || session.running) return false;
    session.paused = true;
    if (session.actionIndex >= (session.replay.actions?.length || 0)) return false;
    try {
      await this.engine.playReplayAction(session.replay, session.actionIndex);
      session.actionIndex += 1;
      session.completed = session.actionIndex >= session.replay.actions.length;
      if (session.completed) this.engine.verifyReplayFinal(session.replay);
      this.render();
      return true;
    } catch (error) {
      alert(error.message);
      return false;
    }
  }

  stepReplayBackward() {
    const session = this.replaySession;
    if (!session || session.running) return false;
    return this.seekReplayTo(Math.max(0, session.actionIndex - 1));
  }

  exitReplay() {
    if (this.replaySession?.running) this.replaySession.paused = true;
    const previous = this.replayReturnState;
    this.replaying = false;
    this.replayStarting = false;
    this.replaySession = null;
    this.replayReturnState = null;
    this.presentation = null;
    this.effectResolution = null;
    this.playPreview = null;
    this.cardInspector = null;
    this.heroPowerInspector = null;
    this.heroInspector = null;
    this.resetCombatHistory();
    if (previous?.engine) {
      this.engine = previous.engine;
      this.combatHistory = previous.combatHistory || [];
      this.recentActions = previous.recentActions || [];
      this.lastRecordedMatchSeed = previous.lastRecordedMatchSeed;
      this.replayNotice = '원래 대전 결과로 돌아왔습니다.';
    } else {
      this.engine = null;
      this.replayNotice = null;
    }
    this.renderNav();
    this.render();
    return true;
  }

  async replayCurrentMatch() {
    const replay = this.currentReplayRecord();
    if (!replay) { alert('재생할 대전 기록이 없습니다.'); return false; }
    return this.playReplayRecord(replay, { returnToCurrentMatch: true });
  }

  importReplay() {
    if (this.replaying) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.magiareplay,application/x-magia-tcg-replay+json,application/json,.json';
    input.onchange = async () => {
      try {
        const file = input.files?.[0];
        if (!file) return;
        await this.playReplayRecord(JSON.parse(await file.text()), { returnToCurrentMatch: false });
      } catch (error) {
        alert(error.message);
      }
    };
    input.click();
  }

  toggleMulliganCard(instanceId) {
    if (this.replaying || !this.engine || this.engine.state.phase !== 'mulligan' || this.engine.state.mulligan.resolved[0]) return false;
    const exists = this.engine.player(0).hand.some(entry => entry.instanceId === instanceId);
    if (!exists) return false;
    if (this.mulliganSelection.has(instanceId)) this.mulliganSelection.delete(instanceId);
    else this.mulliganSelection.add(instanceId);
    this.render();
    return true;
  }

  async confirmMulligan() {
    if (this.replaying || !this.engine || this.engine.state.phase !== 'mulligan' || this.engine.state.mulligan.resolved[0]) return false;
    const selected = [...this.mulliganSelection];
    this.mulliganSelection.clear();
    const playerDone = await this.engine.resolveMulligan(0, selected);
    if (!playerDone) return false;
    if (this.engine.state.phase === 'mulligan' && !this.engine.state.mulligan.resolved[1]) {
      await this.engine.resolveMulligan(1, this.engine.chooseAiMulligan(1));
    }
    this.render();
    if (this.engine.state.phase === 'playing' && this.engine.state.active === 1 && !this.engine.isGameOver()) {
      await this.engine.runAiTurn();
      this.render();
    }
    return true;
  }

  renderMulliganPanel() {
    if (!this.engine || this.engine.state.phase !== 'mulligan') return null;
    const panel = this.el('section', 'mulligan-panel');
    const resolved = this.engine.state.mulligan.resolved[0];
    panel.append(this.el('h2', '', resolved ? '상대가 시작 패를 고르는 중…' : '시작 패 교체'));
    panel.append(this.el('p', 'mulligan-help', resolved
      ? '잠시 후 첫 턴이 시작됩니다.'
      : '프로젝트가 있는 덱은 프로젝트 1장을 시작 패에 우선 제시합니다. 필요 없으면 다른 카드처럼 교체할 수 있습니다.'));
    if (!resolved) {
      const profile = strategyProfileFor(this.engine, 0);
      const recommended = this.engine.player(0).hand.filter(entry => scoreMulliganCard(this.engine, 0, entry) < 1).length;
      panel.append(this.el('div', 'mulligan-strategy', `추천 운영 · ${profile.label} · 교체 권장 ${recommended}장`));
      panel.append(this.el('div', 'notice', `${this.mulliganSelection.size}장 선택됨`));
      const tools = this.el('div', 'toolbar');
      const confirm = this.button(this.mulliganSelection.size ? `${this.mulliganSelection.size}장 교체` : '이 패로 시작', () => this.confirmMulligan(), 'button primary');
      confirm.disabled = this.replaying || this.engine.state.actionLocked;
      tools.append(confirm, this.button('선택 초기화', () => { this.mulliganSelection.clear(); this.render(); }));
      panel.append(tools);
    }
    return panel;
  }

  renderMulliganScreen() {
    const stage = this.el('section', 'mulligan-stage');
    const resolved = this.engine.state.mulligan.resolved[0];
    const player = this.engine.player(0);
    const enemy = this.engine.player(1);

    const heroChip = (combatant, label) => {
      const chip = this.el('article', 'mulligan-hero-chip');
      const portraitUrl = this.safeAssetUrl(combatant.hero.portraitUrl || combatant.hero.imageUrl);
      const portrait = this.el('span', `mulligan-hero-portrait ${portraitUrl ? 'has-art' : ''}`, portraitUrl ? '' : String(combatant.hero.name || '?').slice(0, 1));
      if (portraitUrl) this.applyHeroPortraitFrame(portrait, portraitUrl, combatant.hero?.portraitCrop);
      chip.append(portrait, this.el('span', 'mulligan-hero-label', label), this.el('strong', '', combatant.hero.name));
      return chip;
    };

    const header = this.el('header', 'mulligan-stage-head');
    header.append(
      heroChip(player, this.playerName()),
      this.el('div', 'mulligan-stage-title', ''),
      heroChip(enemy, '상대'),
    );
    const title = header.querySelector('.mulligan-stage-title');
    title.append(
      this.el('span', 'mulligan-kicker', 'OPENING HAND'),
      this.el('h2', '', resolved ? '상대가 시작 패를 고르는 중…' : '시작 패 교체'),
      this.el('p', '', resolved ? '첫 턴을 준비하고 있습니다.' : '프로젝트는 시작 패 한 칸에 우선 제시됩니다. 유지하거나 다른 카드처럼 교체하세요.'),
    );
    stage.append(header);

    if (!resolved) {
      const profile = strategyProfileFor(this.engine, 0);
      const recommendedCount = player.hand.filter(entry => scoreMulliganCard(this.engine, 0, entry) < 1).length;
      const projectOfferId = this.engine.state.mulligan.projectOfferIds?.[0] || null;
      const projectEntry = projectOfferId
        ? player.hand.find(entry => entry.instanceId === projectOfferId) || null
        : null;
      const regularEntries = projectEntry
        ? player.hand.filter(entry => entry.instanceId !== projectEntry.instanceId)
        : [...player.hand];

      const renderMulliganCard = (entry, { projectOffer = false } = {}) => {
        const card = this.engine.card(entry.cardId);
        const selected = this.mulliganSelection.has(entry.instanceId);
        const recommended = scoreMulliganCard(this.engine, 0, entry) < 1;
        const node = this.cardElement(card, {
          instanceId: entry.instanceId,
          clickable: true,
          onClick: () => {
            this.selectCardForInspection(card, { instanceId: entry.instanceId, owner: 0, zone: 'hand' }, { render: false });
            this.toggleMulliganCard(entry.instanceId);
          },
        });
        node.classList.add('mulligan-choice-card');
        if (projectOffer) node.classList.add('mulligan-project-card');
        if (selected) node.classList.add('mulligan-selected');
        if (recommended) {
          node.classList.add('mulligan-recommended');
          node.append(this.el('span', 'mulligan-recommendation-badge', '교체 추천'));
        }
        return node;
      };

      if (projectEntry) {
        const offerLayout = this.el('div', 'mulligan-offer-layout');
        const projectReserve = this.el('section', 'mulligan-project-reserve');
        const projectHeading = this.el('header', 'mulligan-project-reserve-head');
        projectHeading.append(
          this.el('span', 'mulligan-project-kicker', 'PROJECT RESERVE'),
          this.el('strong', '', '프로젝트 우선 제시'),
          this.el('small', '', '시작 패 한 칸을 차지합니다. 비용을 내고 직접 착수하며, 필요 없으면 교체할 수 있습니다.'),
        );
        projectReserve.append(projectHeading, renderMulliganCard(projectEntry, { projectOffer: true }));

        const regularArea = this.el('section', 'mulligan-regular-offer');
        const regularHeading = this.el('header', 'mulligan-regular-offer-head');
        regularHeading.append(
          this.el('span', 'mulligan-project-kicker', 'OPENING CARDS'),
          this.el('strong', '', '일반 시작 패'),
        );
        const cards = this.el('div', `mulligan-card-row mulligan-regular-row mulligan-count-${regularEntries.length}`);
        for (const entry of regularEntries) cards.append(renderMulliganCard(entry));
        regularArea.append(regularHeading, cards);
        offerLayout.append(projectReserve, regularArea);
        stage.append(offerLayout);
      } else {
        const cards = this.el('div', `mulligan-card-row mulligan-count-${regularEntries.length}`);
        for (const entry of regularEntries) cards.append(renderMulliganCard(entry));
        stage.append(cards);
      }

      const footer = this.el('footer', 'mulligan-stage-footer');
      const summary = this.el('div', 'mulligan-selection-summary');
      summary.append(
        this.el('strong', '', `${this.mulliganSelection.size}장 선택`),
        this.el('span', '', `${profile.label} 운영 · 교체 권장 ${recommendedCount}장`),
      );
      const tools = this.el('div', 'mulligan-stage-tools');
      const confirm = this.button(this.mulliganSelection.size ? `${this.mulliganSelection.size}장 교체하고 시작` : '이 패로 시작', () => this.confirmMulligan(), 'button primary');
      confirm.disabled = this.replaying || this.engine.state.actionLocked;
      const clear = this.button('선택 초기화', () => { this.mulliganSelection.clear(); this.render(); });
      clear.disabled = this.mulliganSelection.size === 0;
      tools.append(clear, confirm);
      footer.append(summary, tools);
      stage.append(footer);
    } else {
      stage.append(this.el('div', 'mulligan-waiting', '상대의 선택을 처리하고 있습니다.'));
    }

    const matchIntroOverlay = this.renderMatchIntroOverlay();
    if (matchIntroOverlay) stage.append(matchIntroOverlay);
    return stage;
  }

  resultTitle() {
    const result = this.engine?.state.result;
    if (!result) return '';
    if (result.type === 'draw') return '무승부';
    return result.winner === 0 ? `${this.playerName()}의 승리` : '패배';
  }

  renderResultOverlay() {
    const result = this.engine?.state.result;
    if (!result) return null;
    const outcomeClass = result.type === 'draw' ? 'draw' : result.winner === 0 ? 'victory' : 'defeat';
    const overlay = this.el('section', `result-overlay ${result.type} ${outcomeClass}`);
    const card = this.el('div', 'result-card result-card-expanded game-result-card');
    const titleBlock = this.el('div', 'result-title-block');
    titleBlock.append(this.el('div', 'result-kicker', '대전 종료'), this.el('h2', '', this.resultTitle()), this.el('p', 'result-reason', this.engine.resultPerspectiveLabel(result, 0)));
    if (this.replayNotice && !this.replaying) titleBlock.append(this.el('p', 'result-replay-notice', this.replayNotice));
    card.append(titleBlock);

    const duel = this.el('div', 'result-duel');
    const renderCombatant = (index, label) => {
      const player = this.engine.player(index); const faction = this.playerFaction(index); const won = result.type !== 'draw' && result.winner === index;
      const block = this.el('article', `result-combatant faction-${faction} ${won ? 'winner' : result.type === 'draw' ? 'drawn' : 'loser'}`);
      const portraitUrl = this.safeAssetUrl(player.hero.portraitUrl || player.hero.imageUrl);
      const portrait = this.el('div', `result-portrait ${portraitUrl ? 'has-art' : ''}`, portraitUrl ? '' : String(player.hero.name || '?').slice(0, 1));
      portrait.dataset.assetSlot = `hero:${player.hero.id || 'unknown'}`;
      if (portraitUrl) this.applyHeroPortraitFrame(portrait, portraitUrl, player.hero?.portraitCrop);
      block.append(this.el('span', 'result-side-label', label), portrait, this.el('strong', '', player.hero.name), this.el('small', '', player.deckName), this.el('span', 'result-health-line', `♥ ${Math.max(0, player.hero.health)} / ${player.hero.maxHealth}`));
      return block;
    };
    duel.append(renderCombatant(0, this.playerName()), this.el('div', 'result-duel-mark', result.type === 'draw' ? '—' : 'VS'), renderCombatant(1, '상대'));
    card.append(duel);

    const resultSeedKey = String(this.engine.seed || '');
    const replayDecisionPending = !this.replaying && this.replaySaveDecisionSeed !== resultSeedKey;
    if (replayDecisionPending) {
      const savePrompt = this.el('section', 'result-replay-save-prompt');
      const saveCopy = this.el('div', 'result-replay-save-copy');
      saveCopy.append(
        this.el('strong', '', '이 대전의 리플레이를 저장할까요?'),
        this.el('p', '', '당시 카드 정보와 확정된 전장 상태를 함께 저장합니다. 이후 카드나 규칙이 바뀌어도 현재 규칙으로 다시 계산하지 않습니다.'),
      );
      savePrompt.append(saveCopy);
      const saveTools = this.el('div', 'toolbar result-replay-save-tools');
      saveTools.append(
        this.button('리플레이 저장', () => this.downloadReplay(), 'button primary'),
        this.button('저장하지 않음', () => this.dismissReplaySavePrompt()),
      );
      savePrompt.append(saveTools);
      card.append(savePrompt);
    }

    const resetToSetup = () => { this.engine = null; this.matchIntro = null; this.playPreview = null; this.mulliganSelection.clear(); this.surrenderPrompt = false; this.endTurnWarning = false; this.resetCombatHistory(); };
    const tools = this.el('div', 'result-next-actions');
    if (this.replaying) {
      tools.append(this.button('리플레이 종료', () => this.exitReplay(), 'button primary'), this.button('리플레이 저장', () => this.downloadReplay()));
    } else if (!replayDecisionPending) {
      const replayButton = this.button(this.replayStarting ? '리플레이 준비 중…' : '리플레이', () => this.replayCurrentMatch(), 'button result-replay-action');
      replayButton.disabled = this.replayStarting;
      tools.append(
        this.button('재대전', () => this.startGame(), 'button primary result-primary-action'),
        replayButton,
        this.button('상대 변경', () => { resetToSetup(); this.render(); }),
        this.button('덱 조정', () => { resetToSetup(); this.openPlayerDeckForMatchEdit({ source: 'result', autoStart: true }); }),
        this.button('홈', () => { resetToSetup(); this.navigate('home'); }),
      );
    }
    if (tools.childElementCount) card.append(tools);

    const details = this.el('details', 'result-details');
    details.append(this.el('summary', '', '상세 기록과 리플레이'));
    const stats = this.el('div', 'result-stats');
    const matchupRecord = this.matchupRecord(this.engine.player(0).deckId, this.engine.player(1).deckId);
    stats.append(this.el('span', 'badge', `전체 턴 ${result.turn}`), this.el('span', 'badge', `카드 사용 ${this.engine.player(0).stats.cardsPlayed}`), this.el('span', 'badge', `적 처치 ${this.engine.player(0).stats.unitsDestroyed}`), this.el('span', 'badge', `회복 ${this.engine.player(0).stats.healingDone || 0}`), this.el('span', 'badge', `상대 전적 ${matchupRecord.wins}-${matchupRecord.losses}-${matchupRecord.draws}`), this.el('span', 'badge result-order-badge', this.startingPlayerLabel(this.engine.state.startingPlayer)), this.el('span', 'badge', `${AI_DIFFICULTY_LABELS[this.aiDifficulty]} AI`), this.el('span', 'badge', `시드 ${this.engine.seed}`), this.el('span', 'badge', `행동 ${this.replayActionCount()}`));
    details.append(stats);
    if (!this.replaying && !replayDecisionPending) {
      const detailTools = this.el('div', 'toolbar result-detail-tools');
      const detailReplayButton = this.button(this.replayStarting ? '리플레이 준비 중…' : '리플레이 재생', () => this.replayCurrentMatch());
      detailReplayButton.disabled = this.replayStarting;
      detailTools.append(detailReplayButton, this.button('리플레이 저장', () => this.downloadReplay()), this.button('선후공 바꿔 재대전', () => this.startGame({ startingPlayerOverride: 1 - Number(this.engine.state.startingPlayer || 0) })));
      details.append(detailTools);
    }
    card.append(details);
    overlay.append(card);
    return overlay;
  }

  async confirmSurrender() {
    if (!this.engine || this.engine.isGameOver()) return false;
    this.surrenderPrompt = false;
    const result = await this.engine.surrender(0);
    this.render();
    return result;
  }

  requestAction(request) {
    if (this.pendingTarget?.resolve) this.pendingTarget.resolve(null);
    this.clearBattleQuickPeek();
    this.cardInspector = null;
    this.battleInspectionAnchor = null;
    this.heroPowerInspector = null;
    this.heroInspector = null;
    this.zoneInspector = null;
    this.deckInspector = null;
    this.statusInspector = null;
    const normalized = request?.protocolVersion === ACTION_PROTOCOL_VERSION
      ? request
      : createActionRequest({
        id: request?.id || `ui-action-${++this.actionFlowSequence}`,
        candidates: request?.candidates || [],
        message: request?.message || '',
        metadata: request?.metadata || {},
        source: request?.source || request?.metadata?.source,
      });
    const candidates = normalized.candidates || [];
    const queuedId = this.preselectedTargetIds[0];
    const queuedCandidate = queuedId ? candidates.find(candidate => candidate.id === queuedId) : null;
    if (queuedCandidate) {
      this.preselectedTargetIds.shift();
      return Promise.resolve(queuedCandidate);
    }
    return new Promise(resolve => {
      const requestId = ++this.targetRequestSequence;
      this.beginActionRequest(normalized);
      this.pendingTarget = {
        requestId,
        candidates: [...candidates],
        message: normalized.message,
        metadata: normalized.metadata,
        action: normalized,
        resolve,
      };
      this.renderNav();
      this.render();
    });
  }

  requestTarget(candidates, message, metadata = {}) {
    return this.requestAction(createActionRequest({
      id: `ui-action-${++this.actionFlowSequence}`,
      candidates,
      message,
      metadata,
      source: metadata?.source,
    }));
  }

  pendingCandidate(id) {
    return this.pendingTarget?.candidates.find(candidate => candidate.id === id) || null;
  }

  choosePendingTarget(id) {
    const pending = this.pendingTarget;
    if (!pending) return false;
    const candidate = pending.candidates.find(item => item.id === id);
    if (!candidate) return false;
    if (this.tutorial?.active) {
      const context = { targetKind: candidate.kind, targetOwner: candidate.owner, targetId: candidate.id };
      if (!this.tutorialActionAllowed(this.tutorial.step?.action || 'target', context)) return false;
    }
    this.pendingTarget = null;
    this.resolveActionRequestStep(pending.action || null, candidate);
    pending.resolve(candidate);
    this.renderNav();
    this.render();
    return true;
  }

  hasCancelableInteraction() {
    return Boolean(
      this.pendingTarget
      || this.engine?.state?.selectedAttacker
      || this.playPreview
      || this.summonPlacement
      || (this.activeActionSource && !this.engine?.state?.actionLocked)
      || this.combatPreview
    );
  }

  cancelInteractionSelection({ render = true } = {}) {
    let changed = false;
    const pending = this.pendingTarget;
    if (pending && pending.action?.cancelable !== false) {
      this.pendingTarget = null;
      this.resolveActionRequestStep(pending.action || null, null);
      pending.resolve?.(null);
      changed = true;
    }
    if (this.engine?.state?.selectedAttacker) {
      if (typeof this.engine.cancelAttackerSelection === 'function') this.engine.cancelAttackerSelection(0);
      else this.engine.state.selectedAttacker = null;
      changed = true;
    }
    if (this.playPreview) { this.playPreview = null; changed = true; }
    if (this.summonPlacement) { this.summonPlacement = null; changed = true; }
    if (this.activeActionSource && !this.engine?.state?.actionLocked) { this.activeActionSource = null; changed = true; }
    if (this.combatPreview) { this.combatPreview = null; changed = true; }
    if (this.preselectedTargetIds.length) { this.preselectedTargetIds = []; changed = true; }
    if (changed) {
      this.clearBattleQuickPeek();
      this.renderNav();
      if (render) this.render();
    }
    return changed;
  }

  cancelPendingTarget() {
    const pending = this.pendingTarget;
    if (!pending || pending.action?.cancelable === false) return false;
    this.pendingTarget = null;
    this.activeActionSource = null;
    this.playPreview = null;
    this.summonPlacement = null;
    this.combatPreview = null;
    this.preselectedTargetIds = [];
    this.resetBattleActionFlow();
    this.clearBattleQuickPeek();
    pending.resolve(null);
    this.renderNav();
    this.render();
    return true;
  }

  cancelAttackSelection({ render = true } = {}) {
    if (!this.engine?.state?.selectedAttacker) return false;
    const cancelled = typeof this.engine.cancelAttackerSelection === 'function'
      ? this.engine.cancelAttackerSelection(0)
      : (() => { this.engine.state.selectedAttacker = null; return true; })();
    this.combatPreview = null;
    if (render && cancelled) this.render();
    return cancelled;
  }

  inspectHandCard(instanceId) {
    if (!this.engine) return false;
    const entry = this.engine.player(0).hand.find(card => card.instanceId === instanceId);
    if (!entry) return false;
    const card = this.engine.card(entry.cardId);
    if (!card) return false;
    this.selectCardForInspection(card, { instanceId: entry.instanceId, owner: 0, zone: 'hand' });
    return true;
  }

  prepareCardPreview(instanceId) {
    if (this.replaying || !this.engine || this.pendingTarget || this.engine.state.phase === 'mulligan' || this.engine.isGameOver()) return false;
    const entry = this.engine.player(0).hand.find(card => card.instanceId === instanceId);
    if (!entry) return false;
    const card = this.engine.card(entry.cardId);
    if (card) this.selectCardForInspection(card, { instanceId: entry.instanceId, owner: 0, zone: 'hand' }, { render: false });
    const canCommitAction = this.engine.state.active === 0 && !this.engine.state.actionLocked;
    if (!canCommitAction) {
      this.playPreview = null;
      this.summonPlacement = null;
      this.render();
      return false;
    }
    this.heroInspector = null;
    this.heroPowerInspector = null;
    this.summonPlacement = null;
    this.playPreview = { kind: 'card', instanceId };
    this.engine.state.selectedAttacker = null;
    this.render();
    return true;
  }

  openCardPreview(instanceId) {
    return this.prepareCardPreview(instanceId);
  }

  prepareHeroPowerPreview(owner = 0) {
    if (this.replaying || !this.engine || this.pendingTarget || owner !== 0 || this.engine.state.phase === 'mulligan' || this.engine.isGameOver()) return false;
    if (this.engine.state.active !== owner || this.engine.state.actionLocked) {
      this.playPreview = null;
      this.inspectHeroPower(owner);
      return false;
    }
    this.summonPlacement = null;
    this.heroInspector = null;
    this.heroPowerInspector = null;
    this.playPreview = { kind: 'heroPower', owner };
    this.engine.state.selectedAttacker = null;
    this.render();
    return true;
  }

  openHeroPowerPreview(owner = 0) {
    if (this.replaying || !this.engine || this.pendingTarget || owner !== 0 || this.engine.state.phase === 'mulligan' || this.engine.isGameOver()) return;
    if (this.engine.state.active !== 0 || this.engine.state.actionLocked) {
      this.playPreview = null;
      this.inspectHeroPower(owner);
      return;
    }
    this.summonPlacement = null;
    this.heroInspector = null;
    this.heroPowerInspector = null;
    this.playPreview = this.playPreview?.kind === 'heroPower' ? null : { kind: 'heroPower', owner };
    this.engine.state.selectedAttacker = null;
    this.render();
  }

  heroPowerAcceptsFixedHeroDrop(owner = 0, targetId = '') {
    if (!this.engine || owner !== 0) return false;
    const power = this.engine.player(owner)?.hero?.power;
    const effects = (power?.effects || []).filter(effect => !effect.trigger || effect.trigger === 'onPlay');
    if (effects.length !== 1 || effects[0]?.target !== 'friendlyHero') return false;
    return targetId === this.engine.targetRefForHero(owner)?.id;
  }

  heroPowerDefinition(owner = 0) {
    return this.engine?.player(owner)?.hero?.power || null;
  }

  heroPowerSupportsSlotDrop(owner = 0) {
    const power = this.heroPowerDefinition(owner);
    return Boolean((power?.effects || []).some(effect => effect?.type === 'summon' && !effect.target && effect.side !== 'enemy'));
  }

  heroPowerInteractionMode(owner = 0) {
    if (!this.engine || !this.heroPowerDefinition(owner)) return 'inspect';
    if (this.heroPowerSupportsSlotDrop(owner)) return 'slot';
    if (this.previewRequiresManualTarget({ kind: 'heroPower', owner })) return 'target';
    return 'instant';
  }

  async activateHeroPower(owner = 0) {
    if (!this.engine || owner !== 0 || !this.engine.canUseHeroPower(owner)) return false;
    const mode = this.heroPowerInteractionMode(owner);
    this.clearBattleQuickPeek();
    this.cardInspector = null;
    this.heroInspector = null;
    this.heroPowerInspector = null;
    this.summonPlacement = null;
    this.engine.state.selectedAttacker = null;
    this.playPreview = { kind: 'heroPower', owner };
    this.captureBattleActionAnchor(this.playPreview);
    if (mode === 'slot') {
      this.render();
      return true;
    }
    return this.confirmPlayPreview();
  }

  async confirmHeroPowerSummonSlot(slotIndex) {
    if (!this.engine || this.playPreview?.kind !== 'heroPower' || !Number.isInteger(slotIndex)) return false;
    if (slotIndex < 0 || slotIndex >= this.engine.player(0).board.length || this.engine.player(0).board[slotIndex] !== null) return false;
    return this.confirmPlayPreview({ heroPowerSummonSlot: slotIndex });
  }

  battleDragTargetLegal(payload, target) {
    if (!payload || !target || !this.engine) return false;
    if (payload.kind === 'attacker') {
      const attacker = this.engine.findBoardUnit(payload.instanceId);
      return Boolean(attacker && target.id && this.engine.legalAttackTargets(attacker).some(candidate => candidate.id === target.id));
    }
    if (payload.kind === 'card') {
      const index = this.engine.player(0).hand.findIndex(entry => entry.instanceId === payload.instanceId);
      const entry = index >= 0 ? this.engine.player(0).hand[index] : null;
      const card = entry ? this.engine.card(entry.cardId) : null;
      if (!card || !this.engine.canPlayCard(0, index)) return false;
      if (card.type === 'unit') return target.kind === 'slot' && target.owner === 0 && Number.isInteger(target.slotIndex) && this.engine.player(0).board[target.slotIndex] === null;
      const preview = { kind: 'card', instanceId: payload.instanceId };
      if (target.id && this.previewAcceptsTarget(preview, target.id)) return true;
      return card.type === 'spell' && !this.previewRequiresManualTarget(preview) && target.kind === 'field';
    }
    if (payload.kind === 'heroPower') {
      if (!this.engine.canUseHeroPower(0)) return false;
      const mode = this.heroPowerInteractionMode(0);
      if (mode === 'slot') return target.kind === 'slot' && target.owner === 0 && Number.isInteger(target.slotIndex) && this.engine.player(0).board[target.slotIndex] === null;
      if (mode === 'target') return Boolean(target.id && this.previewAcceptsTarget({ kind: 'heroPower', owner: 0 }, target.id));
      return false;
    }
    return false;
  }

  clearBattleDragTargets() {
    if (typeof document === 'undefined') return;
    for (const node of document.querySelectorAll?.('.drag-legal-target, .drag-illegal-target, .drag-position-recommended, .drag-position-warning, .drag-position-choice') || []) {
      node.classList.remove('drag-legal-target', 'drag-illegal-target', 'drag-position-recommended', 'drag-position-warning', 'drag-position-choice');
    }
    for (const badge of document.querySelectorAll?.('.drag-position-guide') || []) badge.remove?.();
    this.clearPositionRelationPreview();
  }

  markBattleDragTargets(payload) {
    if (typeof document === 'undefined') return;
    this.clearBattleDragTargets();
    for (const node of document.querySelectorAll?.('[data-drop-kind]') || []) {
      const target = {
        kind: node.dataset?.dropKind || '',
        id: node.dataset?.dropTargetId || null,
        owner: node.dataset?.dropOwner !== undefined && node.dataset.dropOwner !== '' ? Number(node.dataset.dropOwner) : undefined,
        slotIndex: node.dataset?.summonSlot !== undefined && node.dataset.summonSlot !== '' ? Number(node.dataset.summonSlot) : undefined,
      };
      node.classList.add(this.battleDragTargetLegal(payload, target) ? 'drag-legal-target' : 'drag-illegal-target');
    }
    this.applyDragPositionGuides(payload);
  }

  showHeroDialogue(owner = 0) {
    if (!this.engine || owner !== 0) return false;
    const hero = this.engine.player(owner)?.hero;
    if (!hero) return false;
    const lines = [...new Set((Array.isArray(hero.dialogues) ? hero.dialogues : []).map(line => String(line || '').trim()).filter(Boolean))];
    const empty = lines.length === 0;
    const text = empty ? '등록된 영웅 대사가 없습니다.' : lines[Math.floor(Math.random() * lines.length)];
    this.heroSpeech = { owner, text, empty, heroId: hero.id, shownAt: Date.now() };
    if (this.heroSpeechTimer && typeof globalThis.clearTimeout === 'function') globalThis.clearTimeout(this.heroSpeechTimer);
    if (typeof globalThis.setTimeout === 'function') {
      this.heroSpeechTimer = globalThis.setTimeout(() => {
        this.heroSpeech = null;
        this.heroSpeechTimer = null;
        if (this.view === 'game') this.render();
      }, 4200);
    }
    this.render();
    return true;
  }

  cancelSummonPlacement() {
    if (!this.summonPlacement) return false;
    this.summonPlacement = null;
    this.render();
    return true;
  }

  async confirmSummonSlot(slotIndex) {
    if (!this.summonPlacement || !this.engine) return false;
    const preview = { ...this.summonPlacement };
    this.playPreview = preview;
    this.summonPlacement = null;
    return this.confirmPlayPreview({ summonSlot: slotIndex });
  }

  async confirmPlayPreview({ summonSlot = null, targetId = null, heroPowerSummonSlot = null } = {}) {
    const preview = this.playPreview;
    if (this.replaying || !preview || !this.engine || this.pendingTarget) return false;
    this.clearBattleQuickPeek();
    this.cardInspector = null;
    this.battleInspectionAnchor = null;
    this.heroPowerInspector = null;
    this.heroInspector = null;
    let tutorialCardId = null;
    if (preview.kind === 'card') {
      const index = this.engine.player(0).hand.findIndex(card => card.instanceId === preview.instanceId);
      const entry = index >= 0 ? this.engine.player(0).hand[index] : null;
      const card = entry ? this.engine.card(entry.cardId) : null;
      if (!entry || !card) return false;
      tutorialCardId = card.id;
      if (!this.tutorialActionAllowed('playCard', { cardId: card.id, expectedName: card.name })) return false;
      if (card.type === 'unit' && !Number.isInteger(summonSlot)) {
        this.summonPlacement = { ...preview };
        this.render();
        return true;
      }
    } else if (preview.kind === 'heroPower' && !this.tutorialActionAllowed('heroPower')) return false;
    if (targetId) {
      if (!this.previewAcceptsTarget(preview, targetId)) return false;
      this.preselectedTargetIds.push(targetId);
    }
    const actionSource = preview.kind === 'heroPower'
      ? { kind: 'hero-power', owner: preview.owner ?? 0, instanceId: `hero-${preview.owner ?? 0}` }
      : { kind: 'card', owner: 0, instanceId: preview.instanceId };
    this.captureBattleActionAnchor(preview);
    this.actionFlowSteps = [];
    this.actionFlowSourceKey = actionSourceKey(actionSource);
    this.activeActionSource = { ...preview };
    this.actionFlow = createActionFlow({
      id: `resolve-${preview.instanceId || preview.kind}-${++this.actionFlowSequence}`,
      stage: 'resolving',
      source: actionSource,
      steps: this.actionFlowSteps,
      anchor: this.actionAnchorSnapshot,
    });
    this.playPreview = null;
    this.render();
    let result = false;
    try {
      if (preview.kind === 'card') {
        const index = this.engine.player(0).hand.findIndex(card => card.instanceId === preview.instanceId);
        if (index >= 0) result = await this.engine.playCard(0, index, false, { summonSlot });
        if (result && this.tutorial?.active) this.tutorialAfterAction('playCard', { cardId: tutorialCardId });
      } else if (preview.kind === 'heroPower') {
        result = await this.engine.useHeroPower(0, false, { summonSlot: heroPowerSummonSlot });
        if (result && this.tutorial?.active) this.tutorialAfterAction('heroPower');
      }
      return result;
    } finally {
      this.activeActionSource = null;
      this.resetBattleActionFlow();
      this.preselectedTargetIds = [];
      this.summonPlacement = null;
      this.render();
    }
  }

  startBattleDrag(event, payload) {
    if (!payload || !event?.dataTransfer) return false;
    this.dragPayload = payload;
    this.markBattleDragTargets(payload);
    event.dataTransfer.effectAllowed = 'move';
    try { event.dataTransfer.setData('text/plain', JSON.stringify(payload)); } catch {}
    const source = event.currentTarget;
    source?.classList?.add('drag-source');
    const rect = source?.getBoundingClientRect?.();
    if (rect && typeof document !== 'undefined' && document.body?.append) {
      this.clearBattleDragGuide();
      const guide = document.createElement('div');
      guide.className = `battle-drag-guide drag-kind-${payload.kind || 'action'}`;
      guide.setAttribute?.('aria-hidden', 'true');
      document.body.append(guide);
      this.dragGuideElement = guide;
      this.dragGuideOrigin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      source.ondrag = dragEvent => this.updateBattleDragGuide(dragEvent);
      this.updateBattleDragGuide(event);
    }
    return true;
  }

  updateBattleDragGuide(event) {
    const guide = this.dragGuideElement;
    const origin = this.dragGuideOrigin;
    if (!guide || !origin) return false;
    const x = Number(event?.clientX);
    const y = Number(event?.clientY);
    if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) return false;
    const dx = x - origin.x;
    const dy = y - origin.y;
    const distance = Math.max(4, Math.hypot(dx, dy));
    guide.style.left = `${origin.x}px`;
    guide.style.top = `${origin.y}px`;
    guide.style.width = `${distance}px`;
    guide.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    return true;
  }

  clearBattleDragGuide() {
    this.dragGuideElement?.remove?.();
    this.dragGuideElement = null;
    this.dragGuideOrigin = null;
  }

  endBattleDrag(event) {
    event?.currentTarget?.classList?.remove('drag-source');
    if (event?.currentTarget) event.currentTarget.ondrag = null;
    if (typeof document !== 'undefined') {
      for (const node of document.querySelectorAll?.('.drag-over') || []) node.classList.remove('drag-over');
    }
    this.clearBattleDragGuide();
    this.clearBattleDragTargets();
    this.dragPayload = null;
  }

  enableBattleDrop(node, target) {
    if (!node || !target) return node;
    node.dataset.dropKind = target.kind || '';
    if (target.id) node.dataset.dropTargetId = target.id;
    if (Number.isInteger(target.owner)) node.dataset.dropOwner = String(target.owner);
    if (Number.isInteger(target.slotIndex)) node.dataset.summonSlot = String(target.slotIndex);
    node.ondragover = event => {
      if (!this.dragPayload || !this.battleDragTargetLegal(this.dragPayload, target)) return;
      event.preventDefault?.();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      node.classList.add('drag-over');
      if (this.dragPayload.kind === 'attacker' && target.id) {
        const attacker = this.engine?.findBoardUnit(this.dragPayload.instanceId);
        const legal = attacker && this.engine.legalAttackTargets(attacker).find(candidate => candidate.id === target.id);
        if (legal) this.updateCombatPreview(attacker, legal);
      }
    };
    node.ondragleave = () => {
      node.classList.remove('drag-over');
      if (this.dragPayload?.kind === 'attacker') this.clearCombatPreview();
    };
    node.ondrop = async event => {
      event.preventDefault?.();
      event.stopPropagation?.();
      node.classList.remove('drag-over');
      await this.handleBattleDrop(target);
    };
    return node;
  }

  async performAttack(owner, target) {
    if (!this.engine || !target) return false;
    const context = { targetKind: target.kind, targetOwner: target.owner, targetId: target.id };
    if (!this.tutorialActionAllowed('attack', context)) return false;
    const result = await this.engine.attack(owner, target);
    if (result && this.tutorial?.active) {
      if (this.engine.isGameOver()) this.tutorialAfterAction('win', { ...context, gameOver: true, winner: this.engine.state.result?.winner });
      else this.tutorialAfterAction('attack', context);
    }
    return result;
  }

  async handleBattleDrop(target) {
    const payload = this.dragPayload;
    this.dragPayload = null;
    this.clearBattleDragGuide();
    if (!payload || !target || !this.engine) return false;
    if (this.pendingTarget) return target.id ? this.choosePendingTarget(target.id) : false;
    if (payload.kind === 'attacker') {
      const attacker = this.engine.findBoardUnit(payload.instanceId);
      const legal = attacker && this.engine.legalAttackTargets(attacker).find(candidate => candidate.id === target.id);
      if (!legal) return false;
      this.engine.selectAttacker(payload.owner, payload.instanceId);
      return this.performAttack(payload.owner, legal);
    }
    if (payload.kind === 'card') {
      const index = this.engine.player(0).hand.findIndex(entry => entry.instanceId === payload.instanceId);
      const entry = index >= 0 ? this.engine.player(0).hand[index] : null;
      const card = entry ? this.engine.card(entry.cardId) : null;
      if (!card || !this.engine.canPlayCard(0, index)) return false;
      this.playPreview = { kind: 'card', instanceId: payload.instanceId };
      if (card.type === 'unit') {
        if (target.kind !== 'slot' || target.owner !== 0 || !Number.isInteger(target.slotIndex)) {
          this.render();
          return false;
        }
        return this.confirmPlayPreview({ summonSlot: target.slotIndex });
      }
      if (target.id && this.previewAcceptsTarget(this.playPreview, target.id)) {
        return this.confirmPlayPreview({ targetId: target.id });
      }
      if (card.type === 'spell' && !this.previewRequiresManualTarget(this.playPreview)) {
        this.selectCardForInspection(card, { instanceId: entry.instanceId, owner: 0, zone: 'hand' }, { render: false });
        this.render();
        return true;
      }
      return this.confirmPlayPreview();
    }
    if (payload.kind === 'heroPower') {
      if (!this.engine.canUseHeroPower(0)) return false;
      const preview = { kind: 'heroPower', owner: 0 };
      const mode = this.heroPowerInteractionMode(0);
      if (mode === 'slot') {
        if (target.kind !== 'slot' || target.owner !== 0 || !Number.isInteger(target.slotIndex)) return false;
        this.playPreview = preview;
        return this.confirmPlayPreview({ heroPowerSummonSlot: target.slotIndex });
      }
      if (target.id && this.heroPowerAcceptsFixedHeroDrop(0, target.id)) {
        this.playPreview = preview;
        return this.confirmPlayPreview();
      }
      if (!target.id || !this.previewAcceptsTarget(preview, target.id)) return false;
      this.playPreview = preview;
      return this.confirmPlayPreview({ targetId: target.id });
    }
    return false;
  }

  actionSourceForPreview(preview, definition = null) {
    if (!preview || !this.engine) return null;
    if (preview.kind === 'heroPower') return { instanceId: `hero-${preview.owner ?? 0}`, owner: preview.owner ?? 0, hero: true };
    if (preview.kind === 'card') {
      const owner = 0;
      const entry = this.engine.player(owner).hand.find(card => card.instanceId === preview.instanceId);
      const card = definition || (entry ? this.engine.card(entry.cardId) : null);
      return entry && card ? { instanceId: entry.instanceId, owner, cardId: card.id, zone: 'pending' } : null;
    }
    return null;
  }

  previewDefinition(preview = this.playPreview) {
    if (!preview || !this.engine) return null;
    if (preview.kind === 'heroPower') return this.engine.player(preview.owner ?? 0)?.hero?.power || null;
    if (preview.kind === 'card') {
      const entry = this.engine.player(0).hand.find(card => card.instanceId === preview.instanceId);
      return entry ? this.engine.card(entry.cardId) : null;
    }
    return null;
  }

  previewRequiresManualTarget(preview = this.playPreview) {
    const definition = this.previewDefinition(preview);
    const source = this.actionSourceForPreview(preview, definition);
    return Boolean(definition && source && this.engine.actionRequiresManualTarget(definition, source));
  }

  previewAcceptsTarget(preview, targetId) {
    const definition = this.previewDefinition(preview);
    const source = this.actionSourceForPreview(preview, definition);
    return Boolean(definition && source && this.engine.actionAcceptsPreselectedTarget(definition, source, targetId));
  }

  actionPreviewDefinition() {
    if (!this.playPreview || !this.engine) return null;
    if (this.playPreview.kind === 'heroPower') {
      const power = this.engine.player(0).hero.power;
      const issues = this.engine.heroPowerIssues(0);
      return power ? { definition: power, name: power.name, cost: this.engine.effectiveHeroPowerCost(0), playable: issues.length === 0, issues, kind: 'heroPower' } : null;
    }
    const index = this.engine.player(0).hand.findIndex(card => card.instanceId === this.playPreview.instanceId);
    if (index < 0) return null;
    const entry = this.engine.player(0).hand[index];
    const card = this.engine.card(entry.cardId);
    const issues = this.engine.cardPlayIssues(0, index);
    return card ? {
      definition: card,
      name: card.name,
      cost: this.engine.effectiveCardCost(index, entry),
      playable: issues.length === 0,
      issues,
      kind: card.type,
      entry,
    } : null;
  }

  describeTarget(selector) {
    return ({
      chosenFriendlyUnit: '아군 하수인 1체', chosenPoisonedFriendlyUnit: '중독된 아군 하수인 1체', chosenAfflictedFriendlyUnit: '중독 계열 상태의 아군 하수인 1체', chosenRecoverableFriendlyUnit: '정화 또는 회복 가능한 아군 하수인 1체', chosenEnemyUnit: '적 하수인 1체', chosenPoisonedEnemyUnit: '중독된 적 하수인 1체',
      chosenEnemy: '적 하수인 또는 영웅 1개', chosenEnemyUnitOrDamagedFriendlyHero: '적 하수인 또는 피해를 입은 내 영웅', chosenFriendlyGraveyardUnit: '내 무덤의 하수인 1장',
      chosenFriendlyExileCard: '내 유폐 공간의 카드 1장', chosenEquippedFriendlyUnit: '장비된 아군 하수인 1체',
      chosenFriendlyEquipment: '내 장비 1개', chosenEnemyEquipment: '적 장비 1개', chosenUnit: '하수인 1체', chosenConnectedUnit: '연결된 하수인 1체',
      chosenOtherUnit: '다른 하수인 1체', chosenDamagedFriendlyUnit: '상처 입은 아군 하수인 1체',
      chosenConnectedFriendlyUnit: '연결된 아군 하수인 1체', chosenConnectedEnemyUnit: '연결된 적 하수인 1체', allFriendlyUnits: '모든 아군 하수인', allOtherFriendlyUnits: '다른 모든 아군 하수인',
      allEnemyUnits: '모든 적 하수인', allDamagedFriendlyUnits: '모든 상처 입은 아군', friendlyHero: '내 영웅', damagedFriendlyHero: '피해를 입은 내 영웅', enemyHero: '적 영웅',
      randomEnemy: '무작위 적 대상', randomEnemyUnit: '무작위 적 하수인', randomFriendlyExileCard: '내 유폐 공간의 무작위 카드', chosenFriendlyEmptySlot: '내 빈 전장 칸',
      branchTarget: '선택한 대상', self: '자신', selfCard: '이 카드', equippedHost: '장착 대상', eventSource: '피해 출처', eventSourceUnit: '피해를 준 하수인', eventTarget: '피해 대상', deathSourceUnit: '이 하수인을 처치한 적 하수인',
    })[selector] || (selector ? '특수 대상' : '대상 없음');
  }

  describeCondition(condition, source = null) {
    if (!condition) return '조건 정보 없음';
    const side = condition.side === 'enemy' ? '상대' : '내';
    const range = condition.max === undefined
      ? `${condition.min || 0} 이상`
      : `${condition.min || 0}~${condition.max}`;
    let text = '';
    if (condition.type === 'handCard') {
      const filter = condition.filter || {};
      const cardName = filter.cardId ? (this.engine?.card(filter.cardId)?.name || filter.cardId) : null;
      const cardType = filter.type ? (CARD_TYPE_LABELS[filter.type] || filter.type) : null;
      const tag = filter.tag ? (TAG_LABELS[filter.tag] || filter.tag) : null;
      const subject = cardName || tag || cardType || '조건에 맞는 카드';
      text = `${side} 손패에 ${subject} ${range}`;
    } else if (condition.type === 'gameStat') {
      const statLabel = {
        cardsPlayed: '사용한 카드', spellsPlayed: '사용한 주문', spellManaSpent: '주문에 실제 지불한 마나',
        unitsPlayed: '사용한 하수인', unitsSummoned: '소환한 하수인', heroPowerUses: '영웅 능력 사용',
        attacksMade: '공격 횟수', attacksThisTurn: '이번 턴 공격', poisonApplied: '부여한 중독', heroHealingDone: '영웅 회복량',
        projectsStarted: '착수한 프로젝트', technologyProgressGained: '획득한 기술 단계', cardsExiledByPlayer: '유폐한 카드', heroHealingDone: '영웅 회복량',
        clueRecordsThisTurn: '이번 턴 사용한 단서 기록',
      }[condition.stat] || condition.stat;
      if (condition.stat === 'unitsSummoned' && condition.cardId) {
        const cardName = this.engine?.card(condition.cardId)?.name || condition.cardId;
        text = `${side} ${cardName} 소환 ${condition.min || 0}회 이상`;
      } else text = `${side} ${statLabel} ${condition.min || 0} 이상`;
    } else if (condition.type === 'projectStarted') {
      const projectName = this.engine?.card(condition.cardId)?.name || condition.cardId || '프로젝트';
      text = `${side} ${projectName} 착수`;
    } else if (condition.type === 'playerFaction') {
      const factionName = FACTION_LABELS[condition.faction] || condition.faction || '지정 세력';
      text = `${side} 덱 소속이 ${factionName}`;
    } else if (condition.type === 'unitCount') {
      const filter = condition.filter || {};
      const unitName = filter.cardId ? (this.engine?.card(filter.cardId)?.name || filter.cardId) : filter.tag ? (TAG_LABELS[filter.tag] || filter.tag) : '하수인';
      text = `${side} 전장의 ${unitName} ${range}`;
    } else if (condition.type === 'heroStatus') {
      text = `${side} 영웅의 ${statusDefinition(condition.status).label} ${condition.min || 0}중첩 이상`;
    } else if (condition.type === 'sourceStatus') {
      text = `이 카드의 ${statusDefinition(condition.status).label} ${condition.min || 0}중첩 이상`;
    } else text = condition.type || '알 수 없는 조건';
    return condition.not === true ? `${text}이 아닐 것` : text;
  }

  describeEffect(effect, sourceType = null) {
    const names = {
      damage: '피해', damageFromStatus: '상태 비례 피해', consumeHandFuelForDamage: '연료 비례 피해', heal: '회복', repair: '봉합', draw: '카드 뽑기', searchCard: '특정 카드 찾기', reduceRandomHandCost: '무작위 손패 비용 감소', gainMana: '마나 회복',
      buff: '능력치 강화', applyStatus: '상태 부여', removeStatus: '상태 제거', removeNegativeStatuses: '모든 부정적 상태 제거', consumeStatus: '상태 소비', extendStatus: '상태 연장',
      setStatusStacks: '상태 중첩 설정', summon: '소환', createCard: '카드 생성', moveCard: '영역 이동', exile: '유폐',
      destroyEquipment: '장비 파괴', connect: '연결', disconnect: '연결 해제', randomEffect: '무작위 복합 효과', chooseOne: '선택 효과', branchByTargetKind: '대상에 따른 효과',
      consumeHandCard: '손패 카드 소모', consumeSourceCard: '이 카드 소모', transformZoneCards: '패·덱 카드 변신', transformSelfIntoTarget: '대상 복제 변신',
      drawToHandLimit: '손패가 찰 때까지 뽑기', revealEnemyHand: '상대 손패 공개', absorbFriendlyUnits: '다른 아군 하수인 흡수',
    };
    const value = effect.amount ?? effect.stacks ?? effect.duration ?? '';
    const trigger = effect.trigger === 'onPlay'
      ? (sourceType === 'unit' ? '출전' : '사용 시')
      : ({ onEnter: '등장', onSummon: '등장(구형)', onDraw: '뽑을 때', onDeath: '사망 시', onExile: '유폐 시', onEquip: '장착 시', onUnequip: '해제 시', turnStart: '턴 시작', turnEnd: '턴 종료', onDealDamage: '피해를 줄 때', onTakeDamage: '피해를 받을 때', onPoisonDamage: '중독 피해 시' })[effect.trigger];
    if (effect.type === 'consumeHandFuelForDamage') {
      const names = (effect.cardIds || []).map(cardId => this.engine?.card(cardId)?.name || cardId).join(' 또는 ');
      return `${trigger ? `${trigger} · ` : ''}${effect.target === 'chosenEnemy' ? '선택한 적' : '대상'}에게 기본 ${effect.baseAmount || 0} 피해 · ${names} 1장당 +${effect.perCard || 0}`;
    }
    if (effect.type === 'reduceRandomHandCost') {
      return `${trigger ? `${trigger} · ` : ''}내 패의 무작위 카드 비용 ${effect.amount || 1} 감소`;
    }
    if (effect.type === 'searchCard') {
      const ids = Array.isArray(effect.cardIds) ? effect.cardIds : [effect.cardId].filter(Boolean);
      const cardNames = ids.map(id => this.data.cards.find(card => card.id === id)?.name || id);
      const cardName = cardNames.length > 1 ? `${cardNames.join(' / ')} 중 1장` : (cardNames[0] || '지정 카드');
      const destination = effect.to === 'board' ? '전장' : '손';
      return `${trigger ? `${trigger} · ` : ''}${cardName} 찾기 → ${destination}`;
    }
    return `${trigger ? `${trigger} · ` : ''}${names[effect.type] || effect.type}${value !== '' ? ` ${value}` : ''} · ${this.describeTarget(effect.target)}`;
  }

  renderActionPreview() {
    const info = this.actionPreviewDefinition();
    if (!info) return null;
    const panel = this.el('section', 'action-preview compact-action-preview');
    const head = this.el('div', 'action-preview-head');
    head.append(this.el('strong', '', info.name), this.el('span', `badge ${info.playable ? 'success' : 'error'}`, `비용 ${info.cost}`));
    panel.append(head);
    const manualTarget = this.previewRequiresManualTarget(this.playPreview);
    panel.append(this.el('p', 'action-preview-guidance', manualTarget ? '사용을 확정한 뒤 빛나는 대상을 선택합니다.' : '대상 없는 효과입니다. 아래 사용 버튼을 눌러야 실제로 발동합니다.'));
    if (info.definition?.text) {
      const rules = this.el('div', 'action-preview-rules');
      rules.innerHTML = this.formatMechanicText(info.definition.text);
      panel.append(rules);
    }
    if (info.issues?.length) {
      const issues = this.el('div', 'play-issue-list compact');
      for (const issue of info.issues) issues.append(this.el('p', '', issue));
      panel.append(issues);
    }
    const tools = this.el('div', 'toolbar action-preview-tools');
    const use = this.button(info.kind === 'heroPower' ? '영웅 능력 사용' : '카드 사용', () => this.confirmPlayPreview(), 'button primary');
    use.disabled = !info.playable;
    tools.append(use, this.button('닫기', () => { this.playPreview = null; this.render(); }));
    panel.append(tools);
    return panel;
  }

  updateCombatPreview(attacker, targetRef) {
    if (!this.engine || !attacker || !targetRef) return false;
    this.combatPreview = this.engine.previewAttack(attacker, targetRef);
    const current = this.root?.querySelector?.('.combat-preview');
    if (current) current.replaceWith(this.renderCombatPreview());
    return true;
  }

  clearCombatPreview() {
    this.combatPreview = null;
    const current = this.root?.querySelector?.('.combat-preview');
    if (current) current.replaceWith(this.renderCombatPreview());
  }

  renderCombatPreview() {
    const selected = this.findSelectedAttacker?.();
    if (!selected) return null;
    const preview = this.combatPreview;
    const panel = this.el('section', `combat-preview ${preview?.valid ? 'has-result' : 'empty'}`);
    const previewHead = this.el('div', 'combat-preview-title-row');
    previewHead.append(
      this.el('strong', '', '공격 결과 미리보기'),
      this.button('공격 선택 취소', () => this.cancelAttackSelection(), 'button danger compact-cancel attack-selection-cancel'),
    );
    panel.append(previewHead);
    if (!preview?.valid) {
      panel.append(this.el('p', 'muted', '공격 대상을 가리키거나 드래그해 예상 결과를 확인하세요. Esc·우클릭·빈 전장 클릭으로도 취소할 수 있습니다.'));
      return panel;
    }
    const head = this.el('div', 'combat-preview-head');
    head.append(this.el('span', '', `${preview.attackerName} → ${preview.targetName}`));
    if (preview.lethal) head.append(this.el('span', 'badge lethal', '승리 가능'));
    panel.append(head);
    const list = this.el('div', 'combat-preview-list');
    for (const impact of preview.impacts) {
      const suffix = impact.preventedReason === 'shield' ? '보호막으로 방어' : impact.preventedReason === 'immune' ? '면역' : `${impact.before} → ${impact.after}`;
      list.append(this.el('p', impact.after <= 0 ? 'predicted-death' : '', `${impact.name} · ${suffix}${impact.primary ? '' : ' · 연결 분산'}`));
    }
    for (const change of preview.heroChanges) {
      list.append(this.el('p', change.after <= 0 ? 'predicted-death' : '', `${change.owner === 0 ? '내' : '상대'} 영웅 · ${change.before} → ${change.after} · ${change.reason}`));
    }
    if (preview.deaths.length) list.append(this.el('p', 'predicted-death', `사망 예정 · ${preview.deaths.map(death => death.name).join(', ')}`));
    for (const note of preview.notes) list.append(this.el('small', 'combat-preview-note', note));
    panel.append(list);
    return panel;
  }

  renderActionPromptHeader(action, pending) {
    const head = this.el('div', 'target-prompt-title action-prompt-title');
    head.append(
      this.el('strong', '', action.label || actionStageLabel(action.kind)),
      this.el('span', 'badge', String(action.candidateCount ?? pending.candidates.length)),
    );
    return head;
  }

  actionCandidateDetailText(candidate, card = null) {
    const lines = [];
    if (card) {
      const type = CARD_TYPE_LABELS[card.type] || card.type || '카드';
      const stats = card.type === 'unit' ? ` · ${card.attack}/${card.health}` : '';
      lines.push(`${Number(card.cost || 0)}마나 · ${type}${stats}`);
      if (card.text) lines.push(String(card.text));
    } else if (candidate?.display?.description || candidate?.description) {
      lines.push(String(candidate.display?.description || candidate.description));
    }
    return lines.filter(Boolean).join('\n');
  }

  renderActionChoiceHoverDetail(candidate, card = null) {
    const text = this.actionCandidateDetailText(candidate, card);
    if (!text) return null;
    const detail = this.el('span', 'action-choice-hover-detail');
    for (const [index, line] of text.split('\n').entries()) {
      detail.append(this.el(index === 0 && card ? 'strong' : 'span', '', line));
    }
    return detail;
  }

  renderActionModeGrid(action) {
    const grid = this.el('div', `action-mode-grid action-choice-count-${action.candidates.length}`);
    for (const candidate of action.candidates) {
      const item = this.button('', () => this.choosePendingTarget(candidate.id), 'action-choice-card action-mode-choice');
      const copy = this.el('span', 'action-choice-copy');
      copy.append(this.el('strong', '', candidate.display?.title || candidate.label));
      if (candidate.display?.description) copy.append(this.el('small', '', candidate.display.description));
      item.append(copy);
      const detail = this.renderActionChoiceHoverDetail(candidate);
      if (detail) item.append(detail);
      grid.append(item);
    }
    return grid;
  }

  renderActionDiscoverGrid(action) {
    const grid = this.el('div', `action-discover-grid action-choice-count-${action.candidates.length}`);
    for (const candidate of action.candidates) {
      const item = this.button('', () => this.choosePendingTarget(candidate.id), 'action-discover-choice');
      const card = candidate.cardId ? this.engine?.card(candidate.cardId) : null;
      if (card) item.append(this.cardElement(card, { compact: true, clickable: false }));
      const copy = this.el('span', 'action-choice-copy action-discover-copy');
      copy.append(this.el('strong', '', candidate.display?.title || candidate.label));
      if (card) {
        const type = CARD_TYPE_LABELS[card.type] || card.type;
        const stats = card.type === 'unit' ? ` · ${card.attack}/${card.health}` : '';
        copy.append(this.el('span', 'action-card-meta', `${card.cost}마나 · ${type}${stats}`));
      }
      const rules = candidate.display?.description || card?.text || '';
      if (rules) copy.append(this.el('small', 'action-card-rules', rules));
      item.append(copy);
      const detail = this.renderActionChoiceHoverDetail(candidate, card);
      if (detail) item.append(detail);
      grid.append(item);
    }
    return grid;
  }

  renderActionZoneList(action) {
    const list = this.el('div', `action-zone-list action-choice-count-${action.candidates.length}`);
    for (const candidate of action.candidates) {
      const item = this.button('', () => this.choosePendingTarget(candidate.id), 'action-zone-choice');
      const card = candidate.cardId ? this.engine?.card(candidate.cardId) : null;
      if (card) {
        const art = this.el('span', 'action-zone-art');
        this.applyCardArtFrame(art, card.artUrl || card.imageUrl, card.artCrop);
        item.append(art);
      }
      const copy = this.el('span', 'action-zone-copy');
      copy.append(this.el('strong', '', candidate.display?.title || candidate.label));
      const zoneLabel = candidate.zone ? this.engine?.zoneLabel(candidate.zone) : candidate.kind === 'equipment' ? '장비' : '';
      const cardMeta = card ? `${card.cost}마나 · ${CARD_TYPE_LABELS[card.type] || card.type}${card.type === 'unit' ? ` · ${card.attack}/${card.health}` : ''}` : '';
      if (zoneLabel || cardMeta) copy.append(this.el('span', 'action-card-meta', [zoneLabel, cardMeta].filter(Boolean).join(' · ')));
      const rules = candidate.display?.description || card?.text || '';
      if (rules) copy.append(this.el('small', 'action-card-rules', rules));
      item.append(copy);
      const detail = this.renderActionChoiceHoverDetail(candidate, card);
      if (detail) item.append(detail);
      list.append(item);
    }
    return list;
  }

  renderActionResourceGrid(action) {
    const grid = this.el('div', `action-resource-grid action-choice-count-${action.candidates.length}`);
    for (const candidate of action.candidates) {
      const item = this.button('', () => this.choosePendingTarget(candidate.id), 'action-resource-choice');
      item.append(this.el('strong', '', candidate.display?.title || candidate.label));
      if (candidate.display?.description) item.append(this.el('small', '', candidate.display.description));
      const detail = this.renderActionChoiceHoverDetail(candidate);
      if (detail) item.append(detail);
      grid.append(item);
    }
    return grid;
  }

  renderTargetPrompt() {
    const pending = this.pendingTarget;
    if (!pending) return null;
    const action = pending.action || createActionRequest({
      id: `legacy-target-${pending.requestId}`,
      candidates: pending.candidates,
      message: pending.message,
      metadata: pending.metadata,
      source: pending.metadata?.source,
    });
    const panel = this.el('section', `target-prompt compact-target-prompt action-layout-${action.layout} action-choice-count-${action.candidateCount || pending.candidates.length}`);
    panel.dataset.actionKind = action.kind;
    panel.dataset.actionPresentation = action.presentation;
    panel.dataset.actionLayout = action.layout;
    const trail = this.renderActionFlowTrail(action);
    if (trail) panel.append(trail);
    panel.append(this.renderActionPromptHeader(action, pending));
    const sourceCard = action.source?.cardId ? this.engine?.card(action.source.cardId) : null;
    if (sourceCard) panel.append(this.el('div', 'target-source-chip', sourceCard.name));

    if (action.layout === 'mode-grid') panel.append(this.renderActionModeGrid(action));
    else if (action.layout === 'discover-grid') panel.append(this.renderActionDiscoverGrid(action));
    else if (action.layout === 'zone-list' || action.layout === 'context-list') panel.append(this.renderActionZoneList(action));
    else if (action.layout === 'resource-grid') panel.append(this.renderActionResourceGrid(action));
    else panel.classList.add('board-target-prompt');

    if (action.cancelable !== false) panel.append(this.button('취소', () => this.cancelPendingTarget(), 'button danger compact-cancel action-request-cancel'));
    return panel;
  }

  renderSummonPlacementPrompt() {
    if (!this.summonPlacement || !this.engine) return null;
    const entry = this.engine.player(0).hand.find(card => card.instanceId === this.summonPlacement.instanceId);
    const card = entry ? this.engine.card(entry.cardId) : null;
    if (!card) return null;
    const emptySlots = this.engine.player(0).board.filter(unit => !unit).length;
    const panel = this.el('section', 'summon-placement-prompt');
    panel.append(
      this.el('strong', '', `${card.name} · 소환 위치`),
      this.el('span', 'summon-placement-count', `빈 칸 ${emptySlots}`),
      this.button('취소', () => this.cancelSummonPlacement(), 'button compact-cancel'),
    );
    return panel;
  }

  openZoneInspector(owner, zone) {
    if (!this.engine || !['graveyard', 'exile'].includes(zone)) return false;
    this.zoneInspector = { owner, zone };
    this.render();
    return true;
  }

  closeZoneInspector() {
    if (!this.zoneInspector) return false;
    this.zoneInspector = null;
    this.render();
    return true;
  }

  renderZoneInspector() {
    if (!this.engine || !this.zoneInspector) return null;
    const { owner, zone } = this.zoneInspector;
    const player = this.engine.player(owner);
    if (!player || !['graveyard', 'exile'].includes(zone)) return null;
    const entries = [...(player[zone] || [])].reverse();
    const overlay = this.el('section', 'zone-inspector-overlay');
    const panel = this.el('div', 'zone-inspector-panel');
    const title = `${player.name}의 ${this.engine.zoneLabel(zone)}`;
    const head = this.el('div', 'zone-inspector-head');
    head.append(this.el('h2', '', title), this.button('닫기', () => this.closeZoneInspector(), 'button'));
    const zoneHelp = zone === 'exile'
      ? '유폐된 카드는 무덤과 분리되며, 일반적인 죽음·무덤 회수 효과의 대상이 아닙니다.'
      : '파괴되거나 죽은 카드가 모이는 공개 영역입니다. 일부 효과로 다시 사용할 수 있습니다.';
    panel.append(
      head,
      this.el('p', 'zone-inspector-summary', `총 ${entries.length}장 · 최근 들어온 카드부터 표시합니다.`),
      this.el('p', `zone-inspector-help ${zone}`, zoneHelp),
    );
    const list = this.el('div', 'zone-card-list');
    if (!entries.length) list.append(this.el('div', 'notice', `${this.engine.zoneLabel(zone)}이 비어 있습니다.`));
    for (const entry of entries) {
      const card = this.engine.card(entry.cardId);
      if (!card) continue;
      const pending = this.pendingCandidate(entry.instanceId);
      const item = this.el('div', `zone-card-item ${pending ? 'targetable selection-target' : ''}`);
      const node = this.cardElement(card, {
        instanceId: entry.instanceId,
        compact: true,
        clickable: true,
        onClick: event => {
          this.selectCardForInspection(card, { instanceId: entry.instanceId, owner, zone, anchorX: event?.clientX, anchorY: event?.clientY }, { render: false });
          if (pending) {
            this.zoneInspector = null;
            this.choosePendingTarget(entry.instanceId);
          } else this.render();
        },
      });
      item.append(node, this.el('small', 'muted', `인스턴스 ${entry.instanceId}`));
      list.append(item);
    }
    panel.append(list);
    overlay.append(panel);
    overlay.onclick = event => { if (event.target === overlay) this.closeZoneInspector(); };
    return overlay;
  }

  renderOpponentHandSummary(handOrCount, revealed = false) {
    const entries = Array.isArray(handOrCount) ? handOrCount : [];
    const total = Array.isArray(handOrCount) ? entries.length : Math.max(0, Number(handOrCount) || 0);
    const showFaces = revealed === true && entries.length > 0;
    const summary = this.el('div', `opponent-hand-summary opponent-hand-card-fan ${showFaces ? 'revealed' : ''}`);
    summary.setAttribute?.('aria-label', showFaces ? `공개된 상대 손패 ${total}장` : `상대 손패 ${total}장`);
    const fan = this.el('div', 'opponent-hand-fan');
    const visible = Math.min(total, 10);
    const center = (visible - 1) / 2;
    const spreadByCount = [0, 0, 32, 46, 58, 66, 72, 76, 79, 82, 84];
    const spread = spreadByCount[visible] || 0;
    for (let index = 0; index < visible; index += 1) {
      const offset = index - center;
      const left = visible <= 1 ? 50 : 50 + (offset / center) * (spread / 2);
      const angle = Math.max(-8, Math.min(8, offset * 2.15));
      const lift = center > 0 ? Math.round((Math.abs(offset) / center) * 7) : 0;
      if (showFaces) {
        const entry = entries[index];
        const card = this.engine.card(entry.cardId);
        if (!card) continue;
        const face = this.el('button', 'opponent-revealed-card');
        face.type = 'button';
        face.style.setProperty?.('--enemy-hand-left', `${left.toFixed(3)}%`);
        face.style.setProperty?.('--enemy-hand-angle', `${angle.toFixed(2)}deg`);
        face.style.setProperty?.('--enemy-hand-lift', `${lift}px`);
        face.style.setProperty?.('--enemy-hand-z', String(20 + index));
        face.title = `${card.name} · 비용 ${this.engine.effectiveCardCost(1, entry)}`;
        face.setAttribute?.('aria-label', `상대 손패 ${card.name}`);
        face.append(
          this.el('span', 'opponent-revealed-cost', String(this.engine.effectiveCardCost(1, entry))),
          this.el('span', 'opponent-revealed-name', card.name),
          this.el('span', 'opponent-revealed-type', CARD_TYPE_LABELS[card.type] || card.type || '카드'),
        );
        face.onclick = event => {
          this.selectCardForInspection(card, { instanceId: entry.instanceId, owner: 1, zone: 'hand', anchorX: event?.clientX, anchorY: event?.clientY }, { render: false });
          this.render();
        };
        fan.append(face);
      } else {
        const back = this.el('span', 'opponent-card-back enemy-hand-card-back');
        back.style.setProperty?.('--enemy-hand-left', `${left.toFixed(3)}%`);
        back.style.setProperty?.('--enemy-hand-angle', `${angle.toFixed(2)}deg`);
        back.style.setProperty?.('--enemy-hand-lift', `${lift}px`);
        back.style.setProperty?.('--enemy-hand-z', String(20 + index));
        back.append(this.el('span', 'opponent-card-back-sigil', '◆'));
        fan.append(back);
      }
    }
    const countBadge = this.el('span', `opponent-hand-count ${total >= 10 ? 'at-limit' : ''}`, String(total));
    countBadge.title = showFaces ? `공개된 상대 손패 ${total}장` : `상대 손패 ${total}장`;
    summary.append(fan, countBadge);
    return summary;
  }

  renderManaGems(player, enemy = false) {
    const refreshing = this.presentation?.type === 'turnStart' && Number(this.presentation.owner) === Number(player?.index);
    const rack = this.el('div', `mana-gem-rack ${enemy ? 'enemy' : 'friendly'} ${refreshing ? 'turn-refresh' : ''}`);
    rack.setAttribute?.('aria-label', `마나 ${player.mana}/${player.maxMana}`);
    const maximum = Math.max(0, Math.min(10, Number(player.maxMana) || 0));
    for (let index = 0; index < maximum; index += 1) {
      const gem = this.el('span', `mana-gem ${index < player.mana ? 'lit' : 'spent'}`);
      gem.title = `${index + 1}번째 마나 ${index < player.mana ? '사용 가능' : '사용됨'}`;
      rack.append(gem);
    }
    const count = this.el('span', 'mana-gem-count', `${player.mana}/${player.maxMana}`);
    rack.append(count);
    return rack;
  }

  useSidebarPlayerCommand() {
    return Boolean(this.layoutProfile && !this.layoutProfile.narrow && !this.layoutProfile.safeScroll);
  }

  renderPlayerHead(index, enemy, { sidebar = false } = {}) {
    const p = this.engine.player(index);
    const faction = this.playerFaction(index);
    const head = this.el('div', `player-head ${sidebar ? 'sidebar-player-command' : ''}`);
    const hero = this.el('div', `hero hero-target-panel battle-hero-landscape faction-${faction}`);
    if (p.hero.health / Math.max(1, p.hero.maxHealth) <= 0.3) hero.classList.add('low-health');
    if (p.deck.length <= 5) hero.classList.add('low-deck');
    if (p.hand.length >= 10) hero.classList.add('hand-full');
    const heroStatusEntries = Object.entries(p.hero.statuses || {});
    const portraitUrl = this.safeAssetUrl(p.hero.portraitUrl || p.hero.imageUrl);
    const portraitSlot = this.el('span', 'hero-portrait-slot');
    const portrait = this.el('span', `hero-portrait ${portraitUrl ? 'has-art' : ''}`, portraitUrl ? '' : String(p.hero.name || '?').slice(0, 1));
    portrait.dataset.assetSlot = `hero:${p.hero.id || 'unknown'}`;
    portrait.setAttribute?.('aria-label', `${p.hero.name} · 생명력 ${p.hero.health}/${p.hero.maxHealth}`);
    if (portraitUrl) this.applyHeroPortraitFrame(portrait, portraitUrl, p.hero?.portraitCrop);
    const heroName = this.el('strong', 'battle-hero-name', p.hero.name || p.name || '영웅');
    const healthBadge = this.el('span', 'hero-health-badge', `♥ ${p.hero.health}`);
    healthBadge.title = `최대 생명력 ${p.hero.maxHealth}`;
    const orderLabel = this.engine.state.startingPlayer === index ? '선공' : '후공';
    const orderBadge = this.el('span', `battle-order-badge compact ${orderLabel === '선공' ? 'first' : 'second'}`, orderLabel);
    portraitSlot.append(portrait, heroName, healthBadge, orderBadge);
    hero.title = `${p.name} · ${p.hero.name} · 생명력 ${p.hero.health}/${p.hero.maxHealth}`;
    hero.append(portraitSlot);
    const heroInfo = this.button('ⓘ', event => {
      event?.stopPropagation?.();
      this.inspectHero(index);
    }, 'button battle-hero-info-button');
    heroInfo.title = `${p.hero.name} 상세 정보`;
    heroInfo.setAttribute?.('aria-label', `${p.hero.name} 상세 정보`);
    const battleChoiceActive = Boolean(this.pendingTarget || this.summonPlacement || this.activeActionSource || this.engine?.state?.selectedAttacker);
    heroInfo.disabled = battleChoiceActive;
    if (battleChoiceActive) heroInfo.classList.add('interaction-muted');
    hero.append(heroInfo);
    if (heroStatusEntries.length) hero.append(this.renderStatusStrip({ statuses: p.hero.statuses, compact: true, maxItems: 3 }));
    let speech = null;
    if (this.heroSpeech?.owner === index && this.heroSpeech?.heroId === p.hero.id) {
      speech = this.el('span', `hero-speech-bubble ${this.heroSpeech.empty ? 'empty' : ''} ${sidebar ? 'sidebar-hero-speech' : ''}`, this.heroSpeech.text);
      speech.setAttribute?.('role', 'status');
      if (!sidebar) hero.append(speech);
    }
    this.decoratePresentation(hero, `hero-${index}`);

    const playing = !this.replaying && this.engine.state.phase === 'playing' && !this.engine.isGameOver();
    const selected = playing && this.engine.state.selectedAttacker ? this.findSelectedAttacker() : null;
    const heroRef = this.engine.targetRefForHero(index);
    hero.dataset.targetId = heroRef.id;
    if (this.isLogFocused(heroRef.id)) hero.classList.add('log-focus-target');
    this.enableBattleDrop(hero, { kind: 'target', id: heroRef.id });
    if (this.tutorial?.active && !this.tutorialResult && index === 1 && ['attack', 'win'].includes(this.tutorial.step?.action)) hero.classList.add('tutorial-highlight');
    const pendingHero = this.pendingCandidate(heroRef.id);
    if (pendingHero) {
      hero.classList.add('targetable', 'selection-target');
      const targetNumber = this.pendingTarget.candidates.findIndex(candidate => candidate.id === heroRef.id) + 1;
      if (targetNumber > 0) hero.append(this.el('span', 'target-order-badge', String(targetNumber)));
      hero.onclick = () => this.choosePendingTarget(heroRef.id);
    } else if (selected && selected.owner !== index) {
      if (this.engine.legalAttackTargets(selected).some(target => target.id === heroRef.id)) {
        hero.classList.add('targetable');
        hero.onmouseenter = () => this.updateCombatPreview(selected, heroRef);
        hero.onmouseleave = () => this.clearCombatPreview();
        hero.onclick = () => this.performAttack(selected.owner, heroRef);
      } else if (p.board.some(unit => unit && this.engine.hasActiveTaunt(unit))) {
        hero.classList.add('attack-blocked');
        hero.title = '활성화된 도발 하수인이 있어 영웅을 공격할 수 없습니다.';
        hero.append(this.el('span', 'attack-blocked-badge', '도발 우선'));
      }
    } else if (index === 0 && !this.pendingTarget && !this.summonPlacement && !this.engine?.state?.selectedAttacker) {
      hero.classList.add('hero-dialogue-enabled');
      hero.title = `${p.hero.name}의 대사 듣기`;
      hero.onclick = event => {
        event?.stopPropagation?.();
        this.showHeroDialogue(0);
      };
    } else if (this.pendingTarget || this.summonPlacement || this.engine?.state?.selectedAttacker) {
      hero.classList.add('interaction-muted');
    }

    const deckButton = this.zoneCounterButton({
      label: '덱',
      count: p.deck.length,
      icon: '▤',
      description: index === 0 ? '클릭하여 내 덱에 남은 카드의 종류와 수량을 확인합니다. 카드 순서는 공개하지 않습니다.' : '상대 덱의 남은 장수',
      className: `deck-zone-button ${index === 0 ? 'inspectable' : 'hidden-info'}`,
      onClick: () => this.openDeckInspector(index),
    });
    const graveyard = this.zoneCounterButton({
      label: '무덤',
      count: p.graveyard.length,
      icon: '†',
      description: '파괴되거나 죽은 카드가 놓이는 공개 영역',
      className: 'graveyard-button',
      onClick: () => this.openZoneInspector(index, 'graveyard'),
    });
    const exile = this.zoneCounterButton({
      label: '유폐',
      count: p.exile.length,
      icon: '◌',
      description: '무덤과 분리되어 일반적인 죽음·회수 효과를 피하는 영역',
      className: 'exile',
      onClick: () => this.openZoneInspector(index, 'exile'),
    });
    if (this.pendingTarget?.candidates.some(candidate => candidate.kind === 'card' && candidate.owner === index && candidate.zone === 'graveyard')) graveyard.classList.add('zone-has-targets');
    if (this.pendingTarget?.candidates.some(candidate => candidate.kind === 'card' && candidate.owner === index && candidate.zone === 'exile')) exile.classList.add('zone-has-targets');
    if (battleChoiceActive) {
      deckButton.disabled = true;
      graveyard.disabled = true;
      exile.disabled = true;
      deckButton.classList.add('interaction-muted');
      graveyard.classList.add('interaction-muted');
      exile.classList.add('interaction-muted');
    }
    const shownPowerCost = p.hero.power ? this.engine.effectiveHeroPowerCost(index) : 2;
    const powerWrap = this.el('div', 'hero-power-wrap');
    const powerName = p.hero.power?.name || '영웅 능력';
    const powerMode = index === 0 ? this.heroPowerInteractionMode(0) : 'inspect';
    const power = this.button('', async event => {
      event?.stopPropagation?.();
      if (this.pendingTarget || this.summonPlacement || this.activeActionSource || this.engine?.state?.selectedAttacker) return;
      if (index !== 0 || !playing || this.engine.state.actionLocked || this.engine.state.active !== 0 || !this.engine.canUseHeroPower(0)) {
        this.inspectHeroPower(index);
        return;
      }
      await this.activateHeroPower(index);
    }, `button hero-power-button hero-power-info-button interaction-${powerMode}`);
    power.append(
      this.el('span', 'hero-power-name', powerName),
      this.el('span', 'hero-power-cost', String(shownPowerCost)),
    );
    power.setAttribute?.('aria-label', `${powerName} · 비용 ${shownPowerCost}`);
    const powerIssues = index === 0 && this.engine?.heroPowerIssues ? this.engine.heroPowerIssues(0) : [];
    this.attachBattleQuickPeek(power, {
      name: powerName,
      type: 'heroPower',
      cost: shownPowerCost,
      text: p.hero.power?.text || '영웅 고유 능력입니다.',
    }, { owner: index, zone: 'heroPower', cost: shownPowerCost, issues: powerIssues });
    const powerReady = playing && index === 0 && !this.pendingTarget && !this.engine.state.actionLocked && this.engine.canUseHeroPower(0);
    const powerSourceActive = index === 0 && this.activeActionSource?.kind === 'heroPower';
    const powerUnavailable = index === 0 && !powerReady && !powerSourceActive;
    power.disabled = false;
    if (battleChoiceActive) power.classList.add('interaction-muted');
    power.setAttribute?.('aria-disabled', String(powerUnavailable));
    if (powerUnavailable) power.classList.add('is-disabled');
    if (index === 0 && powerUnavailable && powerIssues.length) {
      const blockedReason = this.el('span', 'hero-power-blocked-reason', shortPlayIssue(powerIssues[0]));
      blockedReason.title = powerIssues.join(' · ');
      blockedReason.setAttribute?.('aria-label', `영웅 능력 사용 불가: ${powerIssues.join(' ')}`);
      power.append(blockedReason);
    }
    power.title = index === 1
      ? '상대 영웅 능력 확인'
      : powerIssues.length ? `사용 불가 · ${powerIssues.join(' · ')}` : `${p.hero.power?.name || '영웅 능력'} 선택`;
    if (this.playPreview?.kind === 'heroPower' && index === 0) power.classList.add('active');
    if (powerReady) power.classList.add('action-ready');
    if (this.tutorial?.active && !this.tutorialResult && index === 0 && this.tutorial.step?.action === 'heroPower') power.classList.add('tutorial-highlight');
    const powerSupportsDrag = index === 0 && ['slot', 'target'].includes(powerMode);
    if ((powerReady || powerSourceActive) && powerSupportsDrag) {
      power.draggable = true;
      power.ondragstart = event => this.startBattleDrag(event, { kind: 'heroPower', owner: 0, mode: powerMode });
      power.ondragend = event => this.endBattleDrag(event);
    }
    powerWrap.append(power);
    if (this.playPreview?.kind === 'heroPower' && index === 0 && powerMode === 'slot') {
      const actionWrap = this.el('span', 'hero-power-inline-actions placement-active');
      const hint = this.el('span', 'hero-power-placement-hint', '소환할 칸을 선택');
      const cancelPower = this.button('×', event => {
        event?.stopPropagation?.();
        this.playPreview = null;
        this.render();
      }, 'inline-use-button hero-power-cancel');
      cancelPower.setAttribute?.('aria-label', `${powerName} 소환 위치 선택 취소`);
      actionWrap.append(hint, cancelPower);
      powerWrap.append(actionWrap);
    }
    const heroCommandCluster = this.el('div', 'hero-command-cluster');
    heroCommandCluster.append(hero, powerWrap);
    const resourceCluster = this.el('div', 'battle-resource-cluster');
    resourceCluster.append(this.renderManaGems(p, enemy), deckButton, graveyard, exile);
    if (sidebar && speech) head.append(speech);
    if (enemy) head.append(this.renderOpponentHandSummary(p.hand, this.engine.player(0).opponentHandRevealed === true), heroCommandCluster, resourceCluster);
    else head.append(heroCommandCluster, resourceCluster);
    return head;
  }

  positionGuideCard(owner = 0) {
    if (!this.engine || owner !== 0) return null;
    const preview = this.summonPlacement?.kind === 'card'
      ? this.summonPlacement
      : (this.playPreview?.kind === 'card' ? this.playPreview : null);
    if (!preview?.instanceId) return null;
    const entry = this.engine.player(owner)?.hand?.find(card => card.instanceId === preview.instanceId);
    const card = entry ? this.engine.card(entry.cardId) : null;
    return card?.type === 'unit' && positionSlotGuide(card, 1) ? card : null;
  }

  battleSlotNode(owner, slotIndex) {
    return this.root?.querySelector?.(`.player-zone[data-owner="${owner}"] .slot[data-slot-index="${slotIndex}"]`) || null;
  }

  clearPositionRelationPreview() {
    if (!this.root?.querySelectorAll) return;
    for (const node of this.root.querySelectorAll('.position-preview-source, .position-preview-positive, .position-preview-warning, .position-preview-enemy, .position-preview-neutral')) {
      node.classList.remove('position-preview-source', 'position-preview-positive', 'position-preview-warning', 'position-preview-enemy', 'position-preview-neutral');
    }
    for (const label of this.root.querySelectorAll('.position-relation-label')) label.remove?.();
    for (const slot of this.root.querySelectorAll('.slot[data-position-preview-title]')) delete slot.dataset.positionPreviewTitle;
    const overlay = this.root.querySelector('.battle-stage-connections');
    for (const line of overlay?.querySelectorAll?.('.position-preview-line') || []) line.remove?.();
  }

  addPositionRelationMarker(owner, slotIndex, { tone = 'neutral', label = '', title = '' } = {}) {
    const slot = this.battleSlotNode(owner, slotIndex);
    if (!slot) return null;
    const className = ({ positive: 'position-preview-positive', warning: 'position-preview-warning', enemy: 'position-preview-enemy', source: 'position-preview-source' })[tone] || 'position-preview-neutral';
    slot.classList.add(className);
    if (label) {
      for (const existing of slot.querySelectorAll?.('.position-relation-label') || []) existing.remove?.();
      const marker = this.el('span', `position-relation-label tone-${tone}`, label);
      marker.title = title || label;
      marker.setAttribute?.('aria-label', title || label);
      slot.append(marker);
    }
    if (title) slot.dataset.positionPreviewTitle = title;
    return slot;
  }

  drawPositionPreviewLine(sourceSlot, targetSlot, tone = 'positive') {
    const overlay = this.root?.querySelector?.('.battle-stage-connections');
    const stage = this.root?.querySelector?.('.battle-center-stage');
    if (!overlay || !stage || !sourceSlot?.getBoundingClientRect || !targetSlot?.getBoundingClientRect) return false;
    const stageRect = stage.getBoundingClientRect();
    const sourceRect = sourceSlot.getBoundingClientRect();
    const targetRect = targetSlot.getBoundingClientRect();
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', String(sourceRect.left + sourceRect.width / 2 - stageRect.left));
    line.setAttribute('y1', String(sourceRect.top + sourceRect.height / 2 - stageRect.top));
    line.setAttribute('x2', String(targetRect.left + targetRect.width / 2 - stageRect.left));
    line.setAttribute('y2', String(targetRect.top + targetRect.height / 2 - stageRect.top));
    line.setAttribute('class', `position-preview-line tone-${tone}`);
    overlay.append(line);
    return true;
  }

  showPositionRelationPreview(card, owner, slotIndex, unit = null) {
    if (!this.engine || !card || !Number.isInteger(slotIndex)) return false;
    this.clearPositionRelationPreview();
    const sourceSlot = this.addPositionRelationMarker(owner, slotIndex, { tone: 'source', label: '기준 칸', title: `${this.engine.controllerSlotNumber(owner, slotIndex)}번 칸을 기준으로 위치 효과를 표시합니다.` });
    if (!sourceSlot) return false;
    const mark = (targetOwner, targetIndex, tone, label, title = '') => {
      if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= (this.engine.player(targetOwner)?.board?.length || 0)) return null;
      const target = this.addPositionRelationMarker(targetOwner, targetIndex, { tone, label, title });
      if (target && target !== sourceSlot) this.drawPositionPreviewLine(sourceSlot, target, tone);
      return target;
    };
    const slotNumber = this.engine.controllerSlotNumber(owner, slotIndex);

    if (card.id === 'principia-missionary-joshua') {
      const adjacent = this.engine.controllerRelativeAdjacentSlots(owner, slotIndex);
      mark(owner, adjacent.left, 'positive', '왼쪽 +4·보호막', `${owner === 0 ? '내' : '상대'} 시점에서 바로 왼쪽 아군에게 공격력 +4와 보호막을 부여합니다.`);
      mark(owner, adjacent.right, 'positive', '오른쪽 +6·도발', `${owner === 0 ? '내' : '상대'} 시점에서 바로 오른쪽 아군에게 생명력 +6과 도발을 부여합니다.`);
      mark(1 - owner, slotIndex, 'enemy', '정면 냉각', '마주 보는 적 하수인에게 냉각을 부여합니다.');
      return true;
    }

    if (card.id === 'principia-engineer-heart-united-star') {
      const guide = UNITED_STAR_POSITION_LABELS[slotNumber];
      if (guide) {
        sourceSlot.querySelector?.('.position-relation-label')?.remove?.();
        this.addPositionRelationMarker(owner, slotIndex, { tone: 'source', label: guide.label, title: guide.title });
      }
      return true;
    }

    const requiredSlot = Number(card.engineerHeartSlot);
    if (!Number.isInteger(requiredSlot)) return true;
    const requiredIndex = this.engine.actualSlotForControllerNumber(owner, requiredSlot);
    const active = slotIndex === requiredIndex;
    if (!active) {
      mark(owner, requiredIndex, 'positive', `전용 ${requiredSlot}번`, `${requiredSlot}번 칸에 놓아야 위치 효과가 활성화됩니다.`);
      sourceSlot.classList.add('position-preview-warning');
      sourceSlot.querySelector?.('.position-relation-label')?.remove?.();
      this.addPositionRelationMarker(owner, slotIndex, { tone: 'warning', label: '효과 비활성', title: `${requiredSlot}번이 아닌 칸에서는 위치 효과가 발동하지 않습니다.` });
      return true;
    }

    const friendlyBoard = this.engine.player(owner).board;
    const isHeart = candidate => Boolean(candidate && this.engine.isEngineerHeartCard(candidate.cardId));
    const markHeart = (index, label, title = '') => {
      if (index === slotIndex || isHeart(friendlyBoard[index])) mark(owner, index, 'positive', label, title);
    };
    if (card.id === 'principia-engineer-heart-neon') {
      markHeart(slotIndex, '공격 +1');
      let cursor = this.engine.controllerRelativeAdjacentSlots(owner, slotIndex).right;
      while (cursor >= 0 && cursor < friendlyBoard.length) {
        if (isHeart(friendlyBoard[cursor])) markHeart(cursor, '공격 +1', '네온의 오른쪽에 있는 엔지니어 하트가 공격력 +1을 받습니다.');
        cursor = this.engine.controllerRelativeAdjacentSlots(owner, cursor).right;
      }
    } else if (card.id === 'principia-engineer-heart-spark') {
      mark(owner, slotIndex, 'positive', '공격 +1·속공', '2번 칸에서 공격력 +1과 속공을 얻습니다.');
    } else if (card.id === 'principia-engineer-heart-anchor') {
      markHeart(slotIndex, '피해 -1');
      const adjacent = this.engine.controllerRelativeAdjacentSlots(owner, slotIndex);
      if (isHeart(friendlyBoard[adjacent.left])) markHeart(adjacent.left, '피해 -1', '앵커와 인접한 엔지니어 하트가 받는 피해가 1 감소합니다.');
      if (isHeart(friendlyBoard[adjacent.right])) markHeart(adjacent.right, '피해 -1', '앵커와 인접한 엔지니어 하트가 받는 피해가 1 감소합니다.');
    } else if (card.id === 'principia-engineer-heart-beat') {
      const heartSlots = new Set([slotIndex]);
      friendlyBoard.forEach((candidate, index) => { if (isHeart(candidate)) heartSlots.add(index); });
      for (const heartSlot of heartSlots) mark(1 - owner, heartSlot, 'enemy', '추가 피해 위치', '이 칸의 적은 마주 보는 엔지니어 하트가 공격한 뒤 추가 피해를 받을 수 있습니다.');
    } else if (card.id === 'principia-engineer-heart-code') {
      friendlyBoard.forEach((candidate, index) => {
        if (candidate && this.engine.isEngineerHeartInCorrectSlot(candidate)) mark(owner, index, 'positive', '정위치 집계', '코드의 턴 종료 조건에 포함되는 정위치 엔지니어 하트입니다.');
      });
      mark(owner, slotIndex, 'positive', '정위치 집계');
    } else if (card.id === 'principia-engineer-heart-rose') {
      const technology = normalizeStatusState(this.engine.player(owner)?.hero?.statuses?.technologyProgress, 'technologyProgress')?.stacks || 0;
      const amount = technology >= 3 ? 2 : 1;
      friendlyBoard.forEach((candidate, index) => {
        if (candidate && this.engine.isEngineerHeartInCorrectSlot(candidate)) mark(owner, index, 'positive', `+${amount}/+${amount}`, '로제의 정위치 강화가 적용됩니다.');
      });
      mark(owner, slotIndex, 'positive', `+${amount}/+${amount}`);
    }
    return true;
  }

  attachPositionRelationPreview(node, card, owner, slotIndex, unit = null) {
    if (!node?.addEventListener || !card || (!Number.isInteger(Number(card.engineerHeartSlot)) && card.id !== 'principia-missionary-joshua' && card.id !== 'principia-engineer-heart-united-star')) return node;
    node.addEventListener('mouseenter', () => this.showPositionRelationPreview(card, owner, slotIndex, unit));
    node.addEventListener('mouseleave', () => this.clearPositionRelationPreview());
    node.addEventListener('focus', () => this.showPositionRelationPreview(card, owner, slotIndex, unit));
    node.addEventListener('blur', () => this.clearPositionRelationPreview());
    return node;
  }

  applyDragPositionGuides(payload) {
    if (!this.engine || payload?.kind !== 'card') return false;
    const entry = this.engine.player(0).hand.find(card => card.instanceId === payload.instanceId);
    const card = entry ? this.engine.card(entry.cardId) : null;
    if (!card || card.type !== 'unit') return false;
    let applied = false;
    for (const slot of this.root?.querySelectorAll?.('.player-zone[data-owner="0"] .slot.empty[data-slot-index]') || []) {
      const slotIndex = Number(slot.dataset.slotIndex);
      const slotNumber = this.engine.controllerSlotNumber(0, slotIndex);
      const guide = positionSlotGuide(card, slotNumber);
      if (!guide) continue;
      slot.classList.add(`drag-position-${guide.tone}`);
      const badge = this.el('span', `position-slot-guide drag-position-guide tone-${guide.tone}`, guide.label);
      badge.title = guide.title;
      slot.append(badge);
      applied = true;
    }
    return applied;
  }

  conditionalBattleTrackers(index) {
    if (!this.engine) return [];
    const player = this.engine.player(index);
    if (!player) return [];
    const trackers = [];
    const projectCard = player.project ? this.engine.card(player.project.cardId) : null;
    const projectId = projectCard?.id || null;
    const boardUnits = (player.board || []).filter(Boolean);
    const boardCount = boardUnits.length;
    const visibleHand = index === 0 || player.opponentHandRevealed === true;
    const technology = Math.max(0, Number(this.engine.statusStacks?.(player.hero?.statuses, 'technologyProgress')) || 0);
    const projectGoal = Math.max(1, Number(projectCard?.project?.goal) || 1);

    const add = tracker => {
      if (!tracker?.id || trackers.some(entry => entry.id === tracker.id)) return;
      trackers.push({ tone: 'neutral', icon: '•', ...tracker });
    };

    if ((player.deck?.length || 0) === 0 || Number(player.fatigue || 0) > 0) {
      const nextFatigue = Math.max(1, Number(player.fatigue || 0) + 1);
      add({
        id: 'fatigue', tone: 'danger', icon: '☠', label: '탈진', value: `다음 ${nextFatigue}`,
        title: `덱이 비었습니다. 다음 카드 뽑기에 실패하면 영웅이 탈진 피해 ${nextFatigue}를 받습니다.`,
      });
    }

    const heroHealingDone = Math.max(0, Number(player.stats?.heroHealingDone) || 0);
    const visibleBloodline = boardUnits.some(unit => this.engine.card(unit.cardId)?.tags?.includes('bloodline'))
      || (visibleHand && (player.hand || []).some(entry => this.engine.card(entry.cardId)?.tags?.includes('bloodline')));
    const bloodlineDeck = player.deckId === 'deck-bloodline' || projectId === 'bloodline-succession-rite';
    if (bloodlineDeck || visibleBloodline || heroHealingDone > 0 && projectId === 'bloodline-succession-rite') {
      add({
        id: 'bloodline-healing', tone: heroHealingDone >= 15 ? 'complete' : heroHealingDone >= 10 ? 'accent' : 'warning',
        icon: '♦', label: '혈족 회복', value: `${heroHealingDone}`,
        title: `이번 게임에서 이 영웅이 실제로 회복한 생명력은 ${heroHealingDone}입니다. 혈족의 후반 효과는 5·10·15 회복 구간에서 강화됩니다.`,
      });
    }

    if (projectId === 'emp-haran-hellscape') {
      const limit = Math.max(0, Number(projectCard?.project?.boardUnitLimit) || 1);
      add({
        id: 'hellscape', tone: boardCount >= limit ? 'warning' : 'accent', icon: '獄', label: '지옥도', value: `${boardCount}/${limit}`,
        title: `지옥도 효과가 적용 중입니다. 내 전장에는 하수인이 동시에 ${limit}체까지만 존재할 수 있고, 내 하수인은 도발을 얻습니다.`,
      });
    }

    const engineerHeartProject = projectId === 'principia-engineer-heart-stage';
    const engineerHeartUnits = boardUnits.filter(unit => this.engine.isEngineerHeartCard?.(unit.cardId));
    const correctEngineerHearts = engineerHeartUnits.filter(unit => this.engine.isEngineerHeartInCorrectSlot?.(unit)).length;
    const formation = Math.max(
      0,
      Number(player.project?.engineerHeartMembers?.length) || 0,
      Number(player.stats?.engineerHeartFormation) || 0,
      correctEngineerHearts,
    );
    if (engineerHeartProject || engineerHeartUnits.length > 0 || formation > 0) {
      add({
        id: 'engineer-heart', tone: technology >= 3 && formation >= 4 ? 'complete' : 'accent', icon: '★', label: '엔지니어 하트', value: `기술 ${technology}/3 · 멤버 ${formation}/4`,
        title: `기술 단계 ${technology}/3, 이번 게임에 전용 칸으로 소환한 서로 다른 엔지니어 하트 ${formation}/4입니다. 현재 전장의 정위치 멤버는 ${correctEngineerHearts}체입니다.`,
      });
    } else if (technology > 0 || projectId === 'principia-master-plan') {
      add({
        id: 'technology', tone: technology >= 3 ? 'complete' : 'accent', icon: '⚙', label: '기술 단계', value: `${technology}/3`,
        title: `현재 기술 단계는 ${technology}/3입니다. 기술 단계 조건을 가진 카드 효과에 사용됩니다.`,
      });
    }

    const clueUsed = Math.max(0, Number(player.stats?.clueRecordsUsed) || 0);
    if (projectId === 'neutral-case-board' || clueUsed > 0) {
      const goal = projectId === 'neutral-case-board' ? projectGoal : 3;
      add({
        id: 'clues', tone: clueUsed >= goal ? 'complete' : 'accent', icon: '⌕', label: '단서 사용', value: `${clueUsed}/${goal}`,
        title: `이번 게임에 사용한 단서 기록은 ${clueUsed}장입니다.${projectId === 'neutral-case-board' ? ` 사건판 정리는 ${goal}장 사용 시 완료됩니다.` : ''}`,
      });
    }

    const embersUsed = Math.max(0, Number(player.stats?.eternalFlamesCast) || 0);
    const emberInHand = visibleHand
      ? (player.hand || []).filter(entry => entry.cardId === 'krapadila-undying-ember').length
      : null;
    if (projectId === 'krapadila-eternal-brazier' || embersUsed > 0 || Number(emberInHand || 0) > 0) {
      const goal = projectId === 'krapadila-eternal-brazier' ? projectGoal : 4;
      const value = visibleHand ? `손 ${emberInHand} · 사용 ${embersUsed}/${goal}` : `사용 ${embersUsed}/${goal}`;
      add({
        id: 'embers', tone: embersUsed >= goal ? 'complete' : 'warning', icon: '♨', label: '불씨', value,
        title: visibleHand
          ? `손에 꺼지지 않는 불씨가 ${emberInHand}장 있고, 이번 게임에 ${embersUsed}회 사용했습니다.`
          : `상대가 이번 게임에 꺼지지 않는 불씨를 ${embersUsed}회 사용했습니다. 상대 손패의 불씨 수는 공개하지 않습니다.`,
      });
    }

    let specialVictory = null;
    for (const unit of boardUnits) {
      for (const equipment of unit.equipment || []) {
        const card = this.engine.card(equipment.cardId);
        const goal = Math.max(0, Number(card?.heroAttackWinGoal) || 0);
        if (!goal) continue;
        const progress = Math.max(0, Math.min(goal, Number(equipment.heroAttackCount) || 0));
        if (!specialVictory || progress / goal > specialVictory.progress / specialVictory.goal) {
          specialVictory = { card, progress, goal };
        }
      }
    }
    if (specialVictory) {
      add({
        id: 'special-victory', tone: specialVictory.progress + 1 >= specialVictory.goal ? 'danger' : 'warning', icon: '♛',
        label: specialVictory.card?.name || '특수 승리', value: `${specialVictory.progress}/${specialVictory.goal}`,
        title: `${specialVictory.card?.name || '특수 승리 효과'}의 진행도입니다. 장착 하수인이 상대 영웅을 ${specialVictory.goal}회 공격하면 승리합니다.`,
      });
    }

    const linkPairs = new Set();
    for (const unit of boardUnits) {
      for (const linkedId of unit.links || []) {
        linkPairs.add([String(unit.instanceId), String(linkedId)].sort().join('::'));
      }
    }
    if (linkPairs.size > 0) {
      add({
        id: 'links', tone: 'accent', icon: '∞', label: '연결', value: `${linkPairs.size}개`,
        title: `현재 이 플레이어의 전장에는 직접 연결 관계가 ${linkPairs.size}개 있습니다.`,
      });
    }

    return trackers;
  }

  renderConditionalBattleTrackers(index, enemy = false) {
    const trackers = this.conditionalBattleTrackers(index);
    if (!trackers.length) return null;
    const strip = this.el('div', `conditional-state-strip ${enemy ? 'enemy' : 'friendly'}`);
    strip.setAttribute?.('aria-label', `${enemy ? '상대' : '내'} 활성 상태`);
    strip.setAttribute?.('role', 'status');
    const visible = trackers.slice(0, 4);
    for (const tracker of visible) {
      const chip = this.el('span', `conditional-state-chip tone-${tracker.tone}`);
      chip.title = tracker.title || `${tracker.label} ${tracker.value}`;
      chip.setAttribute?.('aria-label', chip.title);
      chip.append(
        this.el('span', 'conditional-state-icon', tracker.icon || '•'),
        this.el('span', 'conditional-state-label', tracker.label),
        this.el('strong', 'conditional-state-value', tracker.value),
      );
      strip.append(chip);
    }
    if (trackers.length > visible.length) {
      const hidden = trackers.slice(visible.length);
      const more = this.el('span', 'conditional-state-chip conditional-state-more', `+${hidden.length}`);
      more.title = hidden.map(tracker => `${tracker.label} ${tracker.value}: ${tracker.title || ''}`).join('\n');
      more.setAttribute?.('aria-label', more.title);
      strip.append(more);
    }
    return strip;
  }

  renderPlayerZone(index, enemy, { showHead = true, showHand = true, showDecision = true } = {}) {
    const p = this.engine.player(index);
    const faction = this.playerFaction(index);
    const zone = this.el('section', `player-zone faction-${faction} ${this.engine.state.active === index && this.engine.state.phase === 'playing' && !this.engine.isGameOver() ? 'active-turn' : 'inactive-turn'} ${enemy ? 'enemy-zone' : 'human-zone'}`);
    zone.dataset.owner = String(index);
    zone.dataset.faction = faction;
    const spaceMetrics = resolveBattleSpaceMetrics(
      enemy ? 0 : p.hand.length,
      this.layoutProfile?.width || globalThis.innerWidth,
      this.layoutProfile?.height || globalThis.innerHeight,
      this.layoutProfile?.mode,
    );
    zone.style.setProperty?.('--battle-slot-width', `${spaceMetrics.slotWidth}px`);
    if (!enemy) {
      zone.style.setProperty?.('--battle-hand-row', `${spaceMetrics.handRowHeight}px`);
      zone.dataset.handLayout = spaceMetrics.mode;
    }
    const playing = !this.replaying && this.engine.state.phase === 'playing' && !this.engine.isGameOver();
    const mulliganActive = !this.replaying && this.engine.state.phase === 'mulligan' && !this.engine.state.mulligan.resolved[0];
    const selected = playing && this.engine.state.selectedAttacker ? this.findSelectedAttacker() : null;
    if (showHead && enemy) zone.append(this.renderPlayerHead(index, true));
    else if (showHead && !this.useSidebarPlayerCommand()) zone.append(this.renderPlayerHead(index, false));

    const projectArea = this.el('div', `project-area project-dock ${p.project ? 'occupied' : 'empty'}`);
    projectArea.append(this.el('span', 'project-area-label', 'PROJECT'));
    if (p.project) {
      const projectCard = this.engine.card(p.project.cardId);
      const goal = Math.max(1, Number(projectCard?.project?.goal) || 1);
      const progress = Math.min(goal, Math.max(0, Number(p.project.progress) || 0));
      const artUrl = this.safeAssetUrl(projectCard?.artUrl || projectCard?.imageUrl);
      const art = this.el('span', `project-dock-art ${artUrl ? 'has-art' : ''}`, artUrl ? '' : '▣');
      if (artUrl) {
        const crop = this.normalizeArtCrop(projectCard?.artCrop);
        art.style.backgroundImage = `url(${JSON.stringify(artUrl)})`;
        art.style.backgroundPosition = `${(crop.x * 100).toFixed(2)}% ${(crop.y * 100).toFixed(2)}%`;
      }
      const copy = this.el('span', 'project-dock-copy');
      copy.append(
        this.el('strong', '', projectCard?.name || '프로젝트'),
        this.el('small', '', p.project.completed ? '완료' : `${progress}/${goal}`),
      );
      const track = this.el('span', 'project-dock-track');
      const fill = this.el('span', 'project-dock-fill');
      fill.style.width = `${Math.round((progress / goal) * 100)}%`;
      track.append(fill);
      const info = this.el('span', 'project-dock-info', 'ⓘ');
      info.title = `${projectCard?.name || '프로젝트'} 전체 효과 확인`;
      projectArea.append(art, copy, track, info);
      projectArea.onclick = event => { event?.stopPropagation?.(); this.selectCardForInspection(projectCard, { instanceId: p.project.instanceId, owner: index, zone: 'project', anchorX: event?.clientX, anchorY: event?.clientY }); };
      projectArea.onkeydown = event => {
        if (!['Enter', ' '].includes(event.key)) return;
        event.preventDefault?.();
        this.selectCardForInspection(projectCard, { instanceId: p.project.instanceId, owner: index, zone: 'project' });
      };
      projectArea.setAttribute?.('role', 'button');
      projectArea.setAttribute?.('aria-label', `${projectCard?.name || '프로젝트'} · 진행도 ${progress}/${goal} · 클릭하여 전체 효과 확인`);
      projectArea.title = '클릭하여 프로젝트 효과와 진행 조건 확인';
      projectArea.tabIndex = 0;
      this.attachBattleQuickPeek(projectArea, projectCard, { owner: index, zone: 'project', entry: p.project, cost: projectCard?.cost });
      this.decoratePresentation(projectArea, p.project.instanceId);
    } else { projectArea.setAttribute?.('aria-hidden', 'true'); projectArea.title = ''; }
    zone.append(projectArea);
    const conditionalTrackers = this.renderConditionalBattleTrackers(index, enemy);
    if (conditionalTrackers) zone.append(conditionalTrackers);

    const slots = this.el('div', 'slots');
    const heroPowerPlacement = index === 0
      && this.playPreview?.kind === 'heroPower'
      && this.heroPowerInteractionMode(0) === 'slot';
    const activePositionGuideCard = index === 0 ? this.positionGuideCard(index) : null;
    p.board.forEach((unit, slotIndex) => {
      const slot = this.el('div', `slot ${unit ? '' : 'empty'}`);
      slot.dataset.slotIndex = String(slotIndex);
      const controllerSlotNumber = this.engine.controllerSlotNumber(index, slotIndex);
      const slotNumberBadge = this.el('span', 'battle-slot-number', String(controllerSlotNumber));
      slotNumberBadge.title = `${index === 0 ? '내' : '상대'} 시점 ${controllerSlotNumber}번 칸`;
      slot.append(slotNumberBadge);
      const positionGuide = !unit && activePositionGuideCard ? positionSlotGuide(activePositionGuideCard, controllerSlotNumber) : null;
      if (positionGuide) {
        slot.classList.add(`position-guide-${positionGuide.tone}`);
        const guideBadge = this.el('span', `position-slot-guide tone-${positionGuide.tone}`, positionGuide.label);
        guideBadge.title = positionGuide.title;
        guideBadge.setAttribute?.('aria-label', positionGuide.title);
        slot.append(guideBadge);
        slot.addEventListener?.('mouseenter', () => this.showPositionRelationPreview(activePositionGuideCard, index, slotIndex));
        slot.addEventListener?.('mouseleave', () => this.clearPositionRelationPreview());
      }
      if (unit) {
        const card = this.engine.card(unit.cardId);
        const unitRef = this.engine.targetRefForUnit(unit);
        const pendingUnit = this.pendingCandidate(unit.instanceId);
        const canSelectAttacker = playing && !this.pendingTarget && index === 0 && this.engine.state.active === 0 && !this.engine.state.actionLocked && this.engine.canUnitAttack(unit);
        const legalSelectedTargets = playing && !this.pendingTarget && selected && selected.owner !== index ? this.engine.legalAttackTargets(selected) : [];
        const canAttackSelectedTarget = Boolean(legalSelectedTargets.some(target => target.id === unitRef.id));
        let attackBlockedReason = '';
        if (selected && selected.owner !== index && !canAttackSelectedTarget) {
          if ((unit.tags || []).includes('stealth')) attackBlockedReason = '은신 중이라 공격 대상으로 선택할 수 없습니다.';
          else if (p.board.some(other => other && this.engine.hasActiveTaunt(other)) && !this.engine.hasActiveTaunt(unit)) attackBlockedReason = '도발 하수인을 먼저 공격해야 합니다.';
          else attackBlockedReason = '현재 이 하수인은 공격할 수 있는 대상이 아닙니다.';
        }
        const hasDeathEffect = (card.effects || []).some(effect => effect.trigger === 'onDeath');
        const node = this.cardElement(card, {
          attack: unit.attack,
          health: unit.health,
          maxHealth: unit.maxHealth,
          tags: unit.tags,
          deathEffect: hasDeathEffect,
          battlefieldUnit: true,
          instanceId: unit.instanceId,
          compact: true,
          clickable: true,
          onArtOpen: () => this.openCatalogArtViewer(card),
          onClick: async event => {
            if (this.pendingTarget) {
              if (pendingUnit) this.choosePendingTarget(unit.instanceId);
              return;
            }
            this.selectCardForInspection(card, { instanceId: unit.instanceId, owner: index, zone: 'board', anchorX: event?.clientX, anchorY: event?.clientY }, { render: false });
            const attacker = this.findSelectedAttacker();
            if (attacker?.instanceId === unit.instanceId) {
              this.cancelAttackSelection();
              return;
            }
            if (attacker && attacker.owner !== index) await this.performAttack(attacker.owner, unitRef);
            else if (index === 0 && canSelectAttacker) {
              this.playPreview = null;
              this.summonPlacement = null;
              this.combatPreview = null;
              this.engine.selectAttacker(0, unit.instanceId);
            } else this.render();
          },
        });
        this.attachBattleQuickPeek(node, card, { owner: index, zone: 'board', entry: unit, cost: card.cost });
        this.attachPositionRelationPreview(node, card, index, slotIndex, unit);
        if (Number.isInteger(Number(card.engineerHeartSlot))) {
          const correctPosition = this.engine.isEngineerHeartInCorrectSlot(unit);
          slot.classList.add(correctPosition ? 'engineer-heart-correct-position' : 'engineer-heart-wrong-position');
          const positionBadge = this.el('span', `engineer-heart-position-badge ${correctPosition ? 'active' : 'inactive'}`, correctPosition ? '정위치' : `전용 ${card.engineerHeartSlot}번`);
          positionBadge.title = correctPosition
            ? `${card.engineerHeartSlot}번 전용 칸에 있어 위치 효과가 활성화됩니다.`
            : `${card.engineerHeartSlot}번 전용 칸이 아니므로 위치 효과가 비활성화됩니다.`;
          slot.append(positionBadge);
        }
        node.dataset.instanceId = unit.instanceId;
        slot.dataset.instanceId = unit.instanceId;
        if (this.tutorial?.active && !this.tutorialResult) {
          const step = this.tutorial.step;
          if (index === 0 && ['attack', 'win'].includes(step?.action) && this.engine.canUnitAttack(unit)) slot.classList.add('tutorial-highlight');
          if (index === 1 && step?.target === 'enemy-unit') slot.classList.add('tutorial-highlight');
          if (index === 0 && step?.target === 'friendly-unit') slot.classList.add('tutorial-highlight-soft');
        }
        if (this.isLogFocused(unit.instanceId, unit.cardId)) slot.classList.add('log-focus-target');
        this.enableBattleDrop(node, { kind: 'target', id: unitRef.id });
        if (canSelectAttacker) {
          node.draggable = true;
          node.ondragstart = event => this.startBattleDrag(event, { kind: 'attacker', owner: 0, instanceId: unit.instanceId });
          node.ondragend = event => this.endBattleDrag(event);
        }
        const statusEntries = Object.entries(unit.statuses || {});
        const equipmentNames = (unit.equipment || []).map(entry => this.engine.card(entry.cardId)?.name).filter(Boolean);
        const linkedUnits = (unit.links || []).map(id => this.engine.findBoardUnit(id)).filter(Boolean);
        const linkedNames = linkedUnits.map(linked => this.engine.card(linked.cardId)?.name || linked.cardId);
        const linkCount = linkedUnits.length;
        const visibleKeywordTags = (unit.tags || []).filter(tag => COMBAT_TAG_VISUALS[tag]);
        const statusLine = node.querySelector('.status-line');
        statusLine.textContent = [
          ...visibleKeywordTags.map(tag => TAG_LABELS[tag] || tag),
          ...statusEntries.map(([id, value]) => formatStatus(id, value)).filter(Boolean),
          ...(equipmentNames.length ? [`장비 ${equipmentNames.length}`] : []),
          ...(linkCount ? [`연결 ${linkCount}`] : []),
        ].join(' · ');
        statusLine.title = [
          ...visibleCardTagLabels(unit.tags),
          ...statusEntries.map(([id,value]) => formatStatus(id, value, { compact: false })).filter(Boolean),
          ...equipmentNames.map(name => `장비: ${name}`),
          ...(linkCount ? [`직접 연결 ${linkCount}/${this.data.settings.maxLinksPerUnit || 2}: ${linkedNames.join(', ')}`] : []),
        ].join(' · ');
        const stateStrip = this.renderStatusStrip({ tags: unit.tags, statuses: unit.statuses, equipment: equipmentNames, links: linkedNames, compact: true, deathEffect: hasDeathEffect, maxItems: 4 });
        if (stateStrip.children?.length) node.append(stateStrip);
        const poisonForecast = unitPoisonForecast(unit);
        if (poisonForecast) {
          slot.classList.add('poison-threat');
          const poisonBadge = this.el('span', `poison-forecast ${poisonForecast.lethal ? 'lethal' : poisonForecast.blocked ? 'blocked' : ''}`, poisonForecast.lethal ? '☠ 중독사 예정' : `☠ ${poisonForecast.damage}`);
          poisonBadge.title = poisonForecast.text;
          slot.append(poisonBadge);
          if (poisonForecast.lethal) slot.classList.add('poison-doomed');
        }
        if (linkCount) slot.classList.add('connected');
        slot.append(node);
        if (attackBlockedReason) {
          slot.classList.add('attack-blocked');
          slot.title = attackBlockedReason;
          const blocked = this.el('span', 'attack-blocked-badge', attackBlockedReason.includes('도발') ? '도발 우선' : attackBlockedReason.includes('은신') ? '은신' : '공격 불가');
          blocked.title = attackBlockedReason;
          slot.append(blocked);
        }

        if ((unit.equipment || []).length) {
          const equipmentRow = this.el('div', 'equipment-row');
          for (const entry of unit.equipment) {
            const equipmentCard = this.engine.card(entry.cardId);
            const isPendingEquipment = Boolean(this.pendingCandidate(entry.instanceId));
            const equipmentGoal = Math.max(0, Number(equipmentCard?.heroAttackWinGoal) || 0);
            const equipmentLabel = equipmentGoal > 0
              ? `⚔ ${equipmentCard?.name || entry.cardId} ${Math.max(0, Number(entry.heroAttackCount) || 0)}/${equipmentGoal}`
              : `⚔ ${equipmentCard?.name || entry.cardId}`;
            const chip = this.button(equipmentLabel, () => {
              if (this.pendingTarget) {
                if (isPendingEquipment) this.choosePendingTarget(entry.instanceId);
                return;
              }
              if (equipmentCard) this.selectCardForInspection(equipmentCard, { instanceId: entry.instanceId, owner: index, zone: 'equipment', parentInstanceId: unit.instanceId }, { render: false });
              this.render();
            }, `equipment-chip ${isPendingEquipment ? 'targetable selection-target' : ''}`);
            chip.disabled = false;
            chip.title = equipmentCard?.name || entry.cardId;
            chip.setAttribute?.('aria-label', `장비 ${equipmentCard?.name || entry.cardId}`);
            this.enableBattleDrop(chip, { kind: 'target', id: entry.instanceId });
            equipmentRow.append(chip);
          }
          slot.append(equipmentRow);
        }

        this.decoratePresentation(slot, unit.instanceId);
        if (this.engine.state.selectedAttacker === unit.instanceId) slot.classList.add('selected');
        if (canSelectAttacker) slot.classList.add('attack-ready');
        if (canAttackSelectedTarget) {
          slot.classList.add('legal-attack-target');
          node.onmouseenter = () => this.updateCombatPreview(selected, unitRef);
          node.onmouseleave = () => this.clearCombatPreview();
        }
        if (pendingUnit) {
          slot.classList.add('targetable', 'selection-target');
          const targetNumber = this.pendingTarget.candidates.findIndex(candidate => candidate.id === unit.instanceId) + 1;
          if (targetNumber > 0) slot.append(this.el('span', 'target-order-badge', String(targetNumber)));
        }
        else if (canAttackSelectedTarget) slot.classList.add('targetable');
      } else {
        const slotRef = this.engine.targetRefForSlot(index, slotIndex);
        const pendingSlot = this.pendingCandidate(slotRef.id);
        this.enableBattleDrop(slot, { kind: 'slot', owner: index, slotIndex, id: slotRef.id });
        if (pendingSlot) {
          slot.classList.add('summon-target', 'targetable', 'selection-target', 'slot-actionable');
          slot.append(this.el('span', 'summon-slot-label', `소환 칸 ${slotIndex + 1}`));
          slot.onclick = event => { event?.stopPropagation?.(); this.choosePendingTarget(slotRef.id); };
        } else if (heroPowerPlacement) {
          slot.classList.add('summon-target', 'targetable', 'selection-target', 'slot-actionable', 'hero-power-summon-target');
          slot.append(this.el('span', 'summon-slot-label', `능력 소환 칸 ${slotIndex + 1}`));
          slot.onclick = event => { event?.stopPropagation?.(); this.confirmHeroPowerSummonSlot(slotIndex); };
        } else if (index === 0 && this.summonPlacement) {
          slot.classList.add('summon-target', 'targetable', 'slot-actionable');
          slot.append(this.el('span', 'summon-slot-label', `소환 칸 ${slotIndex + 1}`));
          slot.onclick = event => { event?.stopPropagation?.(); this.confirmSummonSlot(slotIndex); };
        }
      }
      slots.append(slot);
    });
    zone.append(slots);
    if (!enemy && showDecision && !this.useSidebarPlayerCommand()) zone.append(this.renderBattleDecisionRail({ sidebar: false }));

    if (!enemy && showHand) zone.append(this.renderPlayerHand(index));
    return zone;
  }


  renderPlayerHand(index = 0) {
    const p = this.engine.player(index);
    const spaceMetrics = resolveBattleSpaceMetrics(
      p.hand.length,
      this.layoutProfile?.width || globalThis.innerWidth,
      this.layoutProfile?.height || globalThis.innerHeight,
      this.layoutProfile?.mode,
    );
    const playing = !this.replaying && this.engine.state.phase === 'playing' && !this.engine.isGameOver();
    const mulliganActive = !this.replaying && this.engine.state.phase === 'mulligan' && !this.engine.state.mulligan.resolved[index];
  const handCount = Math.max(0, Math.min(10, p.hand.length));
  const hand = this.el('div', `hand hand-count-${handCount}`);
  hand.style.setProperty?.('--hand-count', String(handCount));
  hand.style.setProperty?.('--battle-hand-card-width', `${spaceMetrics.cardWidth}px`);
  hand.style.setProperty?.('--battle-hand-card-height', `${spaceMetrics.cardHeight}px`);
  hand.style.setProperty?.('--battle-hand-gap', `${spaceMetrics.gap}px`);
  hand.dataset.layoutMode = spaceMetrics.mode;
  const handView = sortHandViewEntries(p.hand, this.handSortPreference, {
    cardForEntry: entry => this.engine.card(entry.cardId),
    costForEntry: entry => this.engine.effectiveCardCost(index, entry),
  });
  hand.dataset.sortMode = this.handSortPreference;
  handView.forEach(({ entry, originalIndex, card }, displayIndex) => {
    const playIssues = playing ? this.engine.cardPlayIssues(index, originalIndex) : [];
    const canCommitAction = playing && this.engine.state.active === 0 && !this.engine.state.actionLocked;
    const playable = canCommitAction && playIssues.length === 0;
    const inspectable = playing && !this.pendingTarget && !this.summonPlacement;
    const selectableForMulligan = mulliganActive && !this.engine.state.actionLocked;
    const previewSelected = this.playPreview?.kind === 'card' && this.playPreview.instanceId === entry.instanceId;
    const actionSource = this.activeActionSource?.kind === 'card' && this.activeActionSource.instanceId === entry.instanceId;
    const placementSource = this.summonPlacement?.kind === 'card' && this.summonPlacement.instanceId === entry.instanceId;
    const node = this.cardElement(card, {
      cost: this.engine.effectiveCardCost(0, entry),
      attack: Number.isFinite(Number(entry.attack)) ? Number(entry.attack) : card.attack,
      health: Number.isFinite(Number(entry.health)) ? Number(entry.health) : card.health,
      instanceId: entry.instanceId,
      compact: true,
      handMinimal: true,
      clickable: inspectable || selectableForMulligan,
      disabled: canCommitAction ? !playable && !actionSource && !placementSource : false,
      onArtOpen: () => this.openCatalogArtViewer(card),
      onClick: event => {
        if (selectableForMulligan) {
          this.selectCardForInspection(card, { instanceId: entry.instanceId, owner: 0, zone: 'hand', anchorX: event?.clientX, anchorY: event?.clientY }, { render: false });
          this.toggleMulliganCard(entry.instanceId);
        } else if (inspectable) {
          this.selectCardForInspection(card, { instanceId: entry.instanceId, owner: 0, zone: 'hand', anchorX: event?.clientX, anchorY: event?.clientY }, { render: false });
          if (canCommitAction) {
            this.heroInspector = null;
            this.heroPowerInspector = null;
            this.summonPlacement = null;
            this.playPreview = { kind: 'card', instanceId: entry.instanceId };
            this.engine.state.selectedAttacker = null;
          } else this.playPreview = null;
          this.render();
        }
      },
    });
    this.attachBattleQuickPeek(node, card, { owner: index, zone: 'hand', entry, cost: this.engine.effectiveCardCost(index, entry), issues: playIssues });
    node.ondblclick = event => {
      if (!inspectable || !playable) return;
      event?.preventDefault?.();
      event?.stopPropagation?.();
      this.prepareCardPreview(entry.instanceId);
    };
    node.dataset.handInstanceId = entry.instanceId;
    node.dataset.handOriginalIndex = String(originalIndex);
    node.dataset.handDisplayIndex = String(displayIndex);
    if (this.tutorial?.active && !this.tutorialResult && this.tutorial.step?.cardId === card.id) node.classList.add('tutorial-highlight');
    const handCenter = (p.hand.length - 1) / 2;
    const handOffset = displayIndex - handCenter;
    const spreadByCount = [0, 0, 22, 38, 54, 66, 74, 78, 80, 82, 84];
    const spread = spreadByCount[Math.max(0, Math.min(10, p.hand.length))] || 0;
    const handLeft = p.hand.length <= 1 ? 50 : 50 + (handOffset / handCenter) * (spread / 2);
    const handAngle = Math.max(-7, Math.min(7, handOffset * 1.45));
    const normalizedDistance = handCenter > 0 ? Math.abs(handOffset) / handCenter : 0;
    const handLift = Math.round(normalizedDistance * 10);
    if (node.style?.setProperty) {
      node.style.setProperty('--hand-left', `${handLeft.toFixed(3)}%`);
      node.style.setProperty('--hand-angle', `${handAngle.toFixed(2)}deg`);
      node.style.setProperty('--hand-lift', `${handLift}px`);
      node.style.setProperty('--hand-z', String(30 + displayIndex));
    } else if (node.style) {
      node.style['--hand-left'] = `${handLeft.toFixed(3)}%`;
      node.style['--hand-angle'] = `${handAngle.toFixed(2)}deg`;
      node.style['--hand-lift'] = `${handLift}px`;
      node.style['--hand-z'] = String(30 + displayIndex);
    }
    if (playable) node.classList.add('playable-card');
    else if (canCommitAction) {
      node.classList.add('unplayable-card');
      const firstIssue = playIssues[0] || '사용할 수 없습니다.';
      const reason = this.el('span', 'card-blocked-reason', shortPlayIssue(firstIssue));
      reason.title = playIssues.join(' · ');
      reason.setAttribute?.('aria-label', `사용 불가: ${playIssues.join(' ')}`);
      node.append(reason);
      node.title = playIssues.join('\n');
    }
    if (previewSelected || placementSource) node.classList.add('preview-selected');
    if (actionSource) node.classList.add('action-source');
    if (placementSource) node.classList.add('placement-source');
    if (this.mulliganSelection.has(entry.instanceId)) node.classList.add('mulligan-selected');
    if (selectableForMulligan && scoreMulliganCard(this.engine, 0, entry) < 1) {
      node.classList.add('mulligan-recommended');
      node.append(this.el('span', 'mulligan-recommendation-badge', '교체 추천'));
    }
    if (playable || actionSource || placementSource) {
      node.draggable = true;
      node.ondragstart = event => this.startBattleDrag(event, { kind: 'card', instanceId: entry.instanceId });
      node.ondragend = event => this.endBattleDrag(event);
    }
    if (previewSelected) {
      const actions = this.el('span', 'card-inline-actions');
      const actionLabel = card.type === 'unit' ? '소환' : card.type === 'project' ? '착수' : '사용';
      const use = this.button(actionLabel, event => {
        event?.stopPropagation?.();
        this.confirmPlayPreview();
      }, 'inline-use-button card-inline-use');
      use.disabled = !playable;
      if (playIssues?.length) use.title = playIssues.join(' · ');
      const cancel = this.button('×', event => {
        event?.stopPropagation?.();
        this.playPreview = null;
        this.render();
      }, 'inline-use-button card-inline-cancel');
      cancel.setAttribute?.('aria-label', `${card.name} 선택 취소`);
      actions.append(use, cancel);
      node.append(actions);
    } else if (placementSource) {
      const cancel = this.button('취소', event => {
        event?.stopPropagation?.();
        this.cancelSummonPlacement();
      }, 'inline-use-button card-inline-use cancel');
      node.append(cancel);
    }
    hand.append(node);
  });
  return hand;
  }

  findSelectedAttacker() {
    for (const p of this.engine.state.players) {
      const unit = p.board.find(u => u?.instanceId === this.engine.state.selectedAttacker);
      if (unit) return unit;
    }
    return null;
  }

  touchDeck(deck) {
    if (!deck || deck.official) return false;
    deck.updatedAt = new Date().toISOString();
    if (!deck.createdAt) deck.createdAt = deck.updatedAt;
    return true;
  }

  async copyDeckList(deck) {
    if (!deck) return false;
    const text = formatDeckShareText(this.data, deck);
    try {
      if (globalThis.navigator?.clipboard?.writeText) await globalThis.navigator.clipboard.writeText(text);
      else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.append(textarea);
        textarea.select();
        if (!document.execCommand?.('copy')) throw new Error('클립보드 복사를 지원하지 않는 브라우저입니다.');
        textarea.remove();
      }
      this.deckEditorMessage = { type: 'success', text: `「${deck.name}」 덱 목록을 복사했습니다.` };
      this.render();
      return true;
    } catch (error) {
      this.deckEditorMessage = { type: 'error', text: `덱 목록을 복사하지 못했습니다: ${error?.message || error}` };
      this.render();
      return false;
    }
  }

  canvasTextLines(ctx, value, maxWidth) {
    const text = String(value ?? '').replace(/\r/g, '');
    const lines = [];
    for (const paragraph of text.split('\n')) {
      if (!paragraph) {
        lines.push('');
        continue;
      }
      let line = '';
      for (const character of paragraph) {
        const candidate = `${line}${character}`;
        if (line && ctx.measureText(candidate).width > maxWidth) {
          lines.push(line.trimEnd());
          line = character.trimStart();
        } else line = candidate;
      }
      if (line || !lines.length) lines.push(line.trimEnd());
    }
    return lines.length ? lines : [''];
  }

  drawCanvasTextLines(ctx, lines, x, y, lineHeight, { maxLines = Infinity, ellipsis = false } = {}) {
    const visible = lines.slice(0, Math.max(0, maxLines));
    if (ellipsis && lines.length > visible.length && visible.length) {
      visible[visible.length - 1] = `${visible[visible.length - 1].replace(/[.…]+$/u, '')}…`;
    }
    visible.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
    return visible.length * lineHeight;
  }

  loadDeckShareImage(value) {
    const url = this.safeAssetUrl(value);
    if (!url || typeof Image === 'undefined') return Promise.resolve(null);
    return new Promise(resolve => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = url;
    });
  }

  drawDeckShareCoverImage(ctx, image, x, y, width, height, crop) {
    if (!ctx || !image?.naturalWidth || !image?.naturalHeight) return false;
    const safeCrop = this.normalizeArtCrop(crop);
    const baseScale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const scale = baseScale * safeCrop.zoom;
    const drawnWidth = image.naturalWidth * scale;
    const drawnHeight = image.naturalHeight * scale;
    const offsetX = (width - drawnWidth) * safeCrop.x;
    const offsetY = (height - drawnHeight) * safeCrop.y;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    ctx.drawImage(image, x + offsetX, y + offsetY, drawnWidth, drawnHeight);
    ctx.restore();
    return true;
  }

  deckShareFactionAccent(deck) {
    const faction = inferDeckFaction(deck) || 'neutral';
    return {
      faction,
      accent: ({ empire: '#c9a45f', tower: '#7499c8', cult: '#a46bbb', principia: '#5ca6a0', neutral: '#a99f91' })[faction] || '#a99f91',
    };
  }

  buildCompactDeckShareCanvas(deck) {
    if (!deck || typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 1400;
    canvas.height = 1600;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return null;
    const { faction, accent } = this.deckShareFactionAccent(deck);
    const hero = resolveDeckHero(deck, this.data);
    const rows = deckShareRows(this.data, deck);
    const summary = deckCompositionSummary(this.data, deck);
    const total = rows.reduce((sum, entry) => sum + entry.count, 0);
    const background = ctx.createLinearGradient?.(0, 0, 1400, 1600);
    if (background) {
      background.addColorStop(0, '#171221');
      background.addColorStop(1, '#09070e');
      ctx.fillStyle = background;
    } else ctx.fillStyle = '#100c18';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, canvas.width, 18);
    ctx.fillStyle = 'rgba(255,255,255,.055)';
    ctx.fillRect(64, 66, 1272, 1468);
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(64, 66, 1272, 1468);

    ctx.fillStyle = '#f3eadb';
    ctx.font = '700 58px system-ui, sans-serif';
    ctx.fillText(String(deck.name || '이름 없는 덱').slice(0, 28), 108, 150);
    ctx.fillStyle = accent;
    ctx.font = '700 25px system-ui, sans-serif';
    ctx.fillText(`${FACTION_LABELS[faction] || faction} · ${hero?.name || '영웅 없음'}`, 110, 202);
    ctx.fillStyle = '#c9bdad';
    ctx.font = '500 22px system-ui, sans-serif';
    ctx.fillText(`${total}/${this.data.settings.maxDeckSize}장 · 평균 비용 ${summary.averageCost.toFixed(2)} · 서로 다른 카드 ${summary.uniqueCards}종`, 110, 242);

    ctx.fillStyle = 'rgba(0,0,0,.24)';
    ctx.fillRect(104, 286, 1192, 930);
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.strokeRect(104, 286, 1192, 930);
    ctx.fillStyle = '#efe5d4';
    ctx.font = '700 27px system-ui, sans-serif';
    ctx.fillText('덱 목록', 128, 334);

    const perColumn = Math.max(1, Math.ceil(rows.length / 2));
    const columnWidth = 560;
    const rowHeight = Math.min(52, Math.floor(820 / Math.max(1, perColumn)));
    rows.forEach((entry, index) => {
      const column = Math.floor(index / perColumn);
      const row = index % perColumn;
      const x = 132 + column * 586;
      const y = 384 + row * rowHeight;
      ctx.fillStyle = row % 2 === 0 ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.012)';
      ctx.fillRect(x - 12, y - 30, columnWidth, Math.max(38, rowHeight - 3));
      ctx.fillStyle = accent;
      ctx.font = `700 23px ${identityFont}`;
      ctx.fillText(String(entry.card.cost), x, y);
      ctx.fillStyle = '#f4ecdf';
      ctx.font = '600 22px system-ui, sans-serif';
      const maxName = entry.card.name.length > 20 ? `${entry.card.name.slice(0, 19)}…` : entry.card.name;
      ctx.fillText(maxName, x + 42, y);
      ctx.fillStyle = '#cfc2b0';
      ctx.font = '700 21px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`×${entry.count}`, x + columnWidth - 28, y);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = '#efe5d4';
    ctx.font = '700 27px system-ui, sans-serif';
    ctx.fillText('마나 곡선', 112, 1284);
    const chartX = 130;
    const chartY = 1450;
    const chartWidth = 1138;
    const gap = 16;
    const barWidth = (chartWidth - gap * 7) / 8;
    const maxCurve = Math.max(1, ...summary.curve);
    summary.curve.forEach((count, index) => {
      const height = Math.max(8, Math.round((count / maxCurve) * 120));
      const x = chartX + index * (barWidth + gap);
      ctx.fillStyle = 'rgba(255,255,255,.08)';
      ctx.fillRect(x, chartY - 124, barWidth, 124);
      ctx.fillStyle = accent;
      ctx.fillRect(x, chartY - height, barWidth, height);
      ctx.fillStyle = '#f2e8d8';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(count), x + barWidth / 2, chartY - height - 12);
      ctx.fillStyle = '#bfb2a2';
      ctx.font = '600 18px system-ui, sans-serif';
      ctx.fillText(index === 7 ? '7+' : String(index), x + barWidth / 2, chartY + 30);
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8f8376';
    ctx.font = '500 17px system-ui, sans-serif';
    ctx.fillText('마기의 나라 TCG · 덱 공유 이미지 · 간단 보기', 108, 1510);
    return canvas;
  }

  detailedDeckShareEntries(deck, measureContext) {
    const cardWidth = 1460;
    const artWidth = 320;
    const textWidth = cardWidth - artWidth - 82;
    measureContext.font = '500 24px system-ui, sans-serif';
    return deckShareRows(this.data, deck).map(entry => {
      const text = entry.card.text || '별도의 효과 없음.';
      const lines = this.canvasTextLines(measureContext, text, textWidth);
      const statsSpace = entry.card.type === 'unit' ? 50 : 12;
      const height = Math.max(284, 150 + lines.length * 33 + statsSpace);
      return { ...entry, text, lines, height };
    });
  }

  async deckShareArtAssets(deck, entries) {
    const hero = resolveDeckHero(deck, this.data);
    const cardPairs = await Promise.all(entries.map(async entry => [entry.card.id, await this.loadDeckShareImage(entry.card.artUrl || entry.card.imageUrl)]));
    return {
      hero,
      heroImage: await this.loadDeckShareImage(hero?.portraitUrl),
      cardImages: new Map(cardPairs),
    };
  }

  drawDetailedDeckShareHeader(ctx, canvas, deck, assets, accent, faction, pageIndex, pageCount) {
    const hero = assets.hero;
    const summary = deckCompositionSummary(this.data, deck);
    const total = (deck.cards || []).reduce((sum, row) => sum + Number(row.count || 0), 0);
    ctx.fillStyle = '#f3eadb';
    ctx.font = '800 54px system-ui, sans-serif';
    const titleLines = this.canvasTextLines(ctx, deck.name || '이름 없는 덱', 1120).slice(0, 2);
    this.drawCanvasTextLines(ctx, titleLines, 86, 104, 62, { maxLines: 2, ellipsis: true });
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText(pageCount > 1 ? `${pageIndex + 1} / ${pageCount}` : '상세 카드 보기', canvas.width - 86, 104);
    ctx.textAlign = 'left';

    const heroY = titleLines.length > 1 ? 215 : 160;
    const portraitX = 86;
    const portraitY = heroY;
    const portraitW = 178;
    const portraitH = 184;
    ctx.fillStyle = 'rgba(255,255,255,.055)';
    ctx.fillRect(portraitX, portraitY, portraitW, portraitH);
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.strokeRect(portraitX, portraitY, portraitW, portraitH);
    if (!this.drawDeckShareCoverImage(ctx, assets.heroImage, portraitX, portraitY, portraitW, portraitH, hero?.portraitCrop)) {
      ctx.fillStyle = accent;
      ctx.font = '800 72px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(hero?.name || '?').slice(0, 1), portraitX + portraitW / 2, portraitY + 116);
      ctx.textAlign = 'left';
    }

    const infoX = 294;
    ctx.fillStyle = accent;
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(`${FACTION_LABELS[faction] || faction} · ${hero?.name || '영웅 없음'}`, infoX, heroY + 34);
    ctx.fillStyle = '#f2e9dc';
    ctx.font = '750 24px system-ui, sans-serif';
    ctx.fillText(hero?.power ? `${hero.power.name} · ${hero.power.cost}코스트` : '영웅 능력 없음', infoX, heroY + 76);
    ctx.fillStyle = '#cfc3b5';
    ctx.font = '500 21px system-ui, sans-serif';
    const powerLines = this.canvasTextLines(ctx, hero?.power?.text || '선택한 영웅의 능력 정보가 없습니다.', 740);
    this.drawCanvasTextLines(ctx, powerLines, infoX, heroY + 112, 28, { maxLines: 3, ellipsis: true });

    const statX = 1110;
    ctx.fillStyle = 'rgba(0,0,0,.24)';
    ctx.fillRect(statX, heroY, 404, 184);
    ctx.strokeStyle = 'rgba(255,255,255,.1)';
    ctx.strokeRect(statX, heroY, 404, 184);
    ctx.fillStyle = '#eee5d8';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(`${total}/${this.data.settings.maxDeckSize}장`, statX + 28, heroY + 42);
    ctx.fillText(`서로 다른 카드 ${summary.uniqueCards}종`, statX + 28, heroY + 82);
    ctx.fillText(`평균 비용 ${summary.averageCost.toFixed(2)}`, statX + 28, heroY + 122);
    ctx.fillStyle = '#9e9286';
    ctx.font = '500 17px system-ui, sans-serif';
    ctx.fillText('일러스트 · 능력치 · 전체 카드 텍스트', statX + 28, heroY + 157);
    return heroY + 232;
  }

  drawDetailedDeckShareCard(ctx, entry, image, x, y, width, accent) {
    const { card, count, lines, height } = entry;
    const artX = x + 18;
    const artY = y + 18;
    const artWidth = 320;
    const artHeight = height - 36;
    ctx.fillStyle = 'rgba(255,255,255,.046)';
    ctx.fillRect(x, y, width, height);
    ctx.strokeStyle = (card.tags || []).includes('lead') ? 'rgba(150,232,255,.65)' : (card.tags || []).includes('unique') ? 'rgba(240,209,141,.52)' : 'rgba(255,255,255,.13)';
    ctx.lineWidth = (card.tags || []).includes('lead') ? 4 : 2;
    ctx.strokeRect(x, y, width, height);

    ctx.fillStyle = 'rgba(8,7,13,.72)';
    ctx.fillRect(artX, artY, artWidth, artHeight);
    if (!this.drawDeckShareCoverImage(ctx, image, artX, artY, artWidth, artHeight, card.artCrop)) {
      const symbol = card.type === 'unit' ? '◆' : card.type === 'equipment' ? '⚔' : card.type === 'project' ? '▣' : '✦';
      ctx.fillStyle = accent;
      ctx.font = '800 86px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(symbol, artX + artWidth / 2, artY + artHeight / 2 + 30);
      ctx.textAlign = 'left';
    }

    const textX = artX + artWidth + 34;
    const textRight = x + width - 28;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(textX + 30, y + 48, 29, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b0910';
    ctx.font = '900 27px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(card.cost ?? 0), textX + 30, y + 58);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#f5ecdf';
    ctx.font = '800 30px system-ui, sans-serif';
    const nameLines = this.canvasTextLines(ctx, card.name || '이름 없는 카드', textRight - (textX + 84)).slice(0, 2);
    this.drawCanvasTextLines(ctx, nameLines, textX + 76, y + 48, 34, { maxLines: 2, ellipsis: true });
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f1dfbd';
    ctx.font = '800 25px system-ui, sans-serif';
    ctx.fillText(`×${count}`, textRight, y + 48);
    ctx.textAlign = 'left';

    const metaY = y + (nameLines.length > 1 ? 108 : 88);
    const meta = [CARD_TYPE_LABELS[card.type] || card.type];
    if ((card.tags || []).includes('lead')) meta.push('주역');
    if ((card.tags || []).includes('unique')) meta.push('유일');
    ctx.fillStyle = '#a99e91';
    ctx.font = '650 19px system-ui, sans-serif';
    ctx.fillText(meta.filter(Boolean).join(' · '), textX, metaY);

    ctx.fillStyle = '#dfd5c8';
    ctx.font = '500 24px system-ui, sans-serif';
    const textY = metaY + 42;
    this.drawCanvasTextLines(ctx, lines, textX, textY, 33);

    if (card.type === 'unit') {
      const statsY = y + height - 28;
      ctx.font = '900 25px system-ui, sans-serif';
      ctx.fillStyle = '#ff8e87';
      ctx.fillText(`공격력 ${card.attack ?? 0}`, textX, statsY);
      ctx.fillStyle = '#8ee39d';
      ctx.fillText(`생명력 ${card.health ?? 0}`, textX + 174, statsY);
    }
  }

  async buildDetailedDeckShareCanvases(deck, layout = 'single') {
    if (!deck || typeof document === 'undefined') return [];
    const scratch = document.createElement('canvas');
    const measureContext = scratch.getContext?.('2d');
    if (!measureContext) return [];
    const entries = this.detailedDeckShareEntries(deck, measureContext);
    const assets = await this.deckShareArtAssets(deck, entries);
    const { faction, accent } = this.deckShareFactionAccent(deck);
    const cardGap = 22;
    const headerAllowance = 500;
    const footerAllowance = 86;
    const maxPageContent = 2760;
    const pages = [];
    if (layout === 'pages') {
      let current = [];
      let currentHeight = 0;
      for (const entry of entries) {
        const nextHeight = currentHeight + (current.length ? cardGap : 0) + entry.height;
        if (current.length && nextHeight > maxPageContent) {
          pages.push(current);
          current = [];
          currentHeight = 0;
        }
        current.push(entry);
        currentHeight += (current.length > 1 ? cardGap : 0) + entry.height;
      }
      if (current.length || !pages.length) pages.push(current);
    } else pages.push(entries);

    return pages.map((pageEntries, pageIndex) => {
      const cardsHeight = pageEntries.reduce((sum, entry, index) => sum + entry.height + (index ? cardGap : 0), 0);
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = Math.max(900, headerAllowance + cardsHeight + footerAllowance);
      const ctx = canvas.getContext?.('2d');
      if (!ctx) return null;
      const gradient = ctx.createLinearGradient?.(0, 0, canvas.width, canvas.height);
      if (gradient) {
        gradient.addColorStop(0, '#171221');
        gradient.addColorStop(1, '#08070d');
        ctx.fillStyle = gradient;
      } else ctx.fillStyle = '#100c18';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, canvas.width, 18);
      ctx.fillStyle = 'rgba(255,255,255,.038)';
      ctx.fillRect(54, 54, canvas.width - 108, canvas.height - 108);
      ctx.strokeStyle = 'rgba(255,255,255,.13)';
      ctx.lineWidth = 2;
      ctx.strokeRect(54, 54, canvas.width - 108, canvas.height - 108);
      let y = this.drawDetailedDeckShareHeader(ctx, canvas, deck, assets, accent, faction, pageIndex, pages.length);
      for (const entry of pageEntries) {
        this.drawDetailedDeckShareCard(ctx, entry, assets.cardImages.get(entry.card.id), 70, y, 1460, accent);
        y += entry.height + cardGap;
      }
      ctx.fillStyle = '#8f8376';
      ctx.font = '500 18px system-ui, sans-serif';
      ctx.fillText(`마기의 나라 TCG · 덱 공유 이미지 · 상세 카드 보기${pages.length > 1 ? ` · ${pageIndex + 1}/${pages.length}` : ''}`, 82, canvas.height - 42);
      return canvas;
    }).filter(Boolean);
  }

  canvasBlob(canvas, type = 'image/png', quality = undefined) {
    return new Promise((resolve, reject) => {
      if (!canvas) return reject(new Error('이미지 캔버스를 만들지 못했습니다.'));
      if (canvas.toBlob) {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('이미지 인코딩에 실패했습니다.')), type, quality);
        return;
      }
      try {
        const dataUrl = canvas.toDataURL(type);
        const binary = atob(dataUrl.split(',')[1] || '');
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        resolve(new Blob([bytes], { type }));
      } catch (error) {
        reject(error);
      }
    });
  }

  saveDeckShareBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body?.append?.(link);
    link.click();
    link.remove?.();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  async downloadDeckShareImage(deck) {
    if (!deck || this.deckShareExporting) return false;
    this.deckShareExporting = true;
    this.deckEditorMessage = { type: 'success', text: `「${deck.name}」 덱 이미지를 만드는 중입니다…` };
    this.render();
    const safeName = String(deck.name || deck.id).replace(/[^0-9A-Za-z가-힣_-]+/g, '-').replace(/-+/g, '-');
    try {
      const detailed = this.deckShareStyle === 'detailed';
      const canvases = detailed
        ? await this.buildDetailedDeckShareCanvases(deck, this.deckShareLayout)
        : [this.buildCompactDeckShareCanvas(deck)].filter(Boolean);
      if (!canvases.length) throw new Error('이 브라우저에서는 덱 이미지를 만들 수 없습니다.');
      for (let index = 0; index < canvases.length; index += 1) {
        const blob = await this.canvasBlob(canvases[index]);
        const pageSuffix = canvases.length > 1 ? `-${String(index + 1).padStart(2, '0')}` : '';
        const styleSuffix = detailed ? '-detailed' : '-compact';
        this.saveDeckShareBlob(blob, `magia-tcg-deck-${safeName}${styleSuffix}${pageSuffix}.png`);
        if (canvases.length > 1) await new Promise(resolve => setTimeout(resolve, 140));
      }
      this.deckEditorMessage = {
        type: 'success',
        text: `「${deck.name}」 덱 이미지를 ${canvases.length > 1 ? `${canvases.length}장으로` : '저장했습니다.'}${canvases.length > 1 ? ' 저장했습니다.' : ''}`,
      };
      return true;
    } catch (error) {
      this.deckEditorMessage = { type: 'error', text: `덱 이미지를 저장하지 못했습니다: ${error?.message || error}` };
      return false;
    } finally {
      this.deckShareExporting = false;
      this.render();
    }
  }

  deckEditorMetrics(deck) {
    const typeOrder = ['unit', 'spell', 'project', 'equipment'];
    const typeRank = new Map(typeOrder.map((type, index) => [type, index]));
    const sortedRows = [...(deck?.cards || [])].sort((left, right) => {
      const a = this.data.cards.find(card => card.id === left.cardId);
      const b = this.data.cards.find(card => card.id === right.cardId);
      return (typeRank.get(a?.type) ?? 99) - (typeRank.get(b?.type) ?? 99)
        || Number(a?.cost || 0) - Number(b?.cost || 0)
        || String(a?.name || '').localeCompare(String(b?.name || ''), 'ko');
    });
    const total = (deck?.cards || []).reduce((sum, row) => sum + row.count, 0);
    const leadCount = countTaggedCardsInDeck(this.data, deck, 'lead');
    const countLimitFor = card => (card.tags || []).includes('unique') ? this.data.settings.uniqueCopies : this.data.settings.maxCopies;
    const canAddCard = (card, current = 0) => !deck?.official
      && cardAllowedInDeck(card, deck)
      && current < countLimitFor(card)
      && total < this.data.settings.maxDeckSize
      && (!(card.tags || []).includes('lead') || leadCount < this.data.settings.maxLeadCards);
    return { typeOrder, typeRank, sortedRows, total, leadCount, countLimitFor, canAddCard, isOfficial: Boolean(deck?.official) };
  }

  buildDeckValidationStrip(deck) {
    const errors = validateDeck(deck, this.data);
    const total = (deck?.cards || []).reduce((sum, row) => sum + row.count, 0);
    const leadCount = countTaggedCardsInDeck(this.data, deck, 'lead');
    return this.el(
      'div',
      `deck-validation-strip ${errors.length ? 'error' : 'success'}`,
      errors.length ? errors.join(' ') : `사용 가능 · ${FACTION_LABELS[inferDeckFaction(deck)] || inferDeckFaction(deck)} · ${total}/${this.data.settings.maxDeckSize}장 · 주역 ${leadCount}/${this.data.settings.maxLeadCards}`,
    );
  }

  buildDeckCompactStats(deck) {
    const summary = deckCompositionSummary(this.data, deck);
    const compactStats = this.el('div', 'deck-summary-compact-badges');
    compactStats.append(
      this.el('span', 'badge', `평균 ${summary.averageCost.toFixed(1)}`),
      this.el('span', 'badge', `하수인 ${summary.typeCounts.unit}`),
      this.el('span', 'badge', `주문 ${summary.typeCounts.spell}`),
      this.el('span', 'badge', `프로젝트 ${summary.typeCounts.project}`),
    );
    return compactStats;
  }

  buildDeckSummaryDetails(deck, open = false) {
    const details = this.el('details', 'deck-summary-details');
    details.open = Boolean(open);
    details.append(this.el('summary', '', '구성 요약과 마나 곡선'), this.renderDeckSummary(deck));
    return details;
  }

  buildDeckNameList(deck) {
    const { typeOrder, sortedRows, canAddCard, isOfficial } = this.deckEditorMetrics(deck);
    const compactList = this.el('div', 'deck-name-list');
    for (const type of typeOrder) {
      const rows = sortedRows.filter(row => this.data.cards.find(card => card.id === row.cardId)?.type === type);
      if (!rows.length) continue;
      compactList.append(this.el('h3', `deck-name-group-title type-${type}`, CARD_TYPE_LABELS[type] || type));
      for (const row of rows) {
        const card = this.data.cards.find(candidate => candidate.id === row.cardId);
        if (!card) continue;
        const item = this.el('div', `deck-name-row type-${card.type}`);
        const minus = this.button('−', () => this.changeDeckCount(deck, card, -1), 'button deck-name-count-button');
        minus.disabled = isOfficial;
        const plus = this.button('+', () => this.changeDeckCount(deck, card, 1), 'button deck-name-count-button');
        plus.disabled = !canAddCard(card, row.count);
        item.append(
          this.el('span', 'deck-name-cost', String(card.cost)),
          this.el('span', 'deck-name-text', card.name),
          this.el('strong', 'deck-name-count', `×${row.count}`),
          minus,
          plus,
        );
        compactList.append(item);
      }
    }
    if (!sortedRows.length) compactList.append(this.el('div', 'deck-name-empty', '아직 카드가 없습니다. 오른쪽 카드 풀에서 중앙으로 끌어다 놓으세요.'));
    return compactList;
  }

  buildDeckDropZone(deck) {
    const { typeOrder, sortedRows, isOfficial } = this.deckEditorMetrics(deck);
    const dropZone = this.el('div', `deck-card-drop-zone ${isOfficial ? 'read-only' : ''}`);
    dropZone.setAttribute?.('aria-label', '카드를 끌어다 놓아 덱에 추가');
    dropZone.ondragover = event => {
      if (isOfficial) return;
      event.preventDefault?.();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      dropZone.classList.add('drag-over');
    };
    dropZone.ondragleave = () => dropZone.classList.remove('drag-over');
    dropZone.ondrop = event => {
      if (isOfficial) return;
      event.preventDefault?.();
      dropZone.classList.remove('drag-over');
      const cardId = event.dataTransfer?.getData('application/x-magia-card-id') || event.dataTransfer?.getData('text/plain');
      const card = this.data.cards.find(candidate => candidate.id === cardId);
      if (!card || !cardAllowedInDeck(card, deck)) {
        this.deckEditorMessage = { type: 'error', text: '이 덱에 넣을 수 없는 카드입니다.' };
        this.render();
        return;
      }
      this.changeDeckCount(deck, card, 1);
    };
    if (!sortedRows.length) {
      const empty = this.el('div', 'deck-card-drop-empty');
      empty.append(this.el('strong', '', '빈 덱'), this.el('p', '', '오른쪽 카드 풀의 카드를 이곳으로 끌어다 놓거나 눌러서 추가하세요.'));
      dropZone.append(empty);
      return dropZone;
    }
    for (const type of typeOrder) {
      const rows = sortedRows.filter(row => this.data.cards.find(card => card.id === row.cardId)?.type === type);
      if (!rows.length) continue;
      const group = this.el('section', `deck-visual-group type-${type}`);
      const amount = rows.reduce((sum, row) => sum + row.count, 0);
      group.append(this.el('h3', '', `${CARD_TYPE_LABELS[type] || type} · ${amount}장`));
      const grid = this.el('div', 'deck-visual-grid');
      for (const row of rows) {
        const card = this.data.cards.find(candidate => candidate.id === row.cardId);
        if (!card) continue;
        const wrap = this.el('article', `deck-visual-card type-${card.type}`);
        const node = this.cardElement(card, { clickable: false, deckListArtFocus: true, showReferences: false });
        this.configureDeckListCardInspection(node, card, row.count);
        node.append(this.el('span', 'card-deck-count', `×${row.count}`));
        const remove = this.button('1장 빼기', () => this.changeDeckCount(deck, card, -1), 'button deck-visual-remove');
        remove.disabled = isOfficial;
        wrap.append(node, remove);
        grid.append(wrap);
      }
      group.append(grid);
      dropZone.append(group);
    }
    return dropZone;
  }

  refreshDeckEditorAfterCountChange(deck) {
    if (this.view !== 'decks' || this.deckLibraryTab !== 'my' || !deck || typeof document === 'undefined') return false;
    const liveRoot = this.root;
    const liveShell = liveRoot?.querySelector?.('.deck-editor-v3');
    if (!liveShell) return false;
    const listScroll = Number(liveRoot.querySelector?.('.deck-name-list')?.scrollTop || 0);
    const stageScroll = Number(liveRoot.querySelector?.('.deck-card-drop-zone')?.scrollTop || 0);
    const summaryOpen = Boolean(liveRoot.querySelector?.('.deck-summary-details')?.open);
    const replacements = [
      ['.deck-selection-control', this.makeDeckSelect(deck.id, value => {
        this.deckEditorId = value;
        this.deckBrowserFilters.archetype = 'all';
        this.render();
      })],
      ['.deck-validation-strip', this.buildDeckValidationStrip(deck)],
      ['.deck-total-count', this.el('strong', 'deck-total-count', `${deck.cards.reduce((sum, row) => sum + row.count, 0)}/${this.data.settings.maxDeckSize}`)],
      ['.deck-summary-compact-badges', this.buildDeckCompactStats(deck)],
      ['.deck-summary-details', this.buildDeckSummaryDetails(deck, summaryOpen)],
      ['.deck-name-list', this.buildDeckNameList(deck)],
      ['.deck-card-drop-zone', this.buildDeckDropZone(deck)],
    ];
    for (const [selector, next] of replacements) {
      const current = liveRoot.querySelector?.(selector);
      if (current && next) current.replaceWith(next);
    }
    const newList = liveRoot.querySelector?.('.deck-name-list');
    const newStage = liveRoot.querySelector?.('.deck-card-drop-zone');
    if (newList) newList.scrollTop = listScroll;
    if (newStage) newStage.scrollTop = stageScroll;
    const history = this.deckHistory(deck.id);
    const undo = liveRoot.querySelector?.('.deck-undo-action');
    const redo = liveRoot.querySelector?.('.deck-redo-action');
    if (undo) undo.disabled = !history.undo.length;
    if (redo) redo.disabled = !history.redo.length;

    const { total, leadCount } = this.deckEditorMetrics(deck);
    for (const node of liveRoot.querySelectorAll?.('.deck-pool-card[data-card-id]') || []) {
      const card = this.data.cards.find(candidate => candidate.id === node.dataset.cardId);
      if (!card) continue;
      node.querySelector?.(':scope > .card-deck-count')?.remove?.();
      const count = deck.cards.find(row => row.cardId === card.id)?.count || 0;
      if (count) node.append(this.el('span', 'card-deck-count', `덱 ×${count}`));
      const limit = (card.tags || []).includes('unique') ? this.data.settings.uniqueCopies : this.data.settings.maxCopies;
      const canAdd = count < limit
        && total < this.data.settings.maxDeckSize
          && (!(card.tags || []).includes('lead') || leadCount < this.data.settings.maxLeadCards);
      node.classList?.toggle?.('deck-pool-card-maxed', !canAdd);
      node.setAttribute?.('aria-disabled', canAdd ? 'false' : 'true');
    }
    return true;
  }

  captureDeckEditorViewport() {
    if (this.view !== 'decks') return null;
    const query = selector => this.root?.querySelector?.(selector) || globalThis.document?.querySelector?.(selector) || null;
    const viewport = globalThis.window || globalThis;
    this.deckEditorViewportState = {
      windowX: Number(viewport?.scrollX ?? viewport?.pageXOffset ?? 0),
      windowY: Number(viewport?.scrollY ?? viewport?.pageYOffset ?? 0),
      cardPoolScrollTop: Number(query('.deck-card-browser-v3')?.scrollTop || 0),
      deckStageScrollTop: Number(query('.deck-card-drop-zone')?.scrollTop || 0),
      rosterScrollTop: Number(query('.deck-name-list')?.scrollTop || 0),
    };
    return this.deckEditorViewportState;
  }

  restoreDeckEditorViewport() {
    const state = this.deckEditorViewportState;
    if (!state) return false;
    this.deckEditorViewportState = null;
    const apply = () => {
      const query = selector => this.root?.querySelector?.(selector) || globalThis.document?.querySelector?.(selector) || null;
      const cardPool = query('.deck-card-browser-v3');
      const deckStage = query('.deck-card-drop-zone');
      const roster = query('.deck-name-list');
      if (cardPool) cardPool.scrollTop = state.cardPoolScrollTop;
      if (deckStage) deckStage.scrollTop = state.deckStageScrollTop;
      if (roster) roster.scrollTop = state.rosterScrollTop;
      const viewport = globalThis.window || globalThis;
      if (typeof viewport?.scrollTo === 'function') viewport.scrollTo(state.windowX, state.windowY);
    };
    const schedule = globalThis.requestAnimationFrame;
    if (typeof schedule === 'function') schedule(() => schedule(apply));
    else if (typeof globalThis.setTimeout === 'function') globalThis.setTimeout(apply, 0);
    else apply();
    return true;
  }

  deckHistory(deckId) {
    if (!deckId) return { undo: [], redo: [] };
    if (!this.deckEditHistory) this.deckEditHistory = new Map();
    if (!this.deckEditHistory.has(deckId)) this.deckEditHistory.set(deckId, { undo: [], redo: [] });
    return this.deckEditHistory.get(deckId);
  }

  recordDeckEdit(deck, label = '덱 변경') {
    if (!deck || deck.official) return false;
    const history = this.deckHistory(deck.id);
    history.undo.push({ snapshot: deepClone(deck), label });
    if (history.undo.length > DECK_HISTORY_LIMIT) history.undo.shift();
    history.redo = [];
    return true;
  }

  restoreDeckHistoryEntry(deck, fromKey, toKey, messagePrefix) {
    if (!deck) return false;
    const history = this.deckHistory(deck.id);
    const entry = history[fromKey].pop();
    if (!entry) return false;
    history[toKey].push({ snapshot: deepClone(deck), label: entry.label });
    const index = this.data.decks.findIndex(candidate => candidate.id === deck.id);
    if (index < 0) return false;
    this.data.decks[index] = deepClone(entry.snapshot);
    this.touchDeck(this.data.decks[index]);
    this.deckEditorId = entry.snapshot.id;
    this.deckEditorMessage = { type: 'success', text: `${messagePrefix}: ${entry.label}` };
    this.setData(this.data);
    return true;
  }

  undoDeckEdit(deck) {
    return this.restoreDeckHistoryEntry(deck, 'undo', 'redo', '변경을 취소했습니다');
  }

  redoDeckEdit(deck) {
    return this.restoreDeckHistoryEntry(deck, 'redo', 'undo', '변경을 다시 적용했습니다');
  }

  renderDeckSummary(deck) {
    const summary = deckCompositionSummary(this.data, deck);
    const section = this.el('section', 'deck-summary');
    section.append(this.el('h3', '', '덱 구성 요약'));
    const stats = this.el('div', 'deck-summary-stats');
    stats.append(
      this.el('span', 'badge', `${summary.total}/${this.data.settings.maxDeckSize}장`),
      this.el('span', 'badge', `서로 다른 카드 ${summary.uniqueCards}종`),
      this.el('span', 'badge', `평균 비용 ${summary.averageCost.toFixed(2)}`),
      this.el('span', 'badge', `하수인 ${summary.typeCounts.unit}`),
      this.el('span', 'badge', `주문 ${summary.typeCounts.spell}`),
      this.el('span', 'badge', `장비 ${summary.typeCounts.equipment}`),
      this.el('span', 'badge', `프로젝트 ${summary.typeCounts.project}`),
      this.el('span', 'badge', `주역 ${summary.leadCards}/${this.data.settings.maxLeadCards}`),
    );
    const curve = this.el('div', 'mana-curve');
    const maxCount = Math.max(1, ...summary.curve);
    summary.curve.forEach((count, index) => {
      const column = this.el('div', 'mana-curve-column');
      const barWrap = this.el('div', 'mana-curve-bar-wrap');
      const bar = this.el('div', 'mana-curve-bar');
      bar.style.height = `${Math.max(count ? 10 : 2, Math.round((count / maxCount) * 72))}px`;
      barWrap.append(bar);
      column.append(this.el('strong', 'mana-curve-count', String(count)), barWrap, this.el('span', 'mana-curve-label', index === 7 ? '7+' : String(index)));
      curve.append(column);
    });
    section.append(stats, this.el('div', 'notice warning', `주역 카드는 유일과 별도로 계산되며, 한 덱에 최대 ${this.data.settings.maxLeadCards}장까지만 넣을 수 있습니다.`), this.el('div', 'deck-summary-heading', '마나 곡선'), curve);
    return section;
  }

  renderDeckLibraryHeader() {
    const header = this.el('section', 'panel deck-library-header');
    header.append(this.el('h2', '', '덱과 카드'), this.el('p', 'muted', '내 덱을 구성하고 추천 덱 구성과 전체 카드 정보를 함께 확인합니다.'));
    const tabs = this.el('div', 'deck-library-tabs');
    for (const [id, label] of [['my', '내 덱'], ['official', '추천 덱 구성'], ['catalog', '카드 도감']]) {
      tabs.append(this.button(label, () => this.setDeckLibraryTab(id), this.deckLibraryTab === id ? 'button primary' : 'button'));
    }
    header.append(tabs);
    this.root.append(header);
  }

  renderOfficialDeckLibrary() {
    const shell = this.el('section', 'official-deck-library');
    const grid = this.el('div', 'official-deck-grid');
    const decks = this.data.decks.filter(deck => deck.official && deck.retiredOfficial !== true).sort((a, b) => String(inferDeckFaction(a)).localeCompare(String(inferDeckFaction(b))) || String(a.name).localeCompare(String(b.name), 'ko'));
    for (const deck of decks) {
      const faction = inferDeckFaction(deck) || 'neutral';
      const hero = resolveDeckHero(deck, this.data);
      const card = this.el('article', `panel official-deck-card faction-${faction}`);
      const heading = this.el('div', 'official-deck-heading');
      heading.append(this.el('span', 'official-deck-faction', FACTION_LABELS[faction] || faction));
      if (deck.starterRecommended) heading.append(this.el('span', 'badge starter-recommended-badge', '초보자 추천'));
      const nameParts = officialDeckNameParts(deck);
      const title = this.el('h3', 'official-deck-title');
      title.append(this.el('span', 'official-deck-signature', nameParts.signature));
      if (nameParts.archetype) title.append(this.el('small', 'official-deck-archetype', nameParts.archetype));
      card.append(heading, title, this.el('strong', '', hero?.name || '영웅 없음'), this.el('p', 'muted', deck.playstyle || this.deckTacticalWarning(deck)));
      const keyCards = this.el('div', 'deck-key-cards');
      keyCards.append(this.el('span', 'deck-key-label', '핵심 카드'));
      for (const keyCard of this.deckKeyCards(deck, 3)) keyCards.append(this.el('span', 'badge', keyCard.name));
      card.append(keyCards);
      const tools = this.el('div', 'toolbar compact-toolbar');
      if (deck.starterRecommended) tools.append(this.button('이 덱으로 대전', () => { this.gameSetup.playerDeck = deck.id; this.navigate('game'); }, 'button primary'));
      tools.append(this.button('내 덱으로 추가', () => { this.deckLibraryTab = 'my'; localStorage.setItem('magia-tcg-deck-library-tab', 'my'); this.duplicateDeck(deck); }, deck.starterRecommended ? 'button' : 'button primary'));
      card.append(tools);
      grid.append(card);
    }
    shell.append(grid);
    this.root.append(shell);
  }

  renderDecks() {
    this.renderDeckLibraryHeader();
    if (this.deckLibraryTab === 'catalog') {
      this.renderCardCatalog({ embedded: true });
      return;
    }
    if (this.deckLibraryTab === 'official') {
      this.renderOfficialDeckLibrary();
      return;
    }
    this.renderDeckEditor();
  }

  renderDeckPoolCardDetail(container, card) {
    if (!container) return;
    container.innerHTML = '';
    if (!card) {
      container.className = 'deck-pool-detail empty';
      container.append(
        this.el('strong', '', '카드 효과'),
        this.el('p', 'muted', '카드 일러스트에 마우스를 올리면 전체 효과와 키워드를 확인할 수 있습니다.'),
      );
      return;
    }
    container.className = `deck-pool-detail faction-${inferCardFaction(card) || 'neutral'} ${isLeadCard(card) ? 'is-lead-detail' : ''}`;
    const head = this.el('div', 'deck-pool-detail-head');
    const title = this.el('div', 'deck-pool-detail-title');
    title.append(
      this.el('span', 'deck-pool-detail-cost', String(card.cost ?? 0)),
      this.el('strong', '', card.name || '이름 없는 카드'),
    );
    const badges = this.el('div', 'deck-pool-detail-badges');
    badges.append(
      this.el('span', 'badge', CARD_TYPE_LABELS[card.type] || card.type || '카드'),
      this.el('span', 'badge', FACTION_LABELS[inferCardFaction(card)] || inferCardFaction(card) || '중립'),
    );
    if (isLeadCard(card)) badges.append(this.el('span', 'badge lead', '주역'));
    else if (isUniqueCard(card)) badges.append(this.el('span', 'badge', '유일'));
    head.append(title, badges);

    const artUrl = this.safeAssetUrl(card.artUrl || card.imageUrl);
    let artBlock = null;
    if (artUrl) {
      artBlock = this.el('div', 'deck-pool-detail-art-block');
      const artPreview = this.el('div', 'deck-pool-detail-art-preview catalog-art-zoomable');
      this.applyCardArtFrame(artPreview, artUrl, card.artCrop);
      artPreview.tabIndex = 0;
      artPreview.setAttribute?.('role', 'button');
      artPreview.setAttribute?.('aria-label', `${card.name} 카드 표시 영역 확대`);
      artPreview.title = '클릭하여 카드 표시 영역 확대';
      const openCropped = event => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        this.openCatalogArtViewer(card, { mode: 'cropped' });
      };
      artPreview.onclick = openCropped;
      artPreview.onkeydown = event => {
        if (!['Enter', ' '].includes(event.key)) return;
        openCropped(event);
      };
      const artTools = this.el('div', 'toolbar compact-toolbar deck-pool-detail-art-tools');
      artTools.append(
        this.button('카드 표시 확대', () => this.openCatalogArtViewer(card, { mode: 'cropped' }), 'button primary'),
        this.button('원본 보기', () => this.openCatalogArtViewer(card, { mode: 'original' })),
      );
      artBlock.append(artPreview, artTools);
    }

    const body = this.el('div', 'deck-pool-detail-body');
    const rules = this.el('div', 'deck-pool-detail-rules');
    rules.innerHTML = this.formatMechanicText(card.text || '별도의 효과 없음');
    body.append(rules);
    if (card.type === 'unit') {
      body.append(this.el('div', 'deck-pool-detail-stats', `공격력 ${card.attack ?? 0} · 생명력 ${card.health ?? 0}`));
    }
    const visibleTags = visibleCardTagLabels(card.tags);
    if (visibleTags.length) body.append(this.el('div', 'deck-pool-detail-tags', visibleTags.join(' · ')));
    container.append(head);
    if (artBlock) container.append(artBlock);
    container.append(body);
  }

  inspectDeckEditorCard(card, sourceNode = null) {
    if (!card) return false;
    this.deckPoolSelectedCardId = card.id;
    const root = this.root;
    for (const candidate of root?.querySelectorAll?.('.deck-pool-card[data-card-id]') || []) {
      candidate.classList.toggle('is-inspected', candidate.dataset?.cardId === card.id);
    }
    for (const candidate of root?.querySelectorAll?.('.deck-list-inspectable[data-card-id]') || []) {
      candidate.classList.toggle('is-inspected', candidate.dataset?.cardId === card.id);
    }
    sourceNode?.classList?.add?.('is-inspected');
    const detail = root?.querySelector?.('.deck-pool-detail');
    if (detail) this.renderDeckPoolCardDetail(detail, card);
    return Boolean(detail);
  }

  configureDeckListCardInspection(node, card, count = 1) {
    if (!node || !card) return node;
    node.classList.add('deck-list-inspectable');
    node.tabIndex = 0;
    node.setAttribute?.('role', 'button');
    node.setAttribute?.('aria-label', `${card.name || '카드'} · 덱에 ${count}장 · 클릭하면 카드 효과 표시`);
    node.title = `${card.name} · 덱에 ${count}장
클릭하면 카드 풀 아래에서 전체 효과를 확인합니다.`;
    const inspect = event => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      this.inspectDeckEditorCard(card, node);
    };
    node.onclick = inspect;
    node.onfocus = () => this.inspectDeckEditorCard(card, node);
    node.onkeydown = event => {
      if (!['Enter', ' '].includes(event.key)) return;
      inspect(event);
    };
    return node;
  }

  buildDeckPoolArtCard(card, { deck, isOfficial = false, onInspect = null } = {}) {
    const faction = inferCardFaction(card) || 'neutral';
    const node = this.el('article', `deck-pool-card deck-pool-art-card faction-${faction} type-${card.type || 'unknown'} ${isLeadCard(card) ? 'is-lead-card' : isUniqueCard(card) ? 'is-unique-card' : ''}`);
    node.tabIndex = 0;
    node.setAttribute?.('role', 'button');
    node.setAttribute?.('aria-label', `${card.name || '카드'} · 비용 ${card.cost ?? 0} · ${card.text || '별도의 효과 없음'}${isOfficial ? '' : ' · 클릭하면 덱에 1장 추가'}`);
    if (node.dataset) node.dataset.cardId = card.id || '';

    const art = this.el('div', 'deck-pool-art');
    const artUrl = this.safeAssetUrl(card.artUrl || card.imageUrl);
    if (artUrl) {
      this.applyCardArtFrame(art, artUrl, card.artCrop);
      const zoomButton = this.button('확대', event => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        this.openCatalogArtViewer(card, { mode: 'cropped' });
      }, 'button deck-pool-art-zoom-action');
      zoomButton.setAttribute?.('aria-label', `${card.name} 카드 표시 영역 확대`);
      zoomButton.title = '카드 표시 영역 확대';
      art.append(zoomButton);
    } else {
      art.classList.add('no-art');
      art.textContent = card.type === 'unit' ? '♟' : card.type === 'equipment' ? '⚔' : card.type === 'project' ? '▣' : '✦';
    }
    const shade = this.el('div', 'deck-pool-art-shade');
    const cost = this.el('span', 'deck-pool-art-cost', String(card.cost ?? 0));
    const name = this.el('strong', 'deck-pool-art-name', card.name || '이름 없는 카드');
    const rarity = this.el('span', 'deck-pool-art-rarity', isLeadCard(card) ? '주역' : isUniqueCard(card) ? '유일' : CARD_TYPE_LABELS[card.type] || '카드');
    const footer = this.el('div', 'deck-pool-art-footer');
    footer.append(name);
    if (card.type === 'unit') footer.append(this.el('span', 'deck-pool-art-stats', `${card.attack ?? 0}/${card.health ?? 0}`));
    node.append(art, shade, cost, rarity, footer);

    const inspect = () => {
      this.deckPoolSelectedCardId = card.id;
      onInspect?.(card, node);
    };
    node.onmouseenter = inspect;
    node.onfocus = inspect;
    node.onclick = event => {
      inspect();
      if (!isOfficial) this.changeDeckCount(deck, card, 1);
      event.preventDefault?.();
    };
    node.onkeydown = event => {
      if (!['Enter', ' '].includes(event.key)) return;
      event.preventDefault?.();
      inspect();
      if (!isOfficial) this.changeDeckCount(deck, card, 1);
    };
    node.title = `${card.name} · 비용 ${card.cost}\n${card.text || '별도의 효과 없음'}${isOfficial ? '' : '\n클릭 또는 드래그로 1장 추가'}`;
    return node;
  }

  renderDeckEditor() {
    const preferredDecks = playerDecksForSelection(this.data.decks);
    const selectedId = this.deckEditorId || preferredDecks[0]?.id;
    let deck = preferredDecks.find(candidate => candidate.id === selectedId);
    if (!deck && preferredDecks.length) deck = preferredDecks[0];
    this.deckEditorId = deck?.id;
    const isOfficial = Boolean(deck?.official);
    this.deckBrowserFilters.scope ||= 'all';

    const shell = this.el('section', 'deck-editor-v3');
    const header = this.el('section', 'panel deck-editor-head');
    const primaryTools = this.el('div', 'deck-editor-head-tools');
    const select = this.makeDeckSelect(deck?.id, value => {
      this.deckEditorId = value;
      this.deckPoolSelectedCardId = null;
      this.deckBrowserFilters.archetype = 'all';
      this.render();
    });
    const history = deck ? this.deckHistory(deck.id) : { undo: [], redo: [] };
    const undo = this.button('변경 취소', () => deck && this.undoDeckEdit(deck), 'button deck-undo-action');
    undo.disabled = !deck || isOfficial || !history.undo.length;
    undo.title = '마지막 덱 편집을 취소합니다. Ctrl/⌘+Z';
    const redo = this.button('다시 실행', () => deck && this.redoDeckEdit(deck), 'button deck-redo-action');
    redo.disabled = !deck || isOfficial || !history.redo.length;
    redo.title = '취소한 덱 편집을 다시 적용합니다. Ctrl/⌘+Shift+Z';
    const visibleDuplicate = this.button('이 덱의 복사본 만들기', () => this.duplicateDeck(deck), `button deck-copy-action ${isOfficial ? 'primary' : ''}`.trim());
    visibleDuplicate.disabled = !deck;
    visibleDuplicate.title = isOfficial
      ? '추천 구성의 카드와 영웅을 그대로 복사해 수정 가능한 내 덱을 만듭니다.'
      : '현재 덱의 카드와 영웅을 그대로 복사해 별도의 내 덱을 만듭니다.';
    primaryTools.append(this.labelWrap('덱 선택', select), this.button('새 덱', () => this.createDeck()), visibleDuplicate, undo, redo);

    const management = this.el('details', 'deck-management-menu deck-management-compact');
    management.append(this.el('summary', '', '덱 관리'));
    const managementTools = this.el('div', 'toolbar deck-management-tools');
    const deleteDeck = this.button('덱 삭제', () => this.deleteDeck(deck), 'button danger');
    deleteDeck.disabled = !deck || isOfficial;
    const saveDeck = this.button('덱 파일 저장', () => deck && this.downloadDeckPackage(deck));
    saveDeck.disabled = !deck;
    const saveImage = this.button(this.deckShareExporting ? '덱 이미지 만드는 중…' : '덱 이미지 저장', () => deck && this.downloadDeckShareImage(deck));
    saveImage.disabled = !deck || this.deckShareExporting;
    managementTools.append(
      saveDeck,
      this.button('덱 불러오기', () => this.importDeckPackageFile()),
      this.button('덱 목록 복사', () => deck && this.copyDeckList(deck)),
      saveImage,
      this.button('덱 코드 복사', () => deck && navigator.clipboard?.writeText(JSON.stringify(createDeckPackage(this.data, deck.id), null, 2))),
      deleteDeck,
    );
    const imageOptions = this.el('div', 'deck-share-export-options');
    const makeToggle = (label, values, current, storageKey, onChange) => {
      const group = this.el('div', 'deck-share-toggle-group');
      group.append(this.el('strong', 'deck-share-toggle-label', label));
      const buttons = this.el('div', 'deck-share-toggle-buttons');
      for (const [value, text] of values) {
        const button = this.button(text, () => {
          onChange(value);
          localStorage.setItem(storageKey, value);
          this.render();
        }, `button deck-share-toggle ${current === value ? 'active' : ''}`.trim());
        button.setAttribute?.('aria-pressed', current === value ? 'true' : 'false');
        buttons.append(button);
      }
      group.append(buttons);
      return group;
    };
    imageOptions.append(
      makeToggle('이미지 내용', [['compact', '간단 보기'], ['detailed', '상세 카드 보기']], this.deckShareStyle, 'magia-tcg-deck-share-style', value => { this.deckShareStyle = value; }),
    );
    if (this.deckShareStyle === 'detailed') {
      imageOptions.append(makeToggle('상세 저장 방식', [['single', '긴 이미지 1장'], ['pages', '페이지 분할']], this.deckShareLayout, 'magia-tcg-deck-share-layout', value => { this.deckShareLayout = value; }));
    }
    imageOptions.append(this.el('p', 'muted deck-share-export-help', this.deckShareStyle === 'detailed'
      ? '카드 일러스트, 비용, 공격력·생명력, 전체 효과 텍스트와 영웅 능력을 함께 저장합니다.'
      : '카드 이름, 비용, 장수와 마나 곡선을 한 장에 간결하게 저장합니다.'));
    management.append(managementTools, imageOptions);
    primaryTools.append(management);
    header.append(primaryTools);

    if (this.deckEditorMessage) header.append(this.el('div', `notice ${this.deckEditorMessage.type}`, this.deckEditorMessage.text));
    if (this.deckCreation) header.append(this.renderDeckCreationWizard());
    if (!deck) {
      header.append(this.el('div', 'notice', '덱이 없습니다. 새 덱을 만들어 시작하세요.'));
      shell.append(header);
      this.root.append(shell);
      return;
    }

    if (this.matchDeckEditContext) {
      const opponent = this.data.decks.find(candidate => candidate.id === this.matchDeckEditContext.enemyDeckId);
      const returnPanel = this.el('section', 'match-deck-edit-return');
      returnPanel.append(
        this.el('strong', '', this.matchDeckEditContext.source === 'result' ? '재도전용 덱 조정 중' : '대전용 덱 조정 중'),
        this.el('p', 'muted', `상대: ${opponent?.name || '선택된 상대'} · 현재 선택: ${deck.name}`),
      );
      if (deck.official) returnPanel.append(this.el('p', 'notice', '추천 구성은 읽기 전용입니다. 복사본을 내 덱에 추가한 뒤 수정하면 새 덱이 이번 대전에 자동으로 선택됩니다.'));
      const returnTools = this.el('div', 'toolbar');
      const issues = validateDeck(deck, this.data);
      const usable = !issues.length && Boolean(resolveDeckHero(deck, this.data));
      const returnButton = this.button('이 덱으로 대전 설정 복귀', () => this.useEditedDeckForMatch(deck, { start: false }), 'button primary');
      const retryButton = this.button('이 덱으로 바로 재도전', () => this.useEditedDeckForMatch(deck, { start: true }));
      returnButton.disabled = !usable;
      retryButton.disabled = !usable;
      returnTools.append(returnButton, retryButton, this.button('덱 조정 취소', () => this.cancelMatchDeckEdit(), 'button danger'));
      returnPanel.append(returnTools);
      if (!usable) returnPanel.append(this.el('p', 'notice error', issues.length ? issues.join(' ') : '사용 가능한 영웅을 선택해야 합니다.'));
      header.append(returnPanel);
    }

    const nameInput = this.el('input');
    nameInput.value = deck.name;
    nameInput.disabled = isOfficial;
    nameInput.onchange = event => {
      if (isOfficial) return;
      const nextName = String(event.target.value || '').trim() || '이름 없는 덱';
      if (nextName === deck.name) return;
      this.recordDeckEdit(deck, '덱 이름 변경');
      deck.name = nextName;
      this.touchDeck(deck);
      this.setData(this.data);
    };

    const factionSelect = this.el('select');
    for (const [value, label] of FACTION_OPTIONS.filter(([value]) => value !== 'system')) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = value === inferDeckFaction(deck);
      factionSelect.append(option);
    }
    factionSelect.disabled = isOfficial;
    factionSelect.onchange = event => {
      if (isOfficial) return;
      const nextFaction = event.target.value;
      const removed = deck.cards.filter(row => {
        const card = this.data.cards.find(candidate => candidate.id === row.cardId);
        const cardFaction = inferCardFaction(card);
        return card && cardFaction !== 'neutral' && cardFaction !== nextFaction;
      });
      if (nextFaction === inferDeckFaction(deck)) return;
      if (removed.length && !confirm(`세력을 변경하면 맞지 않는 카드 ${removed.length}종이 덱에서 제거됩니다. 중립 카드는 유지됩니다. 계속할까요?`)) {
        this.render();
        return;
      }
      this.recordDeckEdit(deck, '덱 세력 변경');
      deck.faction = nextFaction;
      deck.recoveryCards ||= [];
      for (const row of removed) {
        const prior = deck.recoveryCards.find(entry => entry.cardId === row.cardId && entry.reason === '세력 변경으로 제외');
        if (prior) prior.count += row.count;
        else deck.recoveryCards.push({ cardId: row.cardId, count: row.count, reason: '세력 변경으로 제외' });
      }
      const removedIds = new Set(removed.map(row => row.cardId));
      deck.cards = deck.cards.filter(row => !removedIds.has(row.cardId));
      const compatibleHeroes = this.data.heroes.filter(hero => inferHeroFaction(hero) === nextFaction);
      deck.heroId = compatibleHeroes[0]?.id;
      this.deckBrowserFilters.archetype = 'all';
      this.deckEditorMessage = removed.length
        ? { type: 'success', text: `세력을 변경하고 다른 세력 카드 ${removed.length}종을 복구 보관함으로 옮겼습니다. 중립 카드는 그대로 유지했습니다.` }
        : { type: 'success', text: `덱 세력을 ${FACTION_LABELS[nextFaction] || nextFaction}(으)로 변경했습니다.` };
      this.touchDeck(deck);
      this.setData(this.data);
    };

    const allowedHeroes = availableHeroesForDeck(deck, this.data);
    const heroSelect = this.el('select');
    for (const hero of allowedHeroes) {
      const option = this.el('option', '', `${hero.name} · ${hero.power.name}`);
      option.value = hero.id;
      option.selected = hero.id === deck.heroId;
      heroSelect.append(option);
    }
    heroSelect.disabled = isOfficial;
    heroSelect.onchange = event => {
      if (isOfficial || event.target.value === deck.heroId) return;
      this.recordDeckEdit(deck, '영웅 변경');
      deck.heroId = event.target.value;
      this.touchDeck(deck);
      this.setData(this.data);
    };
    const selectedHero = resolveDeckHero(deck, this.data);
    const heroInfo = this.el('div', 'deck-hero-power-summary', selectedHero
      ? `${selectedHero.power.name} (${selectedHero.power.cost}) · ${selectedHero.power.text || ''}`
      : '사용 가능한 영웅이 없습니다.');

    const config = this.el('div', 'deck-editor-config-grid');
    config.append(
      this.labelWrap('덱 이름', nameInput),
      this.labelWrap('주 세력', factionSelect),
      this.labelWrap('선택 영웅', heroSelect),
      heroInfo,
    );
    header.append(config);
    if (isOfficial) header.append(this.el('div', 'notice official-recipe-notice', '추천 덱 구성은 읽기 전용입니다. 위의 「이 덱의 복사본 만들기」를 누르면 같은 구성의 수정 가능한 내 덱이 생성됩니다.'));
    if (deck.difficulty || deck.playstyle) header.append(this.el('div', 'notice deck-guide-notice', `${deck.difficulty ? `난이도 ${deck.difficulty}` : '추천 구성'}${deck.playstyle ? ` · ${deck.playstyle}` : ''}`));

    const errors = validateDeck(deck, this.data);
    const total = deck.cards.reduce((sum, row) => sum + row.count, 0);
    header.append(this.buildDeckValidationStrip(deck));
    shell.append(header);

    const typeOrder = ['unit', 'spell', 'project', 'equipment'];
    const typeRank = new Map(typeOrder.map((type, index) => [type, index]));
    const sortedRows = [...deck.cards].sort((left, right) => {
      const a = this.data.cards.find(card => card.id === left.cardId);
      const b = this.data.cards.find(card => card.id === right.cardId);
      return (typeRank.get(a?.type) ?? 99) - (typeRank.get(b?.type) ?? 99)
        || Number(a?.cost || 0) - Number(b?.cost || 0)
        || String(a?.name || '').localeCompare(String(b?.name || ''), 'ko');
    });
    const leadCount = countTaggedCardsInDeck(this.data, deck, 'lead');
    const countLimitFor = card => (card.tags || []).includes('unique') ? this.data.settings.uniqueCopies : this.data.settings.maxCopies;
    const canAddCard = (card, current = 0) => !isOfficial
      && cardAllowedInDeck(card, deck)
      && current < countLimitFor(card)
      && total < this.data.settings.maxDeckSize
      && (!(card.tags || []).includes('lead') || leadCount < this.data.settings.maxLeadCards);

    const workspace = this.el('section', 'deck-editor-workspace');

    // 왼쪽: 실제 덱 목록을 빠르게 읽고 수량을 조절한다.
    const sidebar = this.el('aside', 'panel deck-roster-panel');
    const rosterHead = this.el('div', 'deck-panel-heading');
    rosterHead.append(this.el('h2', '', '덱 목록'), this.el('strong', 'deck-total-count', `${total}/${this.data.settings.maxDeckSize}`));
    sidebar.append(rosterHead);
    const compactStats = this.el('div', 'deck-summary-compact-badges');
    const summary = deckCompositionSummary(this.data, deck);
    compactStats.append(
      this.el('span', 'badge', `평균 ${summary.averageCost.toFixed(1)}`),
      this.el('span', 'badge', `하수인 ${summary.typeCounts.unit}`),
      this.el('span', 'badge', `주문 ${summary.typeCounts.spell}`),
      this.el('span', 'badge', `프로젝트 ${summary.typeCounts.project}`),
    );
    sidebar.append(compactStats);
    const summaryDetails = this.el('details', 'deck-summary-details');
    summaryDetails.append(this.el('summary', '', '구성 요약과 마나 곡선'), this.renderDeckSummary(deck));
    sidebar.append(summaryDetails);

    const compactList = this.el('div', 'deck-name-list');
    for (const type of typeOrder) {
      const rows = sortedRows.filter(row => this.data.cards.find(card => card.id === row.cardId)?.type === type);
      if (!rows.length) continue;
      compactList.append(this.el('h3', `deck-name-group-title type-${type}`, CARD_TYPE_LABELS[type] || type));
      for (const row of rows) {
        const card = this.data.cards.find(candidate => candidate.id === row.cardId);
        if (!card) continue;
        const item = this.el('div', `deck-name-row type-${card.type}`);
        const minus = this.button('−', () => this.changeDeckCount(deck, card, -1), 'button deck-name-count-button');
        minus.disabled = isOfficial;
        const plus = this.button('+', () => this.changeDeckCount(deck, card, 1), 'button deck-name-count-button');
        plus.disabled = !canAddCard(card, row.count);
        item.append(
          this.el('span', 'deck-name-cost', String(card.cost)),
          this.el('span', 'deck-name-text', card.name),
          this.el('strong', 'deck-name-count', `×${row.count}`),
          minus,
          plus,
        );
        compactList.append(item);
      }
    }
    if (!sortedRows.length) compactList.append(this.el('div', 'deck-name-empty', '아직 카드가 없습니다. 오른쪽 카드 풀에서 중앙으로 끌어다 놓으세요.'));
    sidebar.append(compactList);

    if (!isOfficial && Array.isArray(deck.recoveryCards) && deck.recoveryCards.length) {
      const recovery = this.el('details', 'deck-recovery-bin deck-recovery-compact');
      recovery.append(this.el('summary', '', `복구 보관함 ${deck.recoveryCards.reduce((sum, row) => sum + row.count, 0)}장`));
      const clear = this.button('보관함 비우기', () => this.clearRecoveryCards(deck), 'button danger');
      recovery.append(clear, this.el('p', 'muted', '현재 덱 규칙에 맞는 카드는 한 장씩 되돌릴 수 있습니다.'));
      for (let index = 0; index < deck.recoveryCards.length; index += 1) {
        const row = deck.recoveryCards[index];
        const card = this.data.cards.find(candidate => candidate.id === row.cardId);
        const item = this.el('div', 'deck-recovery-row');
        const restore = this.button('1장 복원', () => this.restoreRecoveryCard(deck, index));
        restore.disabled = !this.canRestoreRecoveryCard(deck, row);
        item.append(this.el('span', 'deck-row-name', `${card?.name || row.cardId} · ${row.reason}`), this.el('strong', 'deck-row-count', `×${row.count}`), restore);
        recovery.append(item);
      }
      sidebar.append(recovery);
    }

    // 중앙: 덱에 들어간 카드를 실제 카드 모습으로 보여 주는 드롭 영역.
    const stage = this.el('main', 'panel deck-build-stage');
    const stageHead = this.el('div', 'deck-panel-heading');
    stageHead.append(this.el('h2', '', '덱 카드'), this.el('span', 'muted', '하수인 → 주문 → 프로젝트 → 장비, 비용순 자동 정렬'));
    stage.append(stageHead);
    const dropZone = this.el('div', `deck-card-drop-zone ${isOfficial ? 'read-only' : ''}`);
    dropZone.setAttribute?.('aria-label', '카드를 끌어다 놓아 덱에 추가');
    dropZone.ondragover = event => {
      if (isOfficial) return;
      event.preventDefault?.();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      dropZone.classList.add('drag-over');
    };
    dropZone.ondragleave = () => dropZone.classList.remove('drag-over');
    dropZone.ondrop = event => {
      if (isOfficial) return;
      event.preventDefault?.();
      dropZone.classList.remove('drag-over');
      const cardId = event.dataTransfer?.getData('application/x-magia-card-id') || event.dataTransfer?.getData('text/plain');
      const card = this.data.cards.find(candidate => candidate.id === cardId);
      if (!card || !cardAllowedInDeck(card, deck)) {
        this.deckEditorMessage = { type: 'error', text: '이 덱에 넣을 수 없는 카드입니다.' };
        this.render();
        return;
      }
      this.changeDeckCount(deck, card, 1);
    };

    if (!sortedRows.length) {
      const empty = this.el('div', 'deck-card-drop-empty');
      empty.append(this.el('strong', '', '빈 덱'), this.el('p', '', '오른쪽 카드 풀의 카드를 이곳으로 끌어다 놓거나 눌러서 추가하세요.'));
      dropZone.append(empty);
    } else {
      for (const type of typeOrder) {
        const rows = sortedRows.filter(row => this.data.cards.find(card => card.id === row.cardId)?.type === type);
        if (!rows.length) continue;
        const group = this.el('section', `deck-visual-group type-${type}`);
        const amount = rows.reduce((sum, row) => sum + row.count, 0);
        group.append(this.el('h3', '', `${CARD_TYPE_LABELS[type] || type} · ${amount}장`));
        const grid = this.el('div', 'deck-visual-grid');
        for (const row of rows) {
          const card = this.data.cards.find(candidate => candidate.id === row.cardId);
          if (!card) continue;
          const wrap = this.el('article', `deck-visual-card type-${card.type}`);
          const node = this.cardElement(card, { clickable: false, deckListArtFocus: true, showReferences: false });
          this.configureDeckListCardInspection(node, card, row.count);
          node.append(this.el('span', 'card-deck-count', `×${row.count}`));
          const remove = this.button('1장 빼기', () => this.changeDeckCount(deck, card, -1), 'button deck-visual-remove');
          remove.disabled = isOfficial;
          wrap.append(node, remove);
          grid.append(wrap);
        }
        group.append(grid);
        dropZone.append(group);
      }
    }
    stage.append(dropZone);

    // 오른쪽: 카드 풀. 주 세력 카드와 중립 카드를 명시적으로 함께 제공한다.
    const pool = this.el('aside', 'panel deck-card-panel deck-card-pool-panel');
    const poolHead = this.el('div', 'deck-panel-heading');
    poolHead.append(this.el('h2', '', '카드 풀'), this.el('span', 'badge neutral-access-badge', `${FACTION_LABELS[inferDeckFaction(deck)] || inferDeckFaction(deck)} + 중립`));
    pool.append(poolHead, this.el('p', 'muted deck-pool-help', '카드 풀에 마우스를 올리거나 덱에 들어간 카드를 클릭하면 아래에서 전체 효과를 확인할 수 있습니다. 카드 풀의 카드는 클릭하거나 중앙으로 끌어 덱에 추가하세요.'));
    const search = this.el('input');
    search.placeholder = '이름·ID·효과·키워드·생성 카드명 검색';
    search.value = this.deckBrowserFilters.search || '';
    const scopeFilter = this.el('select');
    for (const [value, label] of [['all', '주 세력 + 중립'], ['faction', '주 세력만'], ['neutral', '중립만']]) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = this.deckBrowserFilters.scope === value;
      scopeFilter.append(option);
    }
    const typeFilter = this.el('select');
    for (const [value, label] of [['all', '모든 종류'], ['unit', '하수인'], ['spell', '주문'], ['project', '프로젝트'], ['equipment', '장비']]) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = this.deckBrowserFilters.type === value;
      typeFilter.append(option);
    }
    const costFilter = this.el('select');
    for (const [value, label] of [['all', '모든 비용'], ['0-1', '0~1비용'], ['2', '2비용'], ['3', '3비용'], ['4', '4비용'], ['5', '5비용'], ['6', '6비용'], ['7+', '7비용 이상']]) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = this.deckBrowserFilters.cost === value;
      costFilter.append(option);
    }
    const setFilter = this.el('select');
    for (const [value, label] of [['all', '모든 세트'], ['v077', 'v0.77 한나 재설계'], ['v056', 'v0.56 신규 카드'], ['v0541', 'v0.54.1 신규 카드'], ['v054', 'v0.54 신규 카드'], ['v053', 'v0.53 신규 카드']]) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = this.deckBrowserFilters.set === value;
      setFilter.append(option);
    }
    const archetypeFilter = this.el('select');
    const archetypeOptions = ARCHETYPE_FILTER_OPTIONS[inferDeckFaction(deck)] || [['all', '모든 카드']];
    if (!archetypeOptions.some(([value]) => value === this.deckBrowserFilters.archetype)) this.deckBrowserFilters.archetype = 'all';
    for (const [value, label] of archetypeOptions) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = this.deckBrowserFilters.archetype === value;
      archetypeFilter.append(option);
    }
    const sortSelect = this.el('select');
    for (const [value, label] of [['cost', '비용순'], ['name', '이름순'], ['type', '종류순']]) {
      const option = this.el('option', '', label);
      option.value = value;
      option.selected = this.deckBrowserFilters.sort === value;
      sortSelect.append(option);
    }
    const filterTools = this.el('div', 'deck-card-filters deck-card-filters-v3');
    filterTools.append(
      this.labelWrap('검색', search),
      this.labelWrap('카드 범위', scopeFilter),
      this.labelWrap('아키타입', archetypeFilter),
      this.labelWrap('세트', setFilter),
      this.labelWrap('종류', typeFilter),
      this.labelWrap('비용', costFilter),
      this.labelWrap('정렬', sortSelect),
    );
    const resultCount = this.el('div', 'muted deck-card-result-count');
    const browser = this.el('div', 'card-browser deck-card-browser-v3 deck-card-browser-art-grid');
    const detail = this.el('section', 'deck-pool-detail empty');
    this.renderDeckPoolCardDetail(detail, null);
    const inspectCard = (card, node = null) => {
      this.deckPoolSelectedCardId = card?.id || null;
      for (const candidate of browser.querySelectorAll?.('.deck-pool-card') || []) candidate.classList.toggle('is-inspected', candidate.dataset?.cardId === card?.id);
      this.renderDeckPoolCardDetail(detail, card);
    };
    const renderCards = () => {
      browser.innerHTML = '';
      const term = search.value.trim().toLowerCase();
      const deckFaction = inferDeckFaction(deck);
      const cards = this.data.cards.filter(card => {
        if (card.collectible === false || !cardAllowedInDeck(card, deck)) return false;
        const cardFaction = inferCardFaction(card);
        if (this.deckBrowserFilters.scope === 'neutral' && cardFaction !== 'neutral') return false;
        if (this.deckBrowserFilters.scope === 'faction' && cardFaction !== deckFaction) return false;
        return cardMatchesDeckSearch(card, term, this.cardSearchIndex)
          && cardMatchesArchetypeFilter(card, this.deckBrowserFilters.archetype)
          && cardMatchesDeckFilters(card, this.deckBrowserFilters);
      });
      cards.sort((a, b) => {
        if (this.deckBrowserFilters.sort === 'name') return String(a.name).localeCompare(String(b.name), 'ko');
        if (this.deckBrowserFilters.sort === 'type') return (typeRank.get(a.type) ?? 99) - (typeRank.get(b.type) ?? 99) || a.cost - b.cost || String(a.name).localeCompare(String(b.name), 'ko');
        return a.cost - b.cost || (typeRank.get(a.type) ?? 99) - (typeRank.get(b.type) ?? 99) || String(a.name).localeCompare(String(b.name), 'ko');
      });
      const neutralCount = cards.filter(card => inferCardFaction(card) === 'neutral').length;
      resultCount.textContent = `표시 카드 ${cards.length}종 · 중립 ${neutralCount}종`;
      for (const card of cards) {
        const row = deck.cards.find(candidate => candidate.cardId === card.id);
        const node = this.buildDeckPoolArtCard(card, { deck, isOfficial, onInspect: inspectCard });
        if (row?.count) node.append(this.el('span', 'card-deck-count', `덱 ×${row.count}`));
        if (!isOfficial) {
          node.draggable = true;
          node.ondragstart = event => {
            inspectCard(card, node);
            event.dataTransfer?.setData('application/x-magia-card-id', card.id);
            event.dataTransfer?.setData('text/plain', card.id);
            if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
            node.classList.add('dragging');
          };
          node.ondragend = () => node.classList.remove('dragging');
        }
        browser.append(node);
      }
      const selected = cards.find(card => card.id === this.deckPoolSelectedCardId) || cards[0] || null;
      if (selected) inspectCard(selected);
      else this.renderDeckPoolCardDetail(detail, null);
    };
    let deckSearchComposing = false;
    let deckSearchTimer = null;
    const clearDeckSearchTimer = () => {
      if (!deckSearchTimer) return;
      clearTimeout(deckSearchTimer);
      deckSearchTimer = null;
    };
    const queueDeckSearch = (delay = 120) => {
      clearDeckSearchTimer();
      deckSearchTimer = setTimeout(() => {
        deckSearchTimer = null;
        if (deckSearchComposing) return;
        renderCards();
      }, delay);
    };
    search.oncompositionstart = () => {
      deckSearchComposing = true;
      clearDeckSearchTimer();
    };
    search.oncompositionend = event => {
      deckSearchComposing = false;
      this.deckBrowserFilters.search = String(event.currentTarget?.value ?? event.target?.value ?? '').normalize('NFC');
      queueDeckSearch(0);
    };
    search.oninput = event => {
      this.deckBrowserFilters.search = String(event.currentTarget?.value ?? event.target?.value ?? '');
      if (deckSearchComposing || event.isComposing || event.inputType === 'insertCompositionText') return;
      queueDeckSearch();
    };
    search.onkeydown = event => {
      if (event.key !== 'Enter' || deckSearchComposing || event.isComposing || event.keyCode === 229) return;
      event.preventDefault?.();
      clearDeckSearchTimer();
      this.deckBrowserFilters.search = String(event.currentTarget?.value ?? event.target?.value ?? '').normalize('NFC');
      renderCards();
    };
    scopeFilter.onchange = event => { this.deckBrowserFilters.scope = event.target.value; this.deckBrowserFilters.archetype = 'all'; archetypeFilter.value = 'all'; renderCards(); };
    archetypeFilter.onchange = event => { this.deckBrowserFilters.archetype = event.target.value; renderCards(); };
    setFilter.onchange = event => { this.deckBrowserFilters.set = event.target.value; renderCards(); };
    typeFilter.onchange = event => { this.deckBrowserFilters.type = event.target.value; renderCards(); };
    costFilter.onchange = event => { this.deckBrowserFilters.cost = event.target.value; renderCards(); };
    sortSelect.onchange = event => { this.deckBrowserFilters.sort = event.target.value; renderCards(); };
    renderCards();
    pool.append(filterTools, resultCount, browser, detail);

    workspace.append(sidebar, stage, pool);
    shell.append(workspace);
    this.root.append(shell);
    this.restoreDeckEditorViewport();
  }

  createDeck() {
    const faction = 'empire';
    this.deckCreation = {
      name: '새 제국 덱',
      faction,
      heroId: this.data.heroes.find(hero => inferHeroFaction(hero) === faction)?.id || '',
    };
    this.render();
    return true;
  }

  renderDeckCreationWizard() {
    const state = this.deckCreation;
    const panel = this.el('section', 'deck-creation-wizard');
    panel.append(this.el('h3', '', '새 덱 만들기'), this.el('p', 'muted', '세력을 고른 뒤 해당 세력의 영웅을 선택합니다. 카드는 빈 덱에서 직접 구성합니다.'));
    const name = this.el('input');
    name.value = state.name;
    name.oninput = event => { state.name = event.target.value; };
    const faction = this.el('select');
    for (const [value, label] of FACTION_OPTIONS.filter(([value]) => value !== 'system')) {
      const option = this.el('option', '', label); option.value = value; option.selected = state.faction === value; faction.append(option);
    }
    faction.onchange = event => {
      state.faction = event.target.value;
      state.name = `새 ${FACTION_LABELS[state.faction] || state.faction} 덱`;
      state.heroId = this.data.heroes.find(hero => inferHeroFaction(hero) === state.faction)?.id || '';
      this.render();
    };
    const hero = this.el('select');
    for (const candidate of this.data.heroes.filter(entry => inferHeroFaction(entry) === state.faction)) {
      const option = this.el('option', '', `${candidate.name} · ${candidate.power?.name || '영웅 능력'}`);
      option.value = candidate.id;
      option.selected = candidate.id === state.heroId;
      hero.append(option);
    }
    hero.onchange = event => { state.heroId = event.target.value; };
    const tools = this.el('div', 'toolbar');
    tools.append(
      this.button('빈 덱 만들기', () => this.commitDeckCreation(), 'button primary'),
      this.button('취소', () => { this.deckCreation = null; this.render(); }),
    );
    panel.append(this.labelWrap('덱 이름', name), this.labelWrap('세력', faction), this.labelWrap('영웅', hero), tools);
    return panel;
  }

  commitDeckCreation() {
    if (!this.deckCreation) return false;
    const state = this.deckCreation;
    const selectedHero = this.data.heroes.find(hero => hero.id === state.heroId && inferHeroFaction(hero) === state.faction);
    if (!selectedHero) {
      this.deckEditorMessage = { type: 'error', text: '선택한 세력에서 사용할 수 있는 영웅이 없습니다.' };
      this.render();
      return false;
    }
    const id = this.uniqueDeckId(`deck-${state.faction}-${Date.now().toString(36)}`);
    const deck = {
      id,
      name: String(state.name || '').trim() || `새 ${FACTION_LABELS[state.faction] || state.faction} 덱`,
      faction: state.faction,
      heroId: selectedHero.id,
      archetypeTags: [],
      official: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      cards: [],
    };
    this.data.decks.push(deck);
    this.deckCreation = null;
    this.deckEditorId = id;
    this.deckEditorMessage = { type: 'success', text: `${FACTION_LABELS[deck.faction]} · ${selectedHero.name} 덱을 만들었습니다.` };
    this.setData(this.data);
    return true;
  }

  uniqueDeckId(base = 'deck-copy') {
    const normalized = String(base || 'deck-copy').replace(/[^a-z0-9-]/gi, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'deck-copy';
    let candidate = normalized;
    let suffix = 2;
    const used = new Set(this.data.decks.map(deck => deck.id));
    while (used.has(candidate)) candidate = `${normalized}-${suffix++}`;
    return candidate;
  }

  duplicateDeck(deck) {
    if (!deck) return false;
    const copy = deepClone(deck);
    copy.id = this.uniqueDeckId(`${deck.id}-copy`);
    copy.name = deck.official ? `내 ${deck.name}` : `${deck.name} 복사본`;
    copy.official = false;
    delete copy.starterRecommended;
    delete copy.aiOpponent;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    if (deck.official) copy.sourceRecipeId = deck.id;
    this.data.decks.push(copy);
    this.deckEditorId = copy.id;
    if (this.matchDeckEditContext) {
      this.gameSetup.playerDeck = copy.id;
      this.matchDeckEditContext.originalPlayerDeckId ||= deck.id;
    }
    this.deckEditorMessage = { type: 'success', text: deck.official ? `추천 구성 「${deck.name}」을(를) 내 덱으로 추가했습니다.` : `「${deck.name}」을(를) 복제했습니다.` };
    this.setData(this.data);
    return true;
  }

  deleteDeck(deck) {
    if (!deck || deck.official) return false;
    if (!confirm(`「${deck.name}」 덱을 삭제할까요? 카드 데이터는 삭제되지 않습니다.`)) return false;
    this.data.decks = this.data.decks.filter(candidate => candidate.id !== deck.id);
    this.deckEditHistory?.delete(deck.id);
    this.deckEditorId = playerDecksForSelection(this.data.decks)[0]?.id || null;
    this.deckEditorMessage = { type: 'success', text: `「${deck.name}」 덱을 삭제했습니다.` };
    this.setData(this.data);
    return true;
  }

  downloadTextFile(filename, text, type = 'application/json') {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  downloadDeckPackage(deck) {
    try {
      const packageData = createDeckPackage(this.data, deck.id);
      const safeName = String(deck.name || deck.id).replace(/[^0-9A-Za-z가-힣_-]+/g, '-').replace(/-+/g, '-');
      this.downloadTextFile(`magia-tcg-deck-${safeName}.json`, JSON.stringify(packageData, null, 2));
      this.deckEditorMessage = { type: 'success', text: `「${deck.name}」 덱 구성을 저장했습니다.` };
      this.render();
      return packageData;
    } catch (error) {
      this.deckEditorMessage = { type: 'error', text: error.message };
      this.render();
      return null;
    }
  }

  importDeckPackageObject(packageData) {
    try {
      const result = importDeckPackage(this.data, packageData);
      this.deckEditorId = result.deckId;
      const importedDeck = result.data.decks.find(deck => deck.id === result.deckId);
      this.touchDeck(importedDeck);
      this.deckEditorMessage = {
        type: 'success',
        text: `덱을 가져왔습니다${result.renamed ? '. 중복 덱 ID는 새 ID로 변경했습니다' : ''}.`,
      };
      this.setData(result.data);
      return result;
    } catch (error) {
      this.deckEditorMessage = { type: 'error', text: error.message };
      this.render();
      return null;
    }
  }

  importDeckPackageFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = async () => {
      if (!input.files?.[0]) return;
      try {
        const text = await input.files[0].text();
        this.importDeckPackageObject(JSON.parse(text));
      } catch (error) {
        this.deckEditorMessage = { type: 'error', text: `덱 파일을 읽지 못했습니다: ${error.message}` };
        this.render();
      }
    };
    input.click();
  }

  canRestoreRecoveryCard(deck, row) {
    if (!deck || deck.official || !row) return false;
    const card = this.data.cards.find(candidate => candidate.id === row.cardId);
    if (!card || card.collectible === false || !cardAllowedInDeck(card, deck)) return false;
    const total = deck.cards.reduce((sum, entry) => sum + entry.count, 0);
    if (total >= this.data.settings.maxDeckSize) return false;
    const current = deck.cards.find(entry => entry.cardId === card.id)?.count || 0;
    const limit = (card.tags || []).includes('unique') ? this.data.settings.uniqueCopies : this.data.settings.maxCopies;
    if (current >= limit) return false;
    if ((card.tags || []).includes('lead')) {
      const leads = countTaggedCardsInDeck(this.data, deck, 'lead');
      if (leads >= this.data.settings.maxLeadCards) return false;
    }
    return true;
  }

  restoreRecoveryCard(deck, index) {
    const row = deck?.recoveryCards?.[index];
    if (!this.canRestoreRecoveryCard(deck, row)) return false;
    const card = this.data.cards.find(candidate => candidate.id === row.cardId);
    this.recordDeckEdit(deck, `${card.name} 복구`);
    const active = deck.cards.find(entry => entry.cardId === row.cardId);
    if (active) active.count += 1;
    else deck.cards.push({ cardId: row.cardId, count: 1 });
    row.count -= 1;
    if (row.count <= 0) deck.recoveryCards.splice(index, 1);
    if (!deck.recoveryCards.length) delete deck.recoveryCards;
    this.deckEditorMessage = { type: 'success', text: `${card.name} 1장을 복구 보관함에서 덱으로 되돌렸습니다.` };
    this.touchDeck(deck);
    this.setData(this.data);
    return true;
  }

  clearRecoveryCards(deck) {
    if (!deck || deck.official || !Array.isArray(deck.recoveryCards) || !deck.recoveryCards.length) return false;
    if (!confirm('복구 보관함의 카드를 모두 삭제할까요?')) return false;
    this.recordDeckEdit(deck, '복구 보관함 비우기');
    delete deck.recoveryCards;
    this.deckEditorMessage = { type: 'success', text: '복구 보관함을 비웠습니다.' };
    this.touchDeck(deck);
    this.setData(this.data);
    return true;
  }

  changeDeckCount(deck, card, delta) {
    if (deck?.official) return false;
    if (card.collectible === false || !cardAllowedInDeck(card, deck)) return false;
    const total = deck.cards.reduce((sum, row) => sum + row.count, 0);
    let row = deck.cards.find(candidate => candidate.cardId === card.id);
    const current = row?.count || 0;
    const limit = (card.tags || []).includes('unique') ? this.data.settings.uniqueCopies : this.data.settings.maxCopies;
    const leadCount = countTaggedCardsInDeck(this.data, deck, 'lead');
    const next = Math.max(0, Math.min(limit, current + delta));
    if (next === current || (delta > 0 && total >= this.data.settings.maxDeckSize)) return false;
    if (delta > 0 && (card.tags || []).includes('lead') && leadCount >= this.data.settings.maxLeadCards) {
      this.deckEditorMessage = { type: 'error', text: `주역 카드는 덱에 최대 ${this.data.settings.maxLeadCards}장까지 넣을 수 있습니다. 유일 제한과 별도로 계산됩니다.` };
      this.render();
      return false;
    }
    const before = deepClone(deck);
    this.recordDeckEdit(deck, `${card.name} ${delta > 0 ? '추가' : '제거'}`);
    if (!row) { row = { cardId: card.id, count: 0 }; deck.cards.push(row); }
    row.count = next;
    if (row.count === 0) deck.cards = deck.cards.filter(candidate => candidate !== row);
    this.touchDeck(deck);
    try {
      saveData(this.data);
    } catch (error) {
      const index = this.data.decks.findIndex(candidate => candidate.id === deck.id);
      if (index >= 0) this.data.decks[index] = before;
      const history = this.deckHistory(deck.id);
      history.undo.pop();
      this.deckEditorMessage = { type: 'error', text: error?.message || String(error) };
      this.render();
      return false;
    }
    if (!this.refreshDeckEditorAfterCountChange(deck)) this.render();
    return true;
  }

  renderData() {
    const panel = this.el('section','panel');
    panel.innerHTML = '<h2>저장 관리</h2><p>카드와 영웅은 현재 버전의 고정 콘텐츠를 사용합니다. 이 화면에서는 사용자 덱과 플레이 설정만 백업하거나 복구합니다.</p>';
    const msg = this.el('div','notice','덱 변경 내용은 현재 브라우저에 자동 저장됩니다.');
    const tools = this.el('div','toolbar');
    const backup = backupInfo();
    const restore = this.button('이전 저장 복구', () => {
      if (!confirm('마지막 정상 백업으로 되돌릴까요? 현재 덱과 설정은 교체됩니다.')) return;
      try {
        this.engine = null;
        this.setData(restoreBackupData(), { persist: false });
        msg.className = 'notice success';
        msg.textContent = '이전 저장을 복구했습니다.';
      } catch (error) {
        msg.className = 'notice error';
        msg.textContent = error.message;
      }
    });
    restore.disabled = !backup.available;
    tools.append(
      this.button('저장 파일 내보내기', () => this.downloadUserSave(), 'button primary'),
      this.button('저장 파일 불러오기', () => this.importUserSaveFile()),
      restore,
      this.button('기본 데이터 복원', () => { if (confirm('사용자 덱과 설정을 기본 상태로 초기화할까요?')) { this.engine = null; this.setData(resetData()); } }, 'button danger')
    );
    const backupLabel = backup.available
      ? `마지막 정상 백업: ${backup.savedAt ? new Date(backup.savedAt).toLocaleString() : '시간 정보 없음'}`
      : '아직 복구 가능한 이전 저장이 없습니다. 두 번째 저장부터 이전 정상 데이터가 자동 백업됩니다.';
    const officialCount = this.data.decks.filter(deck => deck.official && deck.retiredOfficial !== true).length;
    const userCount = this.data.decks.filter(deck => deck.official !== true && deck.systemOpponent !== true).length;
    const summary = this.el('div', 'notice success', `고정 카드 ${this.data.cards.length}종 · 고정 영웅 ${this.data.heroes.length}종 · 추천 구성 ${officialCount}개 · 내 덱 ${userCount}개`);
    panel.append(tools, summary, this.el('div', 'notice', backupLabel), msg);
    this.root.append(panel);
  }

  downloadUserSave() {
    const save = exportUserSave(this.data);
    this.downloadTextFile('magia-tcg-save.json', JSON.stringify(save, null, 2));
  }

  importUserSaveFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = async () => {
      if (!input.files?.[0]) return;
      try {
        const text = await input.files[0].text();
        this.engine = null;
        this.setData(importUserSave(JSON.parse(text)));
      } catch (error) {
        alert(`저장 파일을 불러오지 못했습니다: ${error.message}`);
      }
    };
    input.click();
  }

  renderHelp() {
    const shell = this.el('section', 'help-shell');
    const header = this.el('section', 'panel help-header');
    header.append(this.el('h2', '', '도움말과 훈련'), this.el('p', 'muted', '기초 훈련, 핵심 규칙과 조작 방법을 확인합니다.'));
    shell.append(header);

    const training = this.el('section', 'panel help-training-panel');
    training.append(this.el('h3', '', '기초 훈련'));
    const chapterGrid = this.el('div', 'help-training-grid');
    for (const chapter of TUTORIAL_CHAPTERS) {
      const done = this.tutorial.progress.completed?.includes(chapter.id);
      const card = this.el('article', `help-training-card ${done ? 'complete' : ''}`);
      card.append(this.el('span', 'badge', done ? '완료' : '미완료'), this.el('h4', '', chapter.title), this.el('p', 'muted', chapter.subtitle || '실제 전투 규칙으로 연습합니다.'), this.button(done ? '다시 시작' : '시작', () => this.startTutorialChapter(chapter.id), done ? 'button' : 'button primary'));
      chapterGrid.append(card);
    }
    training.append(chapterGrid);
    shell.append(training);

    const rules = this.el('section', 'panel');
    rules.innerHTML = `
      <h3>게임 안내</h3>
      <div class="help-grid">
        <article><h3>대전</h3><p>내 덱과 상대를 고르고 난이도를 선택한 뒤 경기를 시작합니다. 후공은 시작 패 4장과 마나 결정 1장을 받습니다.</p></article>
        <article><h3>덱과 카드</h3><p>덱 메뉴에서 내 덱, 추천 덱 구성과 카드 도감을 함께 확인합니다. 덱은 정확히 30장이고 일반 카드는 2장, 유일 카드는 1장까지 사용할 수 있습니다.</p></article>
        <article><h3>전투 조작</h3><p>카드를 누르면 상세 정보와 함께 카드 옆에 사용 버튼이 나타납니다. 더블클릭이나 드래그도 사용할 수 있으며 유효 대상과 소환 위치는 전장에서 강조됩니다.</p></article>
        <article><h3>영웅과 세력</h3><p>영웅은 각 덱에 저장됩니다. 덱의 주 세력 카드와 중립 카드만 사용할 수 있습니다.</p></article>
        <article><h3>무덤과 유폐</h3><p>대전 화면의 영역 버튼으로 실제 카드 목록을 확인합니다. 유폐 카드는 별도 효과가 없으면 일반적인 부활이나 회수 대상이 아닙니다.</p></article>
        <article><h3>저장과 공유</h3><p>설정의 데이터 관리에서 사용자 덱과 플레이 설정을 백업하거나 복구합니다. 카드와 영웅 정의는 현재 버전을 사용합니다.</p></article>
      </div>
      <h3>주요 키워드</h3>
      <p>도발, 보호막, 은신, 돌진, 속공, 흡혈, 면역, 출전, 등장, 중독, 연결, 봉합, 유폐, 프로젝트, 발견, 금단마도.</p>`;
    shell.append(rules);
    const footer = this.el('div', 'toolbar help-footer');
    const returnView = this.helpReturnView && !['help', 'tutorial'].includes(this.helpReturnView) ? this.helpReturnView : 'home';
    footer.append(this.button('돌아가기', () => this.navigate(returnView), 'button primary'));
    shell.append(footer);
    this.root.append(shell);
  }

}
