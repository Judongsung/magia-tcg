import { applyArtManifest } from './artManifest.js';
import { applyHeroDialogueManifest } from './heroDialogueManifest.js';

const factionFromId = id => id.startsWith('emp-') ? 'empire'
  : id.startsWith('suwume-') || id.startsWith('seria-') || id.startsWith('krapadila-') ? 'cult'
    : id.startsWith('tower-') || id.startsWith('bloodline-') || id.startsWith('hanna-') ? 'tower'
      : id.startsWith('principia-') ? 'principia'
        : id.startsWith('system-') ? 'system'
          : 'neutral';

// 세력은 카드 풀을 정하고, 아래 정체성 태그는 같은 세력 안의 아키타입을 구분한다.
// 옛 접두사를 런타임 규칙에서 직접 검사하지 않아도 되도록 모든 카드에 일관되게 부여한다.
const identityTagFromId = id => id.startsWith('emp-') ? 'empire'
  : id.startsWith('suwume-') ? 'suwume'
    : id.startsWith('seria-') ? 'seria'
      : id.startsWith('krapadila-') ? 'krapadila'
        : id.startsWith('hanna-') ? 'hanna'
          : id.startsWith('tower-') ? 'tower'
        : id.startsWith('bloodline-') ? 'bloodline'
          : id.startsWith('principia-') ? 'principia'
            : id.startsWith('association-') ? 'association'
              : id.startsWith('system-') ? 'system'
                : 'neutral';
const identityTags = (id, tags = []) => {
  const identity = identityTagFromId(id);
  return tags.includes(identity) ? [...tags] : [...tags, identity];
};

const unit = (id, name, cost, attack, health, text, tags = [], effects = [], options = {}) => ({
  id, name, faction: factionFromId(id), type: 'unit', cost, attack, health, text, tags: identityTags(id, tags), effects, ...options,
});
const spell = (id, name, cost, text, effects = [], tags = []) => ({
  id, name, faction: factionFromId(id), type: 'spell', cost, text, effects, tags: identityTags(id, tags),
});
const equipment = (id, name, cost, text, equip, effects = [], tags = []) => ({
  id, name, faction: factionFromId(id), type: 'equipment', cost, text, equip, effects, tags: identityTags(id, tags),
});
const project = (id, name, cost, text, stat, goal, progressLabel, effects = [], tags = [], projectOptions = {}) => ({
  id,
  name,
  faction: factionFromId(id),
  type: 'project',
  cost,
  text,
  project: { stat, goal, progressLabel, ...projectOptions },
  effects,
  tags: identityTags(id, ['unique', 'project', 'engine', ...tags]),
});


const DISPLAY_TEXT_KEYS = new Set(['text', 'description', 'prompt', 'label', 'progressLabel']);

export function normalizePlayerFacingText(value, { cardId = '', cardText = false } = {}) {
  let text = String(value ?? '');
  if (!text) return text;

  text = text
    .replaceAll('필드', '전장')
    .replaceAll('체력', '생명력')
    .replaceAll('묘지', '무덤')
    .replaceAll('스택', '중첩')
    .replaceAll('포메이션', '진형')
    .replaceAll('템포 우위', '전장 주도권')
    .replaceAll('중속 비트다운', '중반 압박')
    .replaceAll('비트다운', '중반 압박')
    .replaceAll('불완전한 사역마', '불안정한 마나 구조체')
    .replaceAll('내 턴이 시작될 때', '내 턴 시작:')
    .replaceAll('내 턴 시작 시', '내 턴 시작:')
    .replaceAll('내 턴이 끝날 때', '내 턴 종료:')
    .replaceAll('내 턴 종료 시', '내 턴 종료:')
    .replaceAll('진행 중 매 턴 처음으로', '진행 중 턴마다 처음으로')
    .replace(/에게 피해를 (\d+) 준다/g, '에게 $1 피해를 준다')
    .replace(/에게 (\d+) 피해\./g, '에게 $1 피해를 준다.')
    .replace(/카드 (\d+)장 드로우/g, '카드 $1장을 뽑는다')
    .replaceAll('드로우', '카드 뽑기')
    .replaceAll('파괴되면 무덤 대신 유폐된다.', '파괴되면 유폐된다.');

  if (cardText) {
    if (text === '생성 전용 토큰.') return '';
    let prior = null;
    while (prior !== text) {
      prior = text;
      text = text
        .replace(/(^|\s)주역\.\s*/g, '$1')
        .replace(/(^|\s)유일\.\s*/g, '$1')
        .replace(/(^|\s)생성 전용\.\s*/g, '$1')
        .replace(/(^|\s)프로젝트\.\s*/g, '$1');
    }
  }

  if (cardId === 'principia-prototype-drone') {
    text = text.replace(/^시제품\. 기술 단계가/, '시제품. 출전: 기술 단계가');
  } else if (cardId === 'principia-prototype-turret') {
    text = text.replace(/^시제품\. 기술 단계가/, '시제품. 출전: 기술 단계가');
  } else if (cardId === 'principia-precision-walker') {
    text = text.replace(/^속공\. 기술 단계가/, '속공. 출전: 기술 단계가');
  } else if (cardId === 'principia-self-improving-golem') {
    text = text.replace(/^도발\. 기술 단계가/, '도발. 출전: 기술 단계가');
  } else if (cardId === 'principia-chief-engineer') {
    text = text.replace(/^기술 단계가 0이면/, '출전: 기술 단계가 0이면');
  } else if (cardId === 'principia-apex-colossus') {
    text = text.replace(/^도발\. 보호막\. 기술 단계가/, '도발. 보호막. 출전: 기술 단계가');
  }

  if (new Set([
    'association-initiate', 'association-field-agent', 'association-specialist',
    'association-veteran', 'association-enforcement-officer', 'association-review-chief',
  ]).has(cardId)) text = text.replaceAll('소환할 수 있다', '사용할 수 있다');

  if (cardId === 'principia-missionary-joshua') {
    text = text.replace('이 하수인의 컨트롤러 기준', '이 하수인의 조종자 기준');
  }

  if (cardId === 'tower-forbidden-opening' && text.includes('다음 7종 중 하나를 독립적으로 5회 발동한다')) {
    text = '다음 7종 중 하나를 독립적으로 5회 발동한다. 같은 효과가 반복될 수 있다. ① 모든 적 하수인에게 3 피해를 준다. ② 상대 영웅에게 3 피해를 준다. ③ 심해의 수문장 하나를 소환한다. ④ 내 영웅을 4 회복한다. ⑤ 모든 아군 하수인에게 +1/+1을 부여한다. ⑥ 카드 2장을 뽑는다. ⑦ 불안정한 마나 구조체 하나를 소환한다.';
  }

  if (cardId === 'principia-engineer-heart-united-star' && text.includes('사용한 칸에 따라 발동한다')) {
    text = '출전: 사용한 칸에 따라 다음 효과를 발동한다. 1번: 전용 칸이 빈 무작위 엔지니어 하트 최대 둘을 덱에서 소환한다. 2번: 적 하수인 하나에게 8 피해를 준다. 3번: 모든 아군 하수인에게 보호막을 부여하고 내 영웅을 5 회복한다. 4번: 모든 적 하수인에게 4 피해를 준다. 5번: 카드 3장을 뽑는다. 6번: 모든 아군 엔지니어 하트에게 +2/+2를 부여하고, 이미 공격한 멤버에게 추가 공격 기회를 부여하며, 이 하수인은 돌진을 얻는다.';
  }

  if (cardId === 'tower-trickster-rabbit' && text === '트릭스터의 대소동으로 상대 전장에 소환되는 토끼.') text = '';

  return text.replace(/\s{2,}/g, ' ').trim();
}

function normalizeDisplayNode(node) {
  if (Array.isArray(node)) {
    for (const entry of node) normalizeDisplayNode(entry);
    return;
  }
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === 'string' && DISPLAY_TEXT_KEYS.has(key)) node[key] = normalizePlayerFacingText(value);
    else if (value && typeof value === 'object') normalizeDisplayNode(value);
  }
}

export const DEFAULT_CARDS = [
  project('emp-continental-campaign', '대륙 원정 계획', 2, '프로젝트. 착수 후 아군 하수인이 5회 공격하면 완료: 카드 2장을 뽑는다.', 'attacksMade', 5, '아군 공격', [
    { trigger: 'onProjectComplete', type: 'draw', amount: 2 },
  ], ['empire', 'draw']),
  project('suwume-toxic-ecosystem', '만독 생태계 조성', 2, '프로젝트. 착수 후 적에게 중독을 합계 6스택 부여하면 완료: 미세한 독방울 1장을 손에 생성하고 카드 1장을 뽑는다.', 'poisonApplied', 6, '부여한 중독', [
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'suwume-drop', zone: 'hand', side: 'friendly', amount: 1 },
    { trigger: 'onProjectComplete', type: 'draw', amount: 1 },
  ], ['suwume', 'poison', 'value']),
  project('seria-grand-web-project', '모신의 대망 직조', 2, '프로젝트. 착수 후 연결을 3회 만들면 완료: 모신의 실마리 1장을 손에 생성하고 카드 1장을 뽑는다.', 'linksCreated', 3, '만든 연결', [
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'seria-mother-thread', zone: 'hand', side: 'friendly', amount: 1 },
    { trigger: 'onProjectComplete', type: 'draw', amount: 1 },
  ], ['seria', 'link', 'value']),
  project('association-general-assembly-project', '정회원 총회 준비', 2, '프로젝트. 착수 후 하수인을 4장 사용하면 완료: 비용이 0인 현장 진압 명령 1장을 손에 생성한다.', 'unitsPlayed', 4, '사용한 하수인', [
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'association-field-order', zone: 'hand', side: 'friendly', amount: 1, costReduction: 99, minimumCost: 0 },
  ], ['association', 'admission', 'value']),
  project('tower-grand-thesis', '논문 방어', 2, '프로젝트. 착수 후 주문을 5회 사용하면 완료: 카드 2장을 뽑는다.', 'spellsPlayed', 5, '사용한 주문', [
    { trigger: 'onProjectComplete', type: 'draw', amount: 2 },
  ], ['tower', 'spell', 'draw']),
  project('tower-abyss-project', '금단마도체계: 심해', 1, '프로젝트. 착수 후 주문에 실제로 지불한 마나를 합계 8 기록하면 완료: 내 덱에서 금단마도 하나를 찾아 손으로 가져오고 비용을 2 감소시킨다. 그 카드의 비용은 7보다 낮아지지 않는다. 찾지 못했다면 카드 1장을 뽑는다.', 'spellManaSpent', 8, '지불한 주문 마나', [
    { trigger: 'onProjectComplete', type: 'searchCard', filter: { tag: 'forbidden-magic' }, fromZones: ['deck'], to: 'hand', fallbackDraw: 1, costReduction: 2, minimumCost: 7 },
  ], ['tower', 'secret-society', 'forbidden-support', 'search', 'cost-reduction']),
  project('bloodline-succession-rite', '붉은 밤의 계승식', 2, '프로젝트. 착수 후 내 영웅을 합계 6 회복하면 완료: 덱 또는 무덤에서 나탈리아 카스투노바를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', 'heroHealingDone', 6, '영웅 회복량', [
    { trigger: 'onProjectComplete', type: 'searchCard', cardId: 'bloodline-natalia', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['bloodline', 'healing', 'search', 'core']),
  project('principia-master-plan', '제3단계 완성 계획', 3, '프로젝트. 기술 단계 상승을 합계 3 기록하면 완료한다. 착수 전의 진척도 인정한다. 완료: 다목적 작업 드론 2장을 손에 생성한다.', 'technologyProgressGained', 3, '기술 단계 상승', [
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'principia-utility-drone', zone: 'hand', side: 'friendly', amount: 2 },
  ], ['principia', 'progress', 'prototype', 'value'], { retroactive: true }),
  project('principia-engineer-heart-stage', '엔지니어 하트 메인 스테이지', 2, '프로젝트. 진행 중 매 턴 처음으로, 이전에 기록하지 않은 엔지니어 하트를 전용 칸에 소환하면 기술 단계가 1 상승한다. 기술 단계 3을 달성하고 서로 다른 멤버 다섯을 전용 칸에 소환하면 완료: 내 덱 또는 무덤에서 하나된 별 엔지니어 하트를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', 'engineerHeartFormation', 5, '정위치 멤버', [
    { trigger: 'onProjectComplete', type: 'searchCard', cardId: 'principia-engineer-heart-united-star', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['principia', 'engineer-heart', 'progress', 'search', 'set-v085'], { engineerHeartProject: true }),
  unit('emp-recruit', '제국 신병', 1, 1, 2, '출전: 내 영웅을 1 회복한다.', [], [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 1 },
  ]),
  unit('emp-formation-trainee', '방진 수습병', 1, 1, 2, '도발.', ['taunt', 'empire', 'frontline', 'defense', 'set-v0798']),
  unit('emp-arms-bearer', '병기 운반병', 1, 2, 2, '이 하수인에게 처음 장비가 장착되면 생명력 +1.', ['empire', 'equipment', 'tempo', 'set-v0798'], [], { equipmentAttachedBuff: { health: 1, once: true } }),
  unit('emp-guard', '황실 친위대', 2, 2, 4, '도발.', ['taunt']),
  unit('emp-smith', '제국 대장장이', 2, 2, 2, '출전: 선택한 아군 하수인에게 공격력 +1.', [], [
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', attack: 1, health: 0 },
  ]),
  unit('emp-rider', '평원 기마병', 3, 3, 2, '돌진.', ['charge']),
  unit('emp-medic', '전선 의무관', 3, 2, 4, '출전: 내 영웅을 2 회복한다.', [], [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 2 },
  ]),
  unit('emp-standard', '황금 군기수', 3, 2, 4, '출전: 다른 모든 아군 하수인에게 공격력 +1.', [], [
    { trigger: 'onPlay', type: 'buff', target: 'allOtherFriendlyUnits', attack: 1, health: 0 },
  ]),
  unit('emp-general', '무장 장군', 5, 5, 5, '출전: 선택한 적 하수인에게 2 피해.', [], [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 2 },
  ]),
  {
    ...unit('emp-pyeonggang', '황녀 평강', 7, 5, 7, '주역. 유일. 출전: 황실 친위대 하나를 소환한다. 내 황실 친위대의 공격력은 이 하수인의 현재 공격력과 같다.', ['unique', 'lead'], [
      { trigger: 'onPlay', type: 'summon', cardId: 'emp-guard', amount: 1 },
    ]),
    auras: [
      { type: 'setAttackFromSource', target: 'allOtherFriendlyUnits', filter: { cardId: 'emp-guard' } },
    ],
  },
  equipment('emp-blade', '수월검', 2, '선택한 아군 하수인에게 장착한다. 장착된 하수인은 공격력 +2와 속공을 얻는다.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 2, health: 0, grantTags: ['rush'],
  }),
  {
    ...unit('emp-armorer', '제국 군수관', 3, 2, 4, '이 하수인이 필드에 있는 동안 내 장비 카드의 비용이 1 감소한다.'),
    costModifiers: [
      { side: 'friendly', operation: 'add', amount: -1, filter: { type: 'equipment' } },
    ],
  },
  spell('emp-royal-summons', '황실 소집령', 2, '내 덱 또는 무덤에서 황녀 평강을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'emp-pyeonggang', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['empire', 'search', 'core']),
  unit('emp-princess-escort', '황녀의 선도 친위대', 4, 3, 4, '도발. 출전: 내 덱 또는 무덤에서 황녀 평강을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', ['taunt', 'empire', 'search', 'core', 'pyeonggang'], [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'emp-pyeonggang', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ]),
  spell('emp-command', '진군 명령', 3, '모든 아군 하수인에게 +1/+1.', [
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 1 },
  ]),
  spell('emp-volley', '제국식 일제사격', 4, '모든 적 하수인에게 3 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 3 },
  ]),


  unit('emp-supply-quartermaster', '황실 병참장교', 3, 3, 4, '출전: 수월검 1장을 손에 생성한다.', ['empire', 'equipment', 'value', 'branch-equipment'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'emp-blade', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  spell('emp-arsenal-ledger', '군수 병기대장', 2, '내 덱에서 제국 군수관 또는 황실 병참장교 중 무작위 하나를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardIds: ['emp-armorer', 'emp-supply-quartermaster'], fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
  ], ['empire', 'search', 'equipment', 'core', 'branch-equipment']),
  {
    ...unit('emp-cheonha-general', '천하대장군', 5, 5, 5, '속공. 출전: 장비가 장착된 아군 하수인이 있다면 자신에게 공격력 +1. 지하여장군과 함께 필드에 있는 동안 공격력 +3, 생명력 +1.', ['rush', 'empire', 'equipment', 'finisher', 'branch-equipment'], [
      { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 0, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { equipped: true } }] },
    ]),
    auras: [
      { type: 'stat', target: 'self', attack: 3, health: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { cardId: 'emp-jiha-general' } }] },
    ],
  },
  {
    ...unit('emp-jiha-general', '지하여장군', 5, 3, 8, '도발. 천하대장군과 함께 필드에 있는 동안 공격력 +1, 생명력 +3.', ['taunt', 'empire', 'defense', 'finisher', 'branch-defense']),
    auras: [
      { type: 'stat', target: 'self', attack: 1, health: 3, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { cardId: 'emp-cheonha-general' } }] },
    ],
  },
  spell('emp-guard-rotation', '친위대 교대', 3, '황실 친위대 하나를 소환한다. 장비가 장착된 아군 하수인이 있다면 내 영웅을 1 회복한다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'emp-guard', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor' },
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { equipped: true } }] },
  ], ['empire', 'summon', 'defense', 'branch-defense']),
  spell('emp-final-march', '결전의 진군', 4, '모든 아군 하수인에게 공격력 +2.', [
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 2, health: 0 },
  ], ['empire', 'buff', 'finisher', 'branch-wide']),


  {
    ...unit('emp-emperor-incarnate', '제국 황제', 9, 5, 8, '주역. 유일. 도발. 처음 죽을 때 제국 황제 · 무투를 소환한다.', ['unique', 'lead', 'taunt', 'empire', 'high-value', 'finisher'], [
      { trigger: 'onDeath', type: 'summon', cardId: 'emp-emperor-martial', amount: 1, oncePerGameKey: 'emp-emperor-martial-phase' },
    ]),
  },
  {
    ...unit('emp-emperor-martial', '제국 황제 · 무투', 9, 6, 6, '생성 전용. 속공. 처음 죽을 때 제국 황제 · 마공을 소환한다.', ['rush', 'empire', 'generated', 'high-value'], [
      { trigger: 'onDeath', type: 'summon', cardId: 'emp-emperor-arcane', amount: 1, oncePerGameKey: 'emp-emperor-arcane-phase' },
    ]),
    token: true,
    collectible: false,
  },
  {
    ...unit('emp-emperor-arcane', '제국 황제 · 마공', 9, 7, 5, '생성 전용. 속공. 등장: 모든 적 하수인에게 1 피해.', ['rush', 'empire', 'generated', 'high-value'], [
      { trigger: 'onEnter', type: 'damage', target: 'allEnemyUnits', amount: 1 },
    ]),
    token: true,
    collectible: false,
  },
  spell('emp-imperial-campaign', '황제 친정', 9, '황실 친위대 둘을 소환하고 모든 아군 하수인에게 +1/+1을 부여한 뒤 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'emp-guard', amount: 2, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 1 },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ], ['empire', 'high-value', 'summon', 'buff', 'finisher']),



  // 제국 무인 — 공격 순서와 태세 전환으로 전투 우위를 만든다.
  unit('emp-martial-disciple', '무인회 수련생', 1, 1, 2, '연계: 이번 턴에 다른 아군이 공격했다면 공격력 +1.', ['empire', 'martial', 'combo', 'set-v053'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 0, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
  ]),
  unit('emp-following-disciple', '앞장서지 않는 수련생', 1, 2, 1, '이 하수인이 공격할 때, 이번 턴에 다른 아군 하수인이 먼저 공격했다면 이번 전투 동안 공격력 +1.', ['empire', 'martial', 'combo', 'tempo', 'set-v0798'], [], { comboAttackBonus: 1 }),
  unit('emp-needle-adept', '침도 수련자', 2, 2, 3, '출전: 선택한 적 하수인에게 1 피해를 줄 수 있다. 연계: 같은 대상에게 1 피해를 추가로 준다.', ['empire', 'martial', 'combo', 'removal', 'set-v053'], [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'needleTarget', amount: 1, optionalTarget: true },
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'needleTarget', amount: 1, optionalTarget: true, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
  ]),
  unit('emp-iron-body-practitioner', '비신강술 수행자', 2, 2, 4, '도발. 연계: 생명력 +1.', ['taunt', 'empire', 'martial', 'defense', 'combo', 'set-v053'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 0, health: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
  ]),
  unit('emp-flowing-step-swordswoman', '유보검 보법가', 3, 3, 3, '돌진. 연계: +1/+1.', ['charge', 'empire', 'martial', 'tempo', 'combo', 'set-v053'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
  ]),
  spell('emp-incheok-fist', '인척의 권각', 2, '선택한 아군 하수인에게 공격력 +2. 연계: +1/+1을 추가로 부여한다.', [
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'martialTarget', attack: 2, health: 0 },
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'martialTarget', attack: 1, health: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
  ], ['empire', 'martial', 'combo', 'buff', 'set-v053']),
  spell('emp-stance-transition', '공수 전환', 2, '선택한 아군 하수인에게 공격 태세 또는 방어 태세를 부여한다.', [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'emp-stance-transition', prompt: '무인이 취할 태세를 선택하세요.', options: [
      { id: 'attack', label: '공격 태세', description: '선택한 아군 하수인에게 공격력 +2.', aiScore: 4.4, effects: [
        { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'stanceTarget', attack: 2, health: 0 },
      ] },
      { id: 'defense', label: '방어 태세', description: '선택한 아군 하수인에게 생명력 +3.', aiScore: 4.8, effects: [
        { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'stanceTarget', attack: 0, health: 3 },
      ] },
    ] },
  ], ['empire', 'martial', 'stance', 'choice', 'buff', 'set-v053']),
  unit('emp-bishin-master', '비신강술 사범', 4, 4, 5, '출전: 상처 입은 다른 아군 하수인이 있다면 +1/+1.', ['empire', 'martial', 'midrange', 'set-v053'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { damaged: true } }] },
  ]),
  unit('emp-watermoon-swordmaster', '수월검의 달인', 5, 5, 5, '속공. 연계: 공격력 +2.', ['rush', 'empire', 'martial', 'combo', 'finisher', 'set-v053'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 2, health: 0, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
  ]),
  {
    ...unit('emp-martial-instructor', '제국 무인회 교두', 4, 3, 5, '다른 아군 무인은 공격력 +1. 연계: 카드 1장을 뽑는다.', ['empire', 'martial', 'engine', 'combo', 'set-v053'], [
      { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
    ]),
    auras: [
      { type: 'stat', target: 'allOtherFriendlyUnits', attack: 1, health: 0, filter: { tag: 'martial' } },
    ],
  },
  spell('emp-grand-tournament', '천하 무인대회', 6, '무인회 수련생 둘을 소환하고 모든 아군 무인에게 +1/+1.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'emp-martial-disciple', amount: 2, target: 'chosenFriendlyEmptySlot', targetKey: 'tournamentAnchor', optionalTarget: true },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 1, filter: { tag: 'martial' } },
  ], ['empire', 'martial', 'summon', 'high-value', 'finisher', 'set-v053']),


  // 검객 하란 — 넓은 전장이나 호위대가 아니라, 홀로 서서 정확한 일기토를 만들 때 가장 강하다.
  project('emp-haran-hellscape', '지옥도', 1, '프로젝트. 이 카드를 사용한 이후, 이번 대전에서 내 전장에는 하수인이 동시에 둘 이상 존재할 수 없으며 내 하수인은 도발을 얻는다. 착수 후 검객 하란을 소환하면 완료: 붉은 꽃밭 1장을 손에 생성한다.', 'unitsSummoned', 1, '검객 하란 소환', [
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'emp-red-flower-field', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['empire', 'haran', 'duelist', 'solitude', 'restriction', 'set-v0783'], { cardId: 'emp-haran', boardUnitLimit: 1, grantTagsToFriendlyUnits: ['taunt'] }),
  {
    ...spell('emp-red-flower-field', '붉은 꽃밭', 5, '생성 전용. 내 무덤 또는 유폐 공간의 검객 하란을 필드에 소환한다. 이 효과로 소환된 하란은 돌진을 얻고, 단독 결투 효과 대신 능력치가 15/1이 된다.', [
      { trigger: 'onPlay', type: 'searchCard', cardId: 'emp-haran', fromZones: ['graveyard', 'exile'], to: 'board', allowExileRecovery: true, summonTransform: { baseAttack: 15, baseHealth: 1, grantTags: ['charge'], suppressIntrinsicAuras: true } },
    ], ['empire', 'haran', 'duelist', 'resurrection', 'charge', 'finisher', 'generated', 'set-v0783']),
    token: true,
    collectible: false,
  },
  spell('emp-haran-victory-road', '검객의 승부행', 2, '내 덱 또는 무덤에서 검객 하란을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'emp-haran', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['empire', 'haran', 'duelist', 'search', 'core', 'set-v056', 'set-v0783']),
  unit('emp-haran-page', '외길의 수련자', 1, 1, 3, '출전: 내 전장에 다른 아군 하수인이 없다면 카드 1장을 뽑는다.', ['empire', 'haran', 'duelist', 'solitude', 'draw', 'set-v056'], [
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
  ]),
  {
    ...unit('emp-haran-escort', '외길의 검객', 2, 1, 3, '내 전장에 다른 아군 하수인이 없는 동안 +3/+3.', ['empire', 'haran', 'duelist', 'solitude', 'set-v056']),
    auras: [
      { type: 'stat', target: 'self', attack: 3, health: 3, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
    ],
  },
  equipment('emp-sheathed-momentum', '납검의 기세', 2, '선택한 아군 하수인에게 장착한다. 장착된 하수인은 +1/+2. 내 전장에 그 하수인 외의 다른 아군 하수인이 없다면 추가로 +1/+1.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 1, health: 2,
  }, [
    { trigger: 'onEquip', type: 'buff', target: 'equippedHost', attack: 1, health: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
  ], ['empire', 'haran', 'duelist', 'solitude', 'equipment', 'set-v056']),
  {
    ...spell('emp-single-stroke-challenge', '일합 승부장', 2, '내 전장에 아군 하수인이 정확히 하나 있다면 모든 적 하수인에게 2 피해를 주고 그 하수인에게 +1/+2. 적 전장에도 하수인이 정확히 하나 있다면 공격력 +2를 추가로 부여한다.', [
      { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
      { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 2, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
      { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 2, health: 0, conditions: [
        { type: 'unitCount', side: 'friendly', min: 1, max: 1 },
        { type: 'unitCount', side: 'enemy', min: 1, max: 1 },
      ] },
    ], ['empire', 'haran', 'duelist', 'solitude', 'removal', 'buff', 'set-v056']),
    conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }, { type: 'unitCount', side: 'enemy', min: 1 }],
  },
  unit('emp-haran-retainer', '비바람의 도전자', 3, 3, 5, '속공. 출전: 내 전장에 다른 아군 하수인이 없다면 +2/+1. 적 전장에도 하수인이 정확히 하나 있다면 추가로 +1/+1.', ['rush', 'empire', 'haran', 'duelist', 'solitude', 'removal', 'set-v056'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 2, health: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 1, conditions: [
      { type: 'unitCount', side: 'friendly', min: 1, max: 1 },
      { type: 'unitCount', side: 'enemy', min: 1, max: 1 },
    ] },
  ]),
  {
    ...spell('emp-moonlit-final-duel', '월하의 결전', 4, '이번 게임에서 지옥도에 착수했어야 사용할 수 있다. 내 전장에 아군 하수인이 정확히 하나 있다면 그 하수인에게 +3/+3을 부여하고 모든 적 하수인에게 3 피해. 적 전장에도 하수인이 정확히 하나 있다면 내 하수인에게 공격력 +3을 추가로 부여한다.', [
      { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 3, health: 3, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
      { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 3, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
      { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 3, health: 0, conditions: [
        { type: 'unitCount', side: 'friendly', min: 1, max: 1 },
        { type: 'unitCount', side: 'enemy', min: 1, max: 1 },
      ] },
    ], ['empire', 'haran', 'duelist', 'solitude', 'removal', 'finisher', 'set-v056']),
    conditions: [{ type: 'projectStarted', side: 'friendly', cardId: 'emp-haran-hellscape' }, { type: 'unitCount', side: 'friendly', min: 1, max: 1 }, { type: 'unitCount', side: 'enemy', min: 1 }],
  },
  {
    ...unit('emp-haran', '검객 하란', 5, 1, 1, '주역. 유일. 속공. 내 전장에 다른 아군 하수인이 없는 동안 8/8과 도발이 된다. 적 전장에 하수인이 정확히 하나 있다면 그 하수인의 공격력만큼 공격력과 생명력을 추가로 얻는다.', ['unique', 'lead', 'rush', 'empire', 'haran', 'duelist', 'solitude', 'core', 'high-value', 'finisher', 'set-v056']),
    auras: [
      { type: 'stat', target: 'self', attack: 7, health: 7, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
      { type: 'grantTag', target: 'self', tag: 'taunt', conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
      { type: 'statFromSoleEnemyAttack', target: 'self', attackScale: 1, healthScale: 1, conditions: [{ type: 'unitCount', side: 'enemy', min: 1, max: 1 }] },
    ],
  },

  unit('suwume-larva', '스우메의 유충', 1, 1, 1, '출전: 선택한 적에게 중독을 부여한다.', [], [
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemy', status: 'poison', stacks: 1, duration: 2 },
  ]),
  unit('suwume-cultist', '극소신의 신도', 2, 2, 2, '죽음: 무작위 적 하수인에게 중독을 부여한다.', [], [
    { trigger: 'onDeath', type: 'applyStatus', target: 'randomEnemyUnit', status: 'poison', stacks: 1, duration: 2 },
  ]),
  unit('suwume-viper', '독니 사역마', 2, 1, 3, '흡혈.', ['lifesteal']),
  unit('suwume-alchemist', '독액 연금술사', 3, 3, 4, '출전: 중독된 적 하수인이 있다면 하나에게 2 피해.', [], [
    { trigger: 'onPlay', type: 'damage', target: 'chosenPoisonedEnemyUnit', amount: 2, optionalTarget: true },
  ]),
  unit('suwume-serpentia', '극소신의 사도, 세르펜티아', 5, 4, 6, '주역. 유일. 출전: 모든 적 하수인에게 중독을 부여하고 1 피해를 준다. 내 턴이 시작될 때 모든 적 하수인에게 중독을 부여한다.', ['unique', 'lead'], [
    { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1, duration: 2 },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1 },
    { trigger: 'turnStart', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1, duration: 2 },
  ]),
  unit('suwume-god', '극소신 스우메', 5, 6, 8, '주역. 유일. 출전: 카드 1장을 뽑은 뒤 상대 덱에 극소신 스우메의 분신 7장을 섞어 넣는다.', ['unique', 'lead'], [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'suwume-fragment', zone: 'deck', side: 'enemy', amount: 7, shuffle: true },
  ]),
  unit('suwume-inoculator', '독침 주입자', 2, 2, 3, '출전: 선택한 적에게 중독을 부여한다.', [], [
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemy', status: 'poison', stacks: 1, duration: 2 },
  ]),
  unit('suwume-blightguard', '부패의 호위충', 3, 2, 5, '도발. 죽음: 무작위 적 하수인에게 중독을 부여한다.', ['taunt'], [
    { trigger: 'onDeath', type: 'applyStatus', target: 'randomEnemyUnit', status: 'poison', stacks: 1, duration: 2 },
  ]),
  unit('suwume-plaguecaller', '역병을 부르는 자', 4, 3, 5, '출전: 중독된 적 하수인이 있었다면 카드 1장을 뽑고, 모든 중독된 적 하수인에게 중독 스택만큼 피해를 준다.', [], [
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'unitCount', side: 'enemy', min: 1, filter: { status: 'poison' } }] },
    { trigger: 'onPlay', type: 'damageFromStatus', target: 'allEnemyUnits', status: 'poison', multiplier: 1 },
  ]),
  {
    ...unit('suwume-fragment', '극소신 스우메의 분신', 1, 1, 1, '생성 전용. 뽑을 때 자동으로 소환되고 카드를 1장 더 뽑는다. 등장: 소환자 필드의 모든 하수인에게 중독과 흡혈 중독을 부여한다. 이 중독 피해만큼 분신을 섞은 상대 영웅이 회복한다.', [], [
      { trigger: 'onDraw', type: 'moveCard', target: 'selfCard', to: 'board' },
      { trigger: 'onDraw', type: 'draw', amount: 1 },
      { trigger: 'onEnter', type: 'applyStatus', target: 'allFriendlyUnits', status: 'lifestealPoison', stacks: 1, applierSide: 'enemy' },
      { trigger: 'onEnter', type: 'applyStatus', target: 'allFriendlyUnits', status: 'poison', stacks: 1, duration: 2, applierSide: 'enemy' },
    ]),
    token: true,
    collectible: false,
  },
  spell('suwume-divine-revelation', '극소신의 계시', 2, '내 덱 또는 무덤에서 극소신 스우메를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'suwume-god', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['suwume', 'search', 'core']),
  spell('suwume-apostle-omen', '사도의 독계', 2, '내 덱 또는 무덤에서 극소신의 사도, 세르펜티아를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'suwume-serpentia', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['suwume', 'search', 'core', 'serpentia']),
  spell('suwume-drop', '미세한 독방울', 1, '선택한 적에게 1 피해를 주고 중독을 부여한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemy', targetKey: 'victim', amount: 1 },
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemy', targetKey: 'victim', status: 'poison', stacks: 1, duration: 2 },
  ]),
  spell('suwume-spread', '독의 확산', 2, '모든 적 하수인에게 중독을 부여한다.', [
    { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1, duration: 2 },
  ]),
  spell('suwume-burst', '폭독', 3, '적 하수인 하나를 선택한다. 그 하수인이 중독 상태라면 폭독을 부여하고, 아니라면 중독을 부여한다. 그 후 그 하수인에게 2 피해를 준다. 폭독에 걸린 하수인이 죽으면 조종자에게 사망 당시 중독 스택만큼 피해를 준다.', [
    {
      trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemyUnit', targetKey: 'victim',
      status: 'poison', stacks: 1, duration: 2,
      ifTargetHasStatus: { status: 'poison', applyStatus: 'explosivePoison', stacks: 1, duration: null },
    },
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'victim', amount: 2 },
  ]),
  spell('suwume-venom-offering', '독액 공양', 2, '선택한 아군 하수인에게 중독을 부여하고 카드 1장을 뽑는다. 그 하수인이 이미 중독되어 있었다면 1장을 더 뽑는다.', [
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenFriendlyUnit', targetKey: 'offering', status: 'poison', stacks: 1, duration: 2, drawIfTargetAlreadyHasStatus: { status: 'poison', amount: 1 } },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ]),
  spell('suwume-prolong', '독성의 연명', 2, '선택한 중독된 적 하수인의 중독 지속 시간을 1턴 연장하고 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'extendStatus', target: 'chosenPoisonedEnemyUnit', status: 'poison', duration: 1 },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ]),
  spell('suwume-purge', '독성 정제', 1, '선택한 아군 하수인의 중독을 제거한다.', [
    { trigger: 'onPlay', type: 'removeStatus', target: 'chosenPoisonedFriendlyUnit', status: 'poison' },
  ]),


  unit('suwume-poison-vessel', '독을 품은 제물', 2, 3, 3, '출전: 자신에게 중독을 부여한다. 죽음: 카드 1장을 뽑는다.', ['suwume', 'self-poison', 'draw', 'branch-self-poison'], [
    { trigger: 'onPlay', type: 'applyStatus', target: 'self', status: 'poison', stacks: 1, duration: 2 },
    { trigger: 'onDeath', type: 'draw', amount: 1 },
  ]),
  spell('suwume-venom-transfer', '독성 전이', 3, '선택한 아군 하수인의 중독을 제거하고 2 회복한다. 그 후 선택한 적에게 중독을 부여한다.', [
    { trigger: 'onPlay', type: 'removeStatus', target: 'chosenPoisonedFriendlyUnit', targetKey: 'donor', status: 'poison' },
    { trigger: 'onPlay', type: 'repair', target: 'chosenPoisonedFriendlyUnit', targetKey: 'donor', amount: 2 },
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemy', status: 'poison', stacks: 1, duration: 2 },
  ], ['suwume', 'cleanse', 'healing', 'poison', 'branch-self-poison']),
  unit('suwume-explosive-hunter', '폭독 사냥충', 4, 3, 4, '속공. 출전: 중독된 적 하수인 하나에게 1 피해를 줄 수 있다.', ['rush', 'suwume', 'tempo', 'branch-tempo'], [
    { trigger: 'onPlay', type: 'damage', target: 'chosenPoisonedEnemyUnit', amount: 1, optionalTarget: true },
  ]),
  unit('suwume-venom-bramble', '독가시 번데기', 3, 2, 5, '도발. 피해를 받을 때 피해를 준 하수인에게 중독을 부여한다.', ['taunt', 'suwume', 'control', 'branch-control'], [
    { trigger: 'onTakeDamage', type: 'applyStatus', target: 'eventSourceUnit', status: 'poison', stacks: 1, duration: 2 },
  ]),
  spell('suwume-venom-reflux', '독액 환류', 3, '선택한 중독된 적 하수인에게 3 피해를 주고 내 영웅을 2 회복한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenPoisonedEnemyUnit', amount: 3 },
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 2 },
  ], ['suwume', 'removal', 'healing', 'branch-control']),


  unit('suwume-plague-matriarch', '만독의 모체', 8, 4, 7, '도발. 출전: 모든 적 하수인에게 중독을 부여하고 1 피해를 준다.', ['taunt', 'suwume', 'high-value', 'control'], [
    { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1, duration: 2 },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1 },
  ]),
  spell('suwume-great-cycle', '만독대순환', 6, '모든 적 하수인에게 중독을 부여하고 중독 스택만큼 피해를 준다. 내 영웅을 3 회복하고 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1, duration: 2 },
    { trigger: 'onPlay', type: 'damageFromStatus', target: 'allEnemyUnits', status: 'poison', multiplier: 1 },
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 3 },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ], ['suwume', 'high-value', 'poison', 'area-removal', 'healing']),


  unit('seria-threadling', '실잣는 새끼거미', 1, 1, 3, '출전: 다른 하수인이 있다면 하나와 연결한다.', [], [
    { trigger: 'onPlay', type: 'connect', target: 'self', secondaryTarget: 'chosenOtherUnit', optionalSecondaryTarget: true },
  ]),
  {
    ...unit('seria-knotclaw-spiderling', '매듭발톱 새끼거미', 1, 1, 3, '이 하수인이 연결되어 있는 동안 공격력 +1.', ['seria', 'link', 'tempo', 'set-v0798']),
    auras: [
      { type: 'stat', target: 'self', attack: 1, health: 0, filter: { connected: true } },
    ],
  },
  unit('seria-stitcher', '거미줄 봉합사', 2, 2, 3, '출전: 상처 입은 아군 하수인 하나를 2 봉합한다.', [], [
    { trigger: 'onPlay', type: 'repair', target: 'chosenDamagedFriendlyUnit', amount: 2, optionalTarget: true },
  ]),
  unit('seria-duelist', '결투실을 뽑는 자', 3, 3, 4, '속공. 출전: 선택한 적 하수인과 연결한다.', ['rush'], [
    { trigger: 'onPlay', type: 'connect', target: 'self', secondaryTarget: 'chosenEnemyUnit' },
  ]),
  unit('seria-matron', '모신의 직조관', 4, 3, 6, '도발. 출전: 선택한 아군 하수인과 연결한다.', ['taunt'], [
    { trigger: 'onPlay', type: 'connect', target: 'self', secondaryTarget: 'chosenFriendlyUnit' },
  ]),
  {
    ...unit('seria-silk-token', '실거미', 1, 1, 1, '생성 전용 토큰.'),
    token: true,
    collectible: false,
  },
  unit('seria-broodkeeper', '실거미 보육사', 2, 2, 2, '출전: 실거미 하나를 소환한다.', [], [
    { trigger: 'onPlay', type: 'summon', cardId: 'seria-silk-token', amount: 1 },
  ]),
  unit('seria-silk-bastion', '실막의 수호자', 3, 2, 5, '도발. 출전: 다른 아군 하수인이 있다면 하나와 연결한다.', ['taunt'], [
    { trigger: 'onPlay', type: 'connect', target: 'self', secondaryTarget: 'chosenFriendlyUnit', optionalSecondaryTarget: true },
  ]),
  unit('seria-cocoon-sentinel', '고치 파수꾼', 4, 3, 6, '죽음: 실거미 하나를 소환한다.', [], [
    { trigger: 'onDeath', type: 'summon', cardId: 'seria-silk-token', amount: 1 },
  ]),
  {
    ...unit('seria-goddess', '거미모신 세리아', 7, 5, 9, '주역. 유일. 도발. 출전: 다른 아군 하수인 최대 둘과 연결하고 상처 입은 모든 아군 하수인을 2 봉합한 뒤 카드 1장을 뽑는다. 연결된 다른 아군 하수인은 +1/+1. 내 턴이 시작될 때 상처 입은 모든 아군 하수인을 1 봉합한다.', ['unique', 'lead', 'taunt'], [
      { trigger: 'onPlay', type: 'connect', target: 'self', secondaryTarget: 'allOtherFriendlyUnits', optionalSecondaryTarget: true },
      { trigger: 'onPlay', type: 'repair', target: 'allDamagedFriendlyUnits', amount: 2, optionalTarget: true },
      { trigger: 'onPlay', type: 'draw', amount: 1 },
      { trigger: 'turnStart', type: 'repair', target: 'allDamagedFriendlyUnits', amount: 1 },
    ]),
    auras: [
      { type: 'stat', target: 'allOtherFriendlyUnits', attack: 1, health: 1, filter: { connected: true } },
    ],
  },
  spell('seria-mother-thread', '모신의 실마리', 2, '내 덱 또는 무덤에서 거미모신 세리아를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'seria-goddess', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['seria', 'search', 'core']),
  spell('seria-duel-web', '결투의 거미줄', 2, '선택한 아군 하수인과 적 하수인을 연결한다.', [
    { trigger: 'onPlay', type: 'connect', target: 'chosenFriendlyUnit', targetKey: 'ally', secondaryTarget: 'chosenEnemyUnit', secondaryTargetKey: 'enemy' },
  ]),
  spell('seria-mending', '모신의 봉합', 3, '상처 입은 모든 아군 하수인을 2 봉합하고 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'repair', target: 'allDamagedFriendlyUnits', amount: 2, optionalTarget: true },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ]),
  spell('seria-unravel', '포획실 조이기', 1, '선택한 연결된 적 하수인에게 2 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenConnectedEnemyUnit', amount: 2 },
  ], ['seria', 'connect', 'removal']),


  unit('seria-knot-hunter', '매듭 사냥꾼', 3, 3, 4, '출전: 연결된 아군 하수인이 있다면 자신에게 +1/+1.', ['seria', 'tempo', 'branch-link-tempo'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { connected: true } }] },
  ]),
  unit('seria-cross-stitcher', '교차 봉합사', 3, 2, 4, '출전: 상처 입은 아군 하수인 하나를 2 봉합하고, 다른 아군 하수인 하나와 연결할 수 있다.', ['seria', 'repair', 'branch-repair'], [
    { trigger: 'onPlay', type: 'repair', target: 'chosenDamagedFriendlyUnit', amount: 2, optionalTarget: true },
    { trigger: 'onPlay', type: 'connect', target: 'self', secondaryTarget: 'chosenFriendlyUnit', optionalSecondaryTarget: true },
  ]),
  unit('seria-funeral-cocoon', '장송 고치 직조자', 5, 4, 5, '죽음: 실거미 둘을 소환한다.', ['seria', 'death', 'token', 'branch-token'], [
    { trigger: 'onDeath', type: 'summon', cardId: 'seria-silk-token', amount: 2 },
  ]),
  spell('seria-hunting-thread', '사냥의 포획실', 2, '선택한 아군 하수인에게 +1/+2를 부여하고 선택한 적 하수인과 연결한다.', [
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'hunter', attack: 1, health: 2 },
    { trigger: 'onPlay', type: 'connect', target: 'chosenFriendlyUnit', targetKey: 'hunter', secondaryTarget: 'chosenEnemyUnit', secondaryTargetKey: 'prey' },
  ], ['seria', 'connect', 'buff', 'branch-link-tempo']),
  spell('seria-mother-hatching', '모신의 부화', 4, '실거미 둘을 소환하고 상처 입은 모든 아군 하수인을 1 봉합한다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'seria-silk-token', amount: 2, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor' },
    { trigger: 'onPlay', type: 'repair', target: 'allDamagedFriendlyUnits', amount: 1, optionalTarget: true },
  ], ['seria', 'summon', 'repair', 'branch-token']),


  unit('seria-ancient-cocoon', '태고의 대고치', 7, 4, 8, '도발. 보호막. 출전: 다른 아군 하수인들과 연결한다. 죽음: 실거미 둘을 소환한다.', ['taunt', 'shield', 'seria', 'high-value', 'defense'], [
    { trigger: 'onPlay', type: 'connect', target: 'self', secondaryTarget: 'allOtherFriendlyUnits', optionalSecondaryTarget: true },
    { trigger: 'onDeath', type: 'summon', cardId: 'seria-silk-token', amount: 2 },
  ]),
  spell('seria-grand-weaving', '모신의 대직조', 8, '실거미 둘을 소환하고 모든 아군 하수인에게 +1/+2를 부여한다. 상처 입은 모든 아군 하수인을 2 봉합하고 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'seria-silk-token', amount: 2, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 2 },
    { trigger: 'onPlay', type: 'repair', target: 'allDamagedFriendlyUnits', amount: 2, optionalTarget: true },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ], ['seria', 'high-value', 'summon', 'repair', 'buff']),

  {
    ...unit('association-initiate', '협회 5급 해결사', 3, 4, 4, '이번 게임에서 내 영웅 능력을 1회 이상 사용했다면 소환할 수 있다.'),
    admissionConditions: [
      { type: 'gameStat', side: 'friendly', stat: 'heroPowerUses', min: 1 },
    ],
  },
  {
    ...spell('association-order-token', '현장 지시서', 1, '생성 전용. 선택한 아군 하수인에게 공격력 +1.', [
      { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', attack: 1, health: 0 },
    ], ['association', 'generated']),
    token: true,
    collectible: false,
  },
  {
    ...unit('association-field-staff-token', '현장 파견 인원', 1, 1, 1, '생성 전용 토큰.', ['association', 'generated']),
    token: true,
    collectible: false,
  },
  unit('association-apprentice', '협회 수습 회원', 1, 1, 3, '조건 없이 현장에 투입할 수 있는 수습 회원.', ['association', 'basic']),
  unit('association-clerk', '협회 서기', 2, 1, 3, '출전: 이번 게임에서 영웅 능력을 사용했다면 카드 1장을 뽑는다.', ['association', 'draw'], [
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroPowerUses', min: 1 }] },
  ]),
  unit('association-examiner', '협회 말단 직원 K', 2, 2, 3, '등장: 이번 게임에서 영웅 능력을 사용했다면 자신에게 공격력 +1.', ['association', 'tempo'], [
    { trigger: 'onEnter', type: 'buff', target: 'self', attack: 1, health: 0, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroPowerUses', min: 1 }] },
  ]),
  {
    ...unit('association-field-agent', '현장 파견 마법사', 3, 3, 4, '이번 게임에서 다른 협회 카드를 1장 이상 사용했다면 소환할 수 있다.', ['association', 'admission']),
    admissionConditions: [
      { type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 1 },
    ],
  },
  {
    ...unit('association-specialist', '협회 전투원', 4, 3, 4, '이번 게임에서 주문을 1회 이상 사용했다면 소환할 수 있다. 출전: 무작위 적에게 2 피해.', ['association', 'admission', 'removal'], [
      { trigger: 'onPlay', type: 'damage', target: 'randomEnemy', amount: 2 },
    ]),
    admissionConditions: [
      { type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 1 },
    ],
  },
  {
    ...unit('association-veteran', '협회 정회원', 5, 4, 6, '도발. 이번 게임에서 협회 카드를 3장 이상 사용했다면 소환할 수 있다.', ['taunt', 'association', 'admission']),
    admissionConditions: [
      { type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 3 },
    ],
  },
  unit('association-sigmund', '협회장 지그문트', 7, 5, 7, '주역. 유일. 출전: 현장 파견 마법사 하나를 입회 조건을 무시하고 소환하고 현장 파견 인원 하나를 소환한다.', ['unique', 'lead', 'association'], [
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-agent', amount: 1, bypassAdmission: true },
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-staff-token', amount: 1 },
  ]),
  unit('association-arakin', '아라킨 린스테드', 6, 3, 5, '주역. 유일. 출전: 협회 전투원 하나를 입회 조건을 무시하고 소환한다. 그 하수인은 속공을 얻는다.', ['unique', 'lead', 'association'], [
    { trigger: 'onPlay', type: 'summon', cardId: 'association-specialist', amount: 1, bypassAdmission: true, summonTransform: { grantTags: ['rush'] } },
  ]),
  spell('association-executive-call', '간부 소집 공문', 2, '내 덱에서 협회장 지그문트 또는 아라킨 린스테드 중 무작위 하나를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardIds: ['association-sigmund', 'association-arakin'], fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
  ], ['association', 'search', 'core']),
  spell('association-chairman-call', '협회장 직통 공문', 1, '내 덱 또는 무덤에서 협회장 지그문트를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'association-sigmund', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['association', 'search', 'core', 'sigmund']),
  spell('association-arakin-call', '사냥개의 목줄', 2, '내 덱 또는 무덤에서 아라킨 린스테드를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'association-arakin', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['association', 'search', 'core', 'arakin']),
  spell('association-recommendation', '입회 추천서', 1, '카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ], ['association', 'draw']),
  spell('association-training', '협회 합동 의뢰', 2, '선택한 아군 하수인에게 +1/+3. 이번 게임에서 영웅 능력을 사용했다면 추가로 공격력 +1.', [
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'trainee', attack: 1, health: 3 },
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'trainee', attack: 1, health: 0, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroPowerUses', min: 1 }] },
  ], ['association', 'buff']),
  spell('association-field-order', '현장 진압 명령', 2, '선택한 적 하수인에게 2 피해. 이번 게임에서 적 하수인을 파괴했다면 대신 4 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'fieldOrderTarget', amount: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsDestroyed', min: 1, not: true }] },
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'fieldOrderTarget', amount: 4, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsDestroyed', min: 1 }] },
  ], ['association', 'removal']),
  spell('association-report', '활동 실적 보고서', 4, '카드 1장을 뽑는다. 이번 게임에서 협회 카드를 5장 이상 사용했다면 2장을 더 뽑는다.', [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
    { trigger: 'onPlay', type: 'draw', amount: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
  ], ['association', 'draw']),
  {
    ...spell('association-sanction', '회원 자격 박탈', 4, '선택한 적 하수인을 무덤으로 보낸다. 이번 게임에서 적 하수인을 둘 이상 파괴했다면 대신 유폐한다.', [
      { trigger: 'onPlay', type: 'moveCard', target: 'chosenEnemyUnit', targetKey: 'sanctionTarget', to: 'graveyard', conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsDestroyed', min: 2, not: true }] },
      { trigger: 'onPlay', type: 'exile', target: 'chosenEnemyUnit', targetKey: 'sanctionTarget', conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsDestroyed', min: 2 }] },
    ], ['association', 'removal']),
  },
  spell('association-emergency-call', '협회 긴급 소집', 2, '빈 아군 전장 칸을 선택한다. 그 칸에 협회 말단 직원 K 하나를 소환한다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'association-examiner', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor' },
  ], ['association', 'summon']),


  unit('association-task-supervisor', '업무 감독관', 3, 2, 4, '출전: 이번 게임에서 영웅 능력을 1회 이상 사용했다면 현장 파견 인원 하나를 소환한다.', ['association', 'hero-power', 'value', 'summon', 'branch-hero-power'], [
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-staff-token', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroPowerUses', min: 1 }] },
  ]),
  {
    ...unit('association-enforcement-officer', '현장 처분관', 4, 4, 4, '속공. 이번 게임에서 적 하수인을 1체 이상 파괴했다면 소환할 수 있다.', ['rush', 'association', 'admission', 'removal', 'branch-removal']),
    admissionConditions: [
      { type: 'gameStat', side: 'friendly', stat: 'unitsDestroyed', min: 1 },
    ],
  },
  {
    ...unit('association-review-chief', '협회 서기 알렉스', 4, 3, 5, '이번 게임에서 협회 카드를 2장 이상 사용했다면 소환할 수 있다. 출전: 카드 1장을 뽑는다.', ['association', 'admission', 'draw', 'branch-value'], [
      { trigger: 'onPlay', type: 'draw', amount: 1 },
    ]),
    admissionConditions: [
      { type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 2 },
    ],
  },
  spell('association-rapid-dispatch', '긴급 파견', 3, '협회 수습 회원 하나와 현장 파견 인원 하나를 소환한다. 이번 게임에서 영웅 능력을 사용했다면 현장 파견 인원을 하나 더 소환한다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'association-apprentice', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor' },
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-staff-token', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor' },
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-staff-token', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroPowerUses', min: 1 }] },
  ], ['association', 'summon', 'token', 'branch-token']),
  spell('association-audit-notice', '감사 결과 통보', 3, '선택한 적 하수인에게 3 피해. 이번 게임에서 적 하수인을 파괴했다면 대신 5 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'auditNoticeTarget', amount: 3, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsDestroyed', min: 1, not: true }] },
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'auditNoticeTarget', amount: 5, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsDestroyed', min: 1 }] },
  ], ['association', 'removal', 'branch-removal']),


  unit('association-lifetime-member', '협회 2급 해결사', 7, 6, 8, '도발. 출전: 이번 게임에서 협회 카드를 5장 이상 사용했다면 내 영웅을 5 회복하고 보호막을 얻는다.', ['taunt', 'association', 'high-value', 'value'], [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 5, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
    { trigger: 'onPlay', type: 'grantTag', target: 'self', tag: 'shield', conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
  ]),
  spell('association-general-assembly', '협회 총회', 9, '현장 파견 마법사와 협회 전투원을 입회 조건을 무시하고 하나씩 소환한다. 이번 게임에서 협회 카드를 5장 이상 사용했다면 현장 파견 인원 하나를 추가로 소환하고, 이 효과로 소환된 하수인들은 +1/+1을 얻는다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-agent', amount: 1, bypassAdmission: true, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5, not: true }] },
    { trigger: 'onPlay', type: 'summon', cardId: 'association-specialist', amount: 1, bypassAdmission: true, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5, not: true }] },
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-agent', amount: 1, bypassAdmission: true, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true, summonTransform: { baseAttack: 4, baseHealth: 5 }, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
    { trigger: 'onPlay', type: 'summon', cardId: 'association-specialist', amount: 1, bypassAdmission: true, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true, summonTransform: { baseAttack: 4, baseHealth: 5 }, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
    { trigger: 'onPlay', type: 'summon', cardId: 'association-field-staff-token', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', optionalTarget: true, summonTransform: { baseAttack: 2, baseHealth: 2 }, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'associationCardsPlayed', min: 5 }] },
  ], ['association', 'high-value', 'summon']),


  {
    ...spell('tower-research-note', '연구 메모', 1, '생성 전용. 카드 1장을 뽑는다.', [
      { trigger: 'onPlay', type: 'draw', amount: 1 },
    ], ['tower', 'generated', 'draw']),
    token: true,
    collectible: false,
  },
  {
    ...spell('tower-forget-me-not', '망각초의 기록', 1, '생성 전용. 선택한 아군 하수인에게 +1/+1.', [
      { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', attack: 1, health: 1 },
    ], ['tower', 'generated', 'buff']),
    token: true,
    collectible: false,
  },
  unit('tower-apprentice', '기초 마법식 견습생', 1, 1, 3, '마탑의 기초 훈련을 받는 견습생.', ['tower', 'basic']),
  unit('tower-assistant', '마탑 연구조수', 2, 1, 3, '출전: 이번 게임에서 주문을 사용했다면 카드 1장을 뽑는다.', ['tower', 'draw'], [
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 1 }] },
  ]),
  unit('tower-warder', '푸른 늑대', 2, 1, 4, '도발.', ['taunt', 'tower', 'summon', 'familiar']),
  unit('tower-theorist', '마법식 이론가', 3, 3, 4, '출전: 이번 게임에서 주문을 1회 이상 사용했다면 자신에게 +1/+1.', ['tower', 'tempo'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 1 }] },
  ]),
  unit('tower-safety-officer', '실험실 안전관리관', 3, 2, 5, '도발.', ['taunt', 'tower', 'defense']),
  unit('tower-virgil', '탐정 조수 버질 니히트', 4, 3, 5, '주역. 유일. 출전: 연구 메모와 망각초의 기록을 손에 1장씩 생성한다.', ['unique', 'lead', 'tower', 'value'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'tower-research-note', zone: 'hand', side: 'friendly', amount: 1 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'tower-forget-me-not', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  unit('tower-measuring-golem', '붉은 호랑이', 4, 4, 5, '출전: 이번 게임에서 주문을 1회 이상 사용했다면 무작위 적에게 2 피해.', ['tower', 'summon', 'familiar', 'removal'], [
    { trigger: 'onPlay', type: 'damage', target: 'randomEnemy', amount: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 1 }] },
  ]),
  {
    ...unit('tower-miriam', '준특급 마법사 미리암 아인슈타인', 5, 4, 6, '주역. 유일. 출전: 연구 메모 1장을 손에 생성한다. 이 하수인이 필드에 있는 동안 내 주문 비용이 1 감소한다.', ['unique', 'lead', 'tower', 'spell-support'], [
      { trigger: 'onPlay', type: 'createCard', cardId: 'tower-research-note', zone: 'hand', side: 'friendly', amount: 1 },
    ]),
    costModifiers: [
      { side: 'friendly', operation: 'add', amount: -1, filter: { type: 'spell' } },
    ],
  },
  unit('tower-archive-golem', '검은 뱀', 5, 4, 6, '죽음: 카드 1장을 뽑는다.', ['tower', 'summon', 'familiar', 'draw'], [
    { trigger: 'onDeath', type: 'draw', amount: 1 },
  ]),
  unit('tower-moses', '모제스 아인슈타인', 7, 6, 7, '주역. 유일. 출전: 카드 2장을 뽑고 모든 적 하수인에게 1 피해. 이번 게임에서 주문을 5회 이상 사용했다면 추가로 모든 적 하수인에게 2 피해.', ['unique', 'lead', 'tower', 'finisher'], [
    { trigger: 'onPlay', type: 'draw', amount: 2 },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1 },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 5 }] },
  ]),
  spell('tower-lead-researcher-call', '연구 책임자 호출', 2, '내 덱에서 버질 니히트, 미리암 아인슈타인, 모제스 아인슈타인 중 무작위 하나를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardIds: ['tower-virgil', 'tower-miriam', 'tower-moses'], fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
  ], ['tower', 'search', 'core']),
  spell('tower-virgil-call', '마탑 조수 배정', 2, '내 덱 또는 무덤에서 버질 니히트를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'tower-virgil', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['tower', 'search', 'core', 'virgil']),
  spell('tower-miriam-call', '미리암의 비밀 서신', 2, '내 덱에서 금단마도 하나를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', filter: { tag: 'forbidden-magic' }, fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
  ], ['tower', 'secret-society', 'forbidden-support', 'search', 'core']),
  spell('tower-moses-call', '마왕 알현', 2, '내 덱 또는 무덤에서 모제스 아인슈타인을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'tower-moses', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['tower', 'search', 'core', 'moses']),
  spell('tower-spark', '응용마법: 충격', 1, '선택한 적 하수인에게 2 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 2 },
  ], ['tower', 'removal']),
  spell('tower-ward', '심해의 가호', 2, '선택한 아군 하수인에게 체력 +3.', [
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', attack: 0, health: 3 },
  ], ['tower', 'defense']),
  spell('tower-analysis', '저주흔 분석', 2, '카드 1장을 뽑는다. 이 카드 외의 주문을 이번 게임에서 2회 이상 사용했다면 1장을 더 뽑는다.', [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 3 }] },
  ], ['tower', 'draw']),
  spell('tower-variable-adjustment', '이기적인 교환', 3, '선택한 적 하수인에게 3 피해. 이번 게임에서 주문을 3회 이상 사용했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 3 },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 3 }] },
  ], ['tower', 'removal', 'draw']),
  spell('tower-formula-review', '마법식 재검토', 3, '카드 1장을 뽑고 연구 메모 1장을 손에 생성한다.', [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'tower-research-note', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['tower', 'draw', 'generated']),
  spell('tower-sample-freezer', '샘플 보관용 냉동고', 3, '선택한 적 하수인을 냉각한다. 연구 메모 1장을 손에 생성한다.', [
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemyUnit', status: 'cooling', stacks: 1, duration: 2 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'tower-research-note', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['tower', 'cooling', 'control', 'generated', 'set-v0624']),
  spell('tower-backflow', '규명마법: 역류', 4, '모든 적 하수인에게 2 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2 },
  ], ['tower', 'area-removal']),


  unit('tower-resonance-researcher', '금단마도 해석자', 3, 2, 4, '도발. 출전: 손에 금단마도가 있다면 체력 +2.', ['taunt', 'tower', 'secret-society', 'forbidden-support', 'defense', 'branch-defense'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 0, health: 2, conditions: [{ type: 'handCard', side: 'friendly', min: 1, filter: { tag: 'forbidden-magic' } }] },
  ]),
  unit('tower-bloom-observer', '심해의 관측자', 4, 3, 5, '내 턴 종료 시 손에 금단마도가 있다면 내 영웅을 2 회복한다.', ['tower', 'secret-society', 'forbidden-support', 'healing', 'branch-defense'], [
    { trigger: 'turnEnd', type: 'heal', target: 'friendlyHero', amount: 2, conditions: [{ type: 'handCard', side: 'friendly', min: 1, filter: { tag: 'forbidden-magic' } }] },
  ]),
  {
    ...unit('tower-abyss-gatekeeper', '심해의 수문장', 3, 3, 5, '도발. 생성 전용.', ['taunt', 'tower', 'secret-society', 'forbidden-support', 'generated', 'token']),
    collectible: false,
    token: true,
  },
  {
    ...unit('tower-imperfect-familiar', '불안정한 마나 구조체', 1, 1, 1, '생성 전용.', ['tower', 'secret-society', 'forbidden-support', 'generated', 'token']),
    collectible: false,
    token: true,
  },
  spell('tower-forbidden-black-flame', '최고위마법: 흑염', 9, '모든 적 하수인에게 4 피해를 주고 상대 영웅에게 8 피해를 준다. 내 영웅에게 4 피해를 준다.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 4 },
    { trigger: 'onPlay', type: 'damage', target: 'enemyHero', amount: 8 },
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 4 },
  ], ['tower', 'secret-society', 'forbidden-magic', 'area-removal', 'finisher', 'self-damage', 'high-value']),
  spell('tower-forbidden-opening', '금단마도: 개문', 10, '유일. 다음 7종 중 하나를 독립적으로 5회 발동한다. 같은 효과가 여러 번 나올 수 있다: ① 모든 적 하수인에게 3 피해 ② 상대 영웅에게 3 피해 ③ 심해의 수문장 하나 소환 ④ 내 영웅 4 회복 ⑤ 모든 아군 하수인에게 +1/+1 ⑥ 카드 2장 드로우 ⑦ 불완전한 사역마 하나 소환.', [
    { trigger: 'onPlay', type: 'randomEffect', amount: 5, options: [
      { id: 'ruin-wave', label: '파멸의 파동', effects: [{ type: 'damage', target: 'allEnemyUnits', amount: 3 }] },
      { id: 'gaze-beyond', label: '문 너머의 시선', effects: [{ type: 'damage', target: 'enemyHero', amount: 3 }] },
      { id: 'gatekeeper-arrival', label: '수문장의 출현', effects: [{ type: 'summon', cardId: 'tower-abyss-gatekeeper', amount: 1 }] },
      { id: 'life-backflow', label: '역류하는 생명', effects: [{ type: 'heal', target: 'friendlyHero', amount: 4 }] },
      { id: 'overflowing-mana', label: '넘쳐흐르는 마력', effects: [{ type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 1 }] },
      { id: 'forbidden-knowledge', label: '금단의 지식', effects: [{ type: 'draw', amount: 2 }] },
      { id: 'imperfect-summon', label: '불완전한 소환', effects: [{ type: 'summon', cardId: 'tower-imperfect-familiar', amount: 1 }] },
    ] },
  ], ['unique', 'tower', 'secret-society', 'forbidden-magic', 'random', 'high-value']),
  unit('tower-layered-barrier-golem', '심해의 문지기', 4, 2, 7, '도발. 출전: 이번 게임에서 주문을 3회 이상 사용했다면 체력 +2.', ['taunt', 'tower', 'secret-society', 'forbidden-support', 'summon', 'branch-defense'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 0, health: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 3 }] },
  ]),
  spell('tower-overload-release', '마나 중독 초기', 4, '선택한 적 하수인에게 4 피해를 주고 내 영웅에게 1 피해를 준다. 손에 금단마도가 있다면 추가로 모든 적 하수인에게 1 피해를 준다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 4 },
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 1 },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1, conditions: [{ type: 'handCard', side: 'friendly', min: 1, filter: { tag: 'forbidden-magic' } }] },
  ], ['tower', 'removal', 'area-removal', 'self-damage', 'forbidden-support', 'branch-removal']),
  {
    ...equipment('tower-catalyst-stone', '마법식 촉매석', 3, '유일. 선택한 아군 하수인에게 장착한다. 장착된 하수인은 체력 +2. 이 장비가 필드에 있는 동안 내 주문 비용이 1 감소한다.', {
      target: 'chosenFriendlyUnit', targetKey: 'host', attack: 0, health: 2,
    }, [], ['unique', 'tower', 'equipment', 'spell-support', 'branch-cost-reduction']),
    costModifiers: [
      { side: 'friendly', operation: 'add', amount: -1, filter: { type: 'spell' } },
    ],
  },


  unit('tower-perpetual-engine', '마탑의 유능한 일꾼', 8, 5, 8, '도발. 보호막. 출전: 카드 1장을 뽑는다. 이번 게임에서 주문을 5회 이상 사용했다면 연구 메모 1장을 생성한다.', ['taunt', 'shield', 'tower', 'high-value', 'value'], [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'tower-research-note', zone: 'hand', side: 'friendly', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsPlayed', min: 5 }] },
  ]),
  spell('tower-grand-calculation', '마탑 대연산', 9, '모든 적 하수인에게 3 피해를 주고 카드 3장을 뽑은 뒤 연구 메모 1장을 손에 생성한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 3 },
    { trigger: 'onPlay', type: 'draw', amount: 3 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'tower-research-note', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['tower', 'high-value', 'area-removal', 'draw']),

  {
    ...unit('bloodline-rose-familiar', '핏빛 장미의 권속', 1, 1, 1, '생성 전용. 흡혈.', ['lifesteal', 'bloodline', 'generated']),
    token: true,
    collectible: false,
  },
  {
    ...spell('bloodline-reinvitation', '핏빛 재초대장', 2, '생성 전용. 다른 아군 혈족 하나를 희생한다. 내 무덤에서 나탈리아 카스투노바를 전장에 소환한다.', [
      { trigger: 'onPlay', type: 'sacrificeUnit', target: 'chosenFriendlyUnit', targetKey: 'offering', filter: { tag: 'bloodline', excludeCardId: 'bloodline-natalia' } },
      { trigger: 'onPlay', type: 'searchCard', cardId: 'bloodline-natalia', fromZones: ['graveyard'], to: 'board' },
    ], ['bloodline', 'generated', 'summon', 'natalia', 'sacrifice']),
    token: true,
    collectible: false,
  },
  unit('bloodline-house-servant', '혈족의 하인', 1, 3, 2, '출전: 내 영웅에게 2 피해를 준다.', ['bloodline', 'self-damage', 'tempo'], [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 2 },
  ]),
  unit('bloodline-rose-page', '검은 장미의 시동', 1, 2, 3, '출전: 내 영웅에게 2 피해를 준다.', ['bloodline', 'self-damage', 'tempo'], [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 2 },
  ]),
  spell('bloodline-invitation', '검은 장미의 초대장', 1, '내 덱 또는 무덤에서 나탈리아 카스투노바를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'bloodline-natalia', fromZones: ['deck', 'graveyard'], to: 'hand', fallbackDraw: 1 },
  ], ['bloodline', 'search', 'natalia']),
  spell('bloodline-blood-oath', '피의 서약', 2, '내 영웅에게 3 피해를 주고 카드 2장을 뽑는다.', [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 3 },
    { trigger: 'onPlay', type: 'draw', amount: 2 },
  ], ['bloodline', 'draw', 'self-damage']),
  unit('bloodline-herald', '카스투노바의 전령', 2, 3, 4, '출전: 내 영웅에게 3 피해를 준다.', ['bloodline', 'self-damage', 'tempo'], [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 3 },
  ]),
  unit('bloodline-physician', '혈족의 주치의', 2, 2, 3, '출전: 내 영웅을 3 회복한다.', ['bloodline', 'healing'], [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 3 },
  ]),
  unit('bloodline-night-stalker', '야행의 추적자', 3, 3, 3, '속공. 흡혈.', ['rush', 'lifesteal', 'bloodline', 'removal']),
  unit('bloodline-rose-guard', '흑장미 호위병', 3, 2, 5, '도발. 출전: 내 영웅을 2 회복한다.', ['taunt', 'bloodline', 'defense', 'healing'], [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 2 },
  ]),
  spell('bloodline-crimson-rite', '진홍의 의식', 3, '내 영웅에게 4 피해를 주고 핏빛 장미의 권속 셋을 소환한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 4 },
    { trigger: 'onPlay', type: 'summon', cardId: 'bloodline-rose-familiar', amount: 3, optionalTarget: true },
  ], ['bloodline', 'summon', 'self-damage']),
  unit('bloodline-crimson-duelist', '진홍 결투사', 4, 5, 6, '속공. 출전: 내 영웅에게 5 피해를 준다.', ['rush', 'bloodline', 'removal', 'self-damage'], [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 5 },
  ]),
  unit('bloodline-coffin-keeper', '관의 수호자', 4, 3, 6, '도발. 죽음: 내 영웅을 3 회복한다.', ['taunt', 'bloodline', 'healing'], [
    { trigger: 'onDeath', type: 'heal', target: 'friendlyHero', amount: 3 },
  ]),
  spell('bloodline-rose-thorn', '흑장미의 가시', 3, '선택한 적 하수인에게 4 피해를 주고 내 영웅을 2 회복한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 4 },
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 2 },
  ], ['bloodline', 'removal', 'healing']),
  {
    ...unit('bloodline-natalia', '나탈리아 카스투노바', 5, 5, 5, '주역. 유일. 속공. 흡혈. 상대 효과로 유폐될 경우, 대신 파괴된다. 죽음: 핏빛 재초대장 1장을 손에 생성한다.', ['unique', 'lead', 'rush', 'lifesteal', 'bloodline', 'natalia', 'engine'], [
      { trigger: 'onDeath', type: 'createCard', cardId: 'bloodline-reinvitation', zone: 'hand', side: 'friendly', amount: 1 },
    ]),
    exileReplacement: 'destroy',
  },
  unit('bloodline-bloodmoon-executor', '혈월의 집행자', 5, 4, 5, '돌진. 흡혈.', ['charge', 'lifesteal', 'bloodline', 'midrange']),
  unit('bloodline-kastunova-elder', '카스투노바의 장로', 6, 5, 7, '도발. 출전: 이번 게임에서 내 영웅을 합계 5 이상 회복했다면 +2/+2.', ['taunt', 'bloodline', 'midrange', 'healing-payoff'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 2, health: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroHealingDone', min: 5 }] },
  ]),
  spell('bloodline-night-banquet', '밤의 연회', 4, '내 영웅에게 5 피해를 준다. 모든 아군 혈족에게 +2/+2를 부여한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 5 },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 2, health: 2, filter: { tag: 'bloodline' } },
  ], ['bloodline', 'buff', 'self-damage', 'high-risk']),
  spell('bloodline-return', '당주의 귀환', 6, '내 덱 또는 무덤에서 나탈리아 카스투노바를 찾아 필드에 소환한다. 내 전장이 가득 찼다면 가장 약한 다른 아군 하수인을 희생한다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'bloodline-natalia', fromZones: ['deck', 'graveyard'], to: 'board', fallbackDraw: 1, replaceIfBoardFull: true },
  ], ['bloodline', 'search', 'summon', 'natalia']),
  unit('bloodline-tax-collector', '혈세 징수관', 3, 4, 4, '출전: 내 영웅에게 4 피해를 주고 카드 1장을 뽑는다.', ['bloodline', 'draw', 'self-damage', 'branch-self-damage'], [
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 4 },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ]),
  spell('bloodline-blood-levy', '혈세 징수', 2, '선택한 적 하수인에게 5 피해를 주고 내 영웅에게 2 피해를 준다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 5 },
    { trigger: 'onPlay', type: 'damage', target: 'friendlyHero', amount: 2 },
  ], ['bloodline', 'removal', 'self-damage', 'branch-self-damage']),
  spell('bloodline-hunt-muster', '혈월의 사냥 소집', 2, '내 덱에서 밤의 후계자 또는 혈월의 집행자 중 무작위 하나를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardIds: ['bloodline-night-heir', 'bloodline-bloodmoon-executor'], fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
  ], ['bloodline', 'search', 'midrange', 'branch-lifesteal']),
  unit('bloodline-night-heir', '밤의 후계자', 4, 5, 5, '흡혈.', ['lifesteal', 'bloodline', 'midrange', 'branch-lifesteal']),
  unit('bloodline-coffin-executor', '관의 집행관', 5, 4, 6, '도발. 죽음: 카드 1장을 뽑는다.', ['taunt', 'bloodline', 'midrange', 'draw', 'branch-midrange'], [
    { trigger: 'onDeath', type: 'draw', amount: 1 },
  ]),
  spell('bloodline-red-procession', '진홍 행렬', 4, '내 영웅을 4 회복하고 모든 아군 혈족에게 공격력 +1을 부여한다.', [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 4 },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 0, filter: { tag: 'bloodline' } },
  ], ['bloodline', 'buff', 'healing', 'branch-wide']),
  unit('bloodline-grand-duke', '카스투노바 대공', 8, 6, 9, '도발. 흡혈. 출전: 이번 게임에서 내 영웅을 합계 10 이상 회복했다면 내 무덤에서 비용 4 이하 혈족 하수인을 최대 둘 소환한다.', ['taunt', 'lifesteal', 'bloodline', 'high-value', 'healing-payoff'], [
    { trigger: 'onPlay', type: 'searchCard', fromZones: ['graveyard'], to: 'board', filter: { type: 'unit', tag: 'bloodline', maxCost: 4, excludeCardId: 'bloodline-natalia' }, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroHealingDone', min: 10 }] },
    { trigger: 'onPlay', type: 'searchCard', fromZones: ['graveyard'], to: 'board', filter: { type: 'unit', tag: 'bloodline', maxCost: 4, excludeCardId: 'bloodline-natalia' }, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroHealingDone', min: 10 }] },
  ]),
  spell('bloodline-blood-eclipse', '핏빛 월식', 9, '모든 적 하수인에게 4 피해를 준다. 이번 게임에서 내 영웅을 합계 10 이상 회복했다면 빈 전장 칸을 핏빛 장미의 권속으로 채운다. 15 이상 회복했다면 모든 아군 혈족에게 +1/+1과 돌진을 부여한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 4 },
    { trigger: 'onPlay', type: 'summon', cardId: 'bloodline-rose-familiar', amount: 6, optionalTarget: true, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroHealingDone', min: 10 }] },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 1, filter: { tag: 'bloodline' }, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroHealingDone', min: 15 }] },
    { trigger: 'onPlay', type: 'grantTag', target: 'allFriendlyUnits', tag: 'charge', filter: { tag: 'bloodline' }, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'heroHealingDone', min: 15 }] },
  ], ['bloodline', 'high-value', 'area-removal', 'summon', 'healing-payoff']),

  {
    ...spell('system-second-mana', '마나 결정', 0, '후공에게 주어지는 카드. 이번 턴에 사용할 수 있는 마나를 1 회복한다.', [
      { trigger: 'onPlay', type: 'gainMana', amount: 1 },
    ], ['second-player-bonus']),
    token: true,
    collectible: false,
  },
  // 프린키피아 — 진보하는 기술자
  {
    ...unit('principia-utility-drone', '다목적 작업 드론', 2, 2, 2, '생성 전용. 프린키피아의 표준 작업 기계.', ['principia', 'machine', 'generated']),
    token: true,
    collectible: false,
  },
  unit('principia-prototype-drone', '조립식 정찰기', 1, 1, 2, '시제품. 기술 단계가 1 이상이면 공격력 +1. 그 후 기술 단계를 1 올린다.', ['principia', 'machine', 'prototype', 'progress'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 0, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 1 }] },
    { trigger: 'onPlay', type: 'applyStatus', target: 'friendlyHero', status: 'technologyProgress', stacks: 1, duration: null },
  ]),
  spell('principia-calibration', '영점 조정', 1, '기술 단계가 1 이상이면 카드 1장을 뽑는다. 그 후 기술 단계를 1 올린다.', [
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 1 }] },
    { trigger: 'onPlay', type: 'applyStatus', target: 'friendlyHero', status: 'technologyProgress', stacks: 1, duration: null },
  ], ['principia', 'prototype', 'progress', 'draw']),
  unit('principia-prototype-turret', '시험형 자동포탑', 2, 2, 3, '시제품. 기술 단계가 1 이상이면 선택한 적 하수인에게 1 피해. 그 후 기술 단계를 1 올린다.', ['principia', 'machine', 'prototype', 'progress', 'removal'], [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'turretTarget', amount: 1, optionalTarget: true, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 1 }] },
    { trigger: 'onPlay', type: 'applyStatus', target: 'friendlyHero', status: 'technologyProgress', stacks: 1, duration: null },
  ]),
  spell('principia-field-test', '현장 시험', 2, '선택한 아군 하수인에게 +1/+1. 기술 단계가 2 이상이면 추가로 공격력 +1. 그 후 기술 단계를 1 올린다.', [
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'testSubject', attack: 1, health: 1 },
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'testSubject', attack: 1, health: 0, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 }] },
    { trigger: 'onPlay', type: 'applyStatus', target: 'friendlyHero', status: 'technologyProgress', stacks: 1, duration: null },
  ], ['principia', 'prototype', 'progress', 'buff']),
  spell('principia-chief-blueprint', '무언가의 설계도', 2, '내 덱에서 프린키피아 수석기술자를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'principia-chief-engineer', fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
  ], ['principia', 'search', 'core']),
  equipment('principia-modular-frame', '모듈식 외골격', 2, '선택한 아군 하수인에게 장착한다. 장착된 하수인은 +1/+1. 장착할 때 공격·방어·수복 모듈 중 하나를 선택한다. 기술 단계 3이면 선택한 개량 효과가 강화된다.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 1, health: 1,
  }, [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'principia-modular-frame', prompt: '외골격에 설치할 개량 모듈을 선택하세요.', options: [
      { id: 'assault', label: '공격 모듈', description: '장착 하수인에게 공격력 +1. 기술 단계 3이면 추가로 +1.', aiScore: 4.4, effects: [
        { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'host', attack: 1, health: 0 },
        { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'host', attack: 1, health: 0, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
      ] },
      { id: 'bulwark', label: '방어 모듈', description: '장착 하수인에게 체력 +2. 기술 단계 3이면 체력 +1을 추가로 부여.', aiScore: 4.8, effects: [
        { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'host', attack: 0, health: 2 },
        { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'host', attack: 0, health: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
      ] },
      { id: 'repair', label: '수복 모듈', description: '장착 하수인을 2 수복. 기술 단계 3이면 카드 1장을 뽑음.', aiScore: 4.2, effects: [
        { type: 'repair', target: 'chosenFriendlyUnit', targetKey: 'host', amount: 2 },
        { type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
      ] },
    ] },
  ], ['principia', 'equipment', 'upgrade', 'choice']),
  unit('principia-repair-engineer', '현장 수복 기술자', 3, 2, 4, '출전: 상처 입은 아군 하수인 하나를 2 수복할 수 있다. 기술 단계가 3이면 카드 1장을 뽑는다.', ['principia', 'engineer', 'repair', 'draw'], [
    { trigger: 'onPlay', type: 'repair', target: 'chosenDamagedFriendlyUnit', amount: 2, optionalTarget: true },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
  ]),
  spell('principia-assembly-line', '자동 조립선', 3, '다목적 작업 드론 하나를 소환한다. 기술 단계가 2 이상이면 하나를 추가로 소환한다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-utility-drone', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor' },
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-utility-drone', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 }] },
  ], ['principia', 'summon', 'machine', 'payoff']),
  unit('principia-precision-walker', '정밀 보행병기', 4, 3, 5, '속공. 기술 단계가 2 이상이면 공격력 +1.', ['rush', 'principia', 'machine', 'tempo', 'payoff'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 0, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 }] },
  ]),
  unit('principia-recovery-hauler', '회수용 장갑운반기', 4, 3, 6, '도발. 죽음: 조립식 정찰기 1장을 손에 생성한다.', ['taunt', 'principia', 'machine', 'value'], [
    { trigger: 'onDeath', type: 'createCard', cardId: 'principia-prototype-drone', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  spell('principia-accelerator-cannon', '고속 연산포', 4, '선택한 적 하수인에게 4 피해. 기술 단계가 2 이상이면 추가로 1 피해, 3이면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'cannonTarget', amount: 4 },
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'cannonTarget', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 }] },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
  ], ['principia', 'removal', 'draw', 'payoff']),
  spell('principia-mass-production', '양산 체제', 5, '다목적 작업 드론 둘을 소환한다. 기술 단계가 2 이상이면 하나를 추가로 소환하고, 3이면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-utility-drone', amount: 2, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor' },
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-utility-drone', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'summonAnchor', conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 }] },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
  ], ['principia', 'summon', 'buff', 'machine', 'payoff']),
  unit('principia-self-improving-golem', '자기개량 골렘', 6, 4, 6, '도발. 기술 단계가 1 이상이면 +1/+1. 기술 단계가 3이면 카드 1장을 뽑는다.', ['taunt', 'principia', 'machine', 'value', 'payoff'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 1 }] },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
  ]),
  spell('principia-completion-process', '완성 공정', 7, '모든 적 하수인에게 2 피해. 기술 단계가 2 이상이면 추가로 1 피해. 3이면 다목적 작업 드론 하나를 소환한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2 },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 }] },
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-utility-drone', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
  ], ['principia', 'area-removal', 'summon', 'draw', 'finisher']),
  {
    ...unit('principia-chief-engineer', '프린키피아 수석기술자', 5, 4, 6, '유일. 기술 단계가 0이면 2까지 올리고, 아니면 1 올린다. 이미 3이라면 카드 1장을 뽑는다. 기술 단계가 3인 동안 다른 아군 기계는 공격력 +1.', ['unique', 'principia', 'engineer', 'core', 'engine'], [
      { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
      { trigger: 'onPlay', type: 'applyStatus', target: 'friendlyHero', status: 'technologyProgress', stacks: 1, duration: null, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 1, not: true }] },
      { trigger: 'onPlay', type: 'applyStatus', target: 'friendlyHero', status: 'technologyProgress', stacks: 1, duration: null },
    ]),
    auras: [
      { type: 'stat', target: 'allOtherFriendlyUnits', attack: 1, health: 0, filter: { tag: 'machine' }, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
    ],
  },
  unit('principia-apex-colossus', '프린키피아 거신 0호', 9, 7, 9, '유일. 도발. 보호막. 기술 단계가 1 이상이면 카드 1장을 뽑고, 2 이상이면 모든 적 하수인에게 1 피해. 3이면 자신에게 +1/+1을 부여하고 다목적 작업 드론 하나를 소환한다.', ['unique', 'taunt', 'shield', 'principia', 'machine', 'high-value', 'finisher'], [
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 1 }] },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 }] },
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-utility-drone', amount: 1, conditions: [{ type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 }] },
  ]),



  // 자동인형 생산소 — 낮은 기술 단계에서도 토큰과 부품으로 전장을 넓힌다.
  {
    ...spell('principia-spare-part', '표준 규격 부품', 0, '생성 전용. 선택한 아군 하수인에게 공격력 +2 또는 생명력 +2.', [
      { trigger: 'onPlay', type: 'chooseOne', choiceId: 'principia-spare-part', prompt: '부품의 사용처를 선택하세요.', options: [
        { id: 'power', label: '동력 보강', description: '선택한 아군 하수인에게 공격력 +2.', aiScore: 3.8, effects: [
          { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'partTarget', attack: 2, health: 0 },
        ] },
        { id: 'frame', label: '외장 보강', description: '선택한 아군 하수인에게 생명력 +2.', aiScore: 4.0, effects: [
          { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'partTarget', attack: 0, health: 2 },
        ] },
      ] },
    ], ['principia', 'part', 'generated', 'choice', 'set-v053']),
    token: true,
    collectible: false,
  },
  {
    ...unit('principia-clockwork-doll', '표준 자동인형', 1, 2, 2, '생성 전용. 죽음: 표준 규격 부품 1장을 손에 생성한다.', ['principia', 'machine', 'automaton', 'generated', 'set-v053'], [
      { trigger: 'onDeath', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 1 },
    ]),
    token: true,
    collectible: false,
  },
  {
    ...unit('principia-field-helper', '현장 조립 보조기', 0, 1, 1, '생성 전용. 프린키피아 기술자가 즉석에서 조립한 소형 기계.', ['principia', 'machine', 'automaton', 'generated', 'set-v055']),
    token: true,
    collectible: false,
  },
  project('principia-automaton-plan', '자동인형 생산 계획', 2, '프로젝트. 착수 후 아군 하수인을 5회 소환하면 완료: 표준 자동인형 하나를 소환하고 표준 규격 부품 2장을 손에 생성한다.', 'unitsSummoned', 5, '소환한 하수인', [
    { trigger: 'onProjectComplete', type: 'summon', cardId: 'principia-clockwork-doll', amount: 1 },
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 2 },
  ], ['principia', 'automaton', 'machine', 'swarm', 'set-v053']),
  unit('principia-line-apprentice', '생산선 견습공', 1, 2, 2, '출전: 다른 아군 기계가 있다면 표준 규격 부품 1장을 손에 생성한다.', ['principia', 'engineer', 'machine', 'automaton', 'value', 'set-v053'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 2, filter: { tag: 'machine' } }] },
  ]),
  unit('principia-salvage-bot', '부품 회수기', 2, 2, 3, '죽음: 표준 규격 부품 1장을 손에 생성한다.', ['principia', 'machine', 'automaton', 'value', 'set-v053'], [
    { trigger: 'onDeath', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  unit('principia-automaton-assembler', '자동인형 조립공', 2, 2, 3, '출전: 표준 자동인형 하나를 소환한다.', ['principia', 'engineer', 'automaton', 'summon', 'set-v053'], [
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-clockwork-doll', amount: 1 },
  ]),
  spell('principia-parts-cache', '규격 부품 상자', 2, '표준 규격 부품 2장을 손에 생성한다.', [
    { trigger: 'onPlay', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 2 },
  ], ['principia', 'part', 'value', 'set-v053']),
  {
    ...unit('principia-production-supervisor', '생산 감독관', 3, 3, 5, '다른 아군 자동인형은 +1/+1.', ['principia', 'engineer', 'automaton', 'engine', 'set-v053']),
    auras: [
      { type: 'stat', target: 'allOtherFriendlyUnits', attack: 1, health: 1, filter: { tag: 'automaton' } },
    ],
  },
  spell('principia-assembly-shift', '조립 교대 근무', 3, '표준 자동인형 둘을 소환한다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-clockwork-doll', amount: 2, target: 'chosenFriendlyEmptySlot', targetKey: 'assemblyAnchor' },
  ], ['principia', 'automaton', 'summon', 'swarm', 'set-v053']),
  unit('principia-scrap-hauler', '폐기물 운반기', 4, 4, 6, '도발. 죽음: 표준 규격 부품 2장을 손에 생성한다.', ['taunt', 'principia', 'machine', 'automaton', 'value', 'set-v053'], [
    { trigger: 'onDeath', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 2 },
  ]),
  spell('principia-mass-automata', '야간 양산', 5, '표준 자동인형 셋을 소환하고 모든 아군 자동인형에게 +1/+1.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-clockwork-doll', amount: 3, target: 'chosenFriendlyEmptySlot', targetKey: 'massAnchor' },
    { trigger: 'onPlay', type: 'buff', target: 'allFriendlyUnits', attack: 1, health: 1, filter: { tag: 'automaton' } },
  ], ['principia', 'automaton', 'summon', 'swarm', 'finisher', 'set-v053']),
  {
    ...unit('principia-factory-director', '자동인형 공장장', 6, 4, 6, '유일. 출전: 표준 자동인형 하나를 소환하고 표준 규격 부품 2장을 손에 생성한다. 다른 아군 기계는 공격력 +1.', ['unique', 'principia', 'engineer', 'automaton', 'engine', 'high-value', 'finisher', 'set-v053'], [
      { trigger: 'onPlay', type: 'summon', cardId: 'principia-clockwork-doll', amount: 1 },
      { trigger: 'onPlay', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 2 },
    ]),
    auras: [
      { type: 'stat', target: 'allOtherFriendlyUnits', attack: 1, health: 0, filter: { tag: 'machine' } },
    ],
  },


  // 프린키피아 중장기계 — 피해를 견디고 수복하면서 공성 병기를 완성한다.
  {
    ...spell('principia-siege-protocol', '공성 절차 개시', 3, '생성 전용. 모든 적 하수인에게 2 피해를 주고 모든 상처 입은 아군 하수인을 2 수복한다.', [
      { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2 },
      { trigger: 'onPlay', type: 'repair', target: 'allDamagedFriendlyUnits', amount: 2 },
    ], ['principia', 'siege', 'machine', 'generated', 'area-removal', 'repair', 'set-v056']),
    token: true,
    collectible: false,
  },
  project('principia-siege-operation', '중장기계 공성 계획', 2, '프로젝트. 착수 후 총 3 수복을 수행하면 완료: 공성 절차 개시 1장을 손에 생성하고 카드 1장을 뽑는다.', 'repairsPerformed', 3, '누적 수복량', [
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'principia-siege-protocol', zone: 'hand', side: 'friendly', amount: 1 },
    { trigger: 'onProjectComplete', type: 'draw', amount: 1 },
  ], ['principia', 'siege', 'machine', 'repair', 'draw', 'set-v056']),
  unit('principia-advance-armor-carrier', '선행 장갑 운반기', 1, 1, 2, '도발. 죽음: 다음으로 내가 소환하는 비용 5 이상인 기계는 생명력 +2를 얻는다.', ['taunt', 'principia', 'siege', 'machine', 'defense', 'set-v0798'], [], { heavyMachineArmorReserveOnDeath: 2 }),
  unit('principia-armored-riveter', '장갑 리벳공', 2, 2, 4, '도발. 출전: 상처 입은 아군 하수인 하나를 1 수복할 수 있다.', ['taunt', 'principia', 'siege', 'engineer', 'repair', 'set-v056'], [
    { trigger: 'onPlay', type: 'repair', target: 'chosenDamagedFriendlyUnit', amount: 1, optionalTarget: true },
  ]),
  unit('principia-boiler-golem', '고압 보일러 골렘', 3, 3, 5, '도발. 내 턴이 끝날 때 자신을 1 수복한다.', ['taunt', 'principia', 'siege', 'machine', 'repair', 'set-v056'], [
    { trigger: 'turnEnd', type: 'repair', target: 'self', amount: 1 },
  ]),
  unit('principia-field-welder', '전선 용접기사', 3, 2, 4, '출전: 상처 입은 아군 하수인 하나를 2 수복할 수 있다. 실제로 수복했다면 카드 1장을 뽑는다.', ['principia', 'siege', 'engineer', 'repair', 'draw', 'set-v056'], [
    { trigger: 'onPlay', type: 'repair', target: 'chosenDamagedFriendlyUnit', targetKey: 'weldTarget', amount: 2, optionalTarget: true, drawOnSuccess: 1 },
  ]),
  equipment('principia-heavy-plating', '중장갑 외피', 2, '선택한 아군 하수인에게 장착한다. 장착된 하수인은 생명력 +3.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 0, health: 3,
  }, [], ['principia', 'siege', 'machine', 'equipment', 'defense', 'set-v056']),
  spell('principia-overpressure-shot', '과압 포격', 3, '선택한 적 하수인에게 3 피해. 상처 입은 아군 기계가 있다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 3 },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { tag: 'machine', damaged: true } }] },
  ], ['principia', 'siege', 'machine', 'removal', 'draw', 'set-v056']),
  unit('principia-siege-walker', '성벽 파쇄 보행병기', 5, 4, 7, '도발. 출전: 상처 입은 아군 기계가 있다면 선택한 적 하수인에게 2 피해를 줄 수 있다.', ['taunt', 'principia', 'siege', 'machine', 'removal', 'set-v056'], [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 2, optionalTarget: true, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, filter: { tag: 'machine', damaged: true } }] },
  ]),
  spell('principia-heavy-recovery', '중장비 일제 수복', 4, '모든 상처 입은 아군 하수인을 2 수복하고 조립식 정찰기 하나를 소환한다.', [
    { trigger: 'onPlay', type: 'repair', target: 'allDamagedFriendlyUnits', amount: 2 },
    { trigger: 'onPlay', type: 'summon', cardId: 'principia-prototype-drone', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'recoveryAnchor', optionalTarget: true },
  ], ['principia', 'siege', 'machine', 'repair', 'summon', 'set-v056']),

  unit('principia-missionary-joshua', '선교사 조슈아', 7, 1, 1, '유일. 출전: 이 하수인의 컨트롤러 기준 바로 왼쪽 아군에게 공격력 +4와 보호막, 바로 오른쪽 아군에게 생명력 +6과 도발을 부여하고, 마주 보는 적 하수인에게 냉각을 부여한다.', ['unique', 'principia', 'missionary', 'position', 'support', 'high-value', 'set-v084'], [
    { trigger: 'onPlay', type: 'directionalBlessing', leftAttack: 4, rightHealth: 6, coolingDuration: 2 },
  ]),
  unit('principia-engineer-heart-neon', '엔지니어 하트 네온', 1, 1, 3, '1번 칸에 있는 동안, 자신과 자신의 오른쪽에 있는 다른 아군 엔지니어 하트들은 공격력 +1.', ['principia', 'engineer-heart', 'position', 'support', 'set-v085'], [], { engineerHeartSlot: 1 }),
  unit('principia-engineer-heart-spark', '엔지니어 하트 스파크', 2, 3, 2, '2번 칸에 있는 동안 공격력 +1과 속공을 얻는다. 공격 후 생존했다면 보호막을 얻는다.', ['principia', 'engineer-heart', 'position', 'rush', 'tempo', 'set-v085'], [], { engineerHeartSlot: 2 }),
  unit('principia-engineer-heart-anchor', '엔지니어 하트 앵커', 3, 3, 5, '3번 칸에 있는 동안 도발을 얻는다. 양옆의 다른 아군 엔지니어 하트가 받는 피해가 1 감소한다.', ['principia', 'engineer-heart', 'position', 'taunt', 'defense', 'set-v085'], [], { engineerHeartSlot: 3 }),
  unit('principia-engineer-heart-beat', '엔지니어 하트 비트', 4, 4, 5, '4번 칸에 있는 동안, 자신을 포함한 아군 엔지니어 하트가 공격한 후 그 하수인과 마주 보는 적 하수인에게 피해를 2 준다. 턴마다 최대 1회. 기술 단계가 2 이상이면 최대 2회.', ['principia', 'engineer-heart', 'position', 'removal', 'set-v085'], [], { engineerHeartSlot: 4 }),
  unit('principia-engineer-heart-code', '엔지니어 하트 코드', 5, 4, 6, '5번 칸에 있는 동안 내 턴이 끝날 때, 올바른 칸에 있는 엔지니어 하트가 셋 이상이라면 카드 2장을 뽑고 1장을 버린다.', ['principia', 'engineer-heart', 'position', 'draw', 'value', 'set-v085'], [
    { trigger: 'turnEnd', type: 'engineerHeartCodeCycle' },
  ], { engineerHeartSlot: 5 }),
  unit('principia-engineer-heart-rose', '엔지니어 하트 로제', 6, 5, 6, '6번 칸에 있는 동안, 자신을 포함해 올바른 칸에 있는 모든 아군 엔지니어 하트는 +1/+1.', ['principia', 'engineer-heart', 'position', 'support', 'payoff', 'set-v085'], [], { engineerHeartSlot: 6 }),
  unit('principia-engineer-heart-united-star', '하나된 별 엔지니어 하트', 8, 7, 8, '주역. 유일. 출전: 사용한 칸에 따라 발동한다. 1번: 전용 칸이 빈 무작위 엔지니어 하트 최대 둘을 덱에서 소환. 2번: 적 하수인 하나에게 피해 8. 3번: 모든 아군에게 보호막을 부여하고 영웅을 5 회복. 4번: 모든 적 하수인에게 피해 4. 5번: 카드 3장 드로우. 6번: 모든 아군 엔지니어 하트에게 +2/+2, 이미 공격한 멤버에게 추가 공격 기회를 주고 자신은 돌진 획득.', ['lead', 'unique', 'principia', 'engineer-heart', 'position', 'finisher', 'set-v085'], [
    { trigger: 'onPlay', type: 'engineerHeartUnitedStar' },
  ]),
  spell('principia-engineer-heart-busking', '길거리 버스킹', 3, '내 덱에서 무작위 엔지니어 하트 둘을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', filter: { tag: 'engineer-heart', type: 'unit', collectible: true }, fromZones: ['deck'], to: 'hand' },
    { trigger: 'onPlay', type: 'searchCard', filter: { tag: 'engineer-heart', type: 'unit', collectible: true }, fromZones: ['deck'], to: 'hand', optionalTarget: true },
  ], ['principia', 'engineer-heart', 'draw', 'search', 'set-v085']),
  spell('principia-engineer-heart-reunion', '극적인 재결합', 8, '내 묘지에서 서로 다른 엔지니어 하트 최대 둘을 선택해 각각의 전용 칸에 소환한다. 그 하수인들은 이번 턴에 공격할 수 없다.', [
    { trigger: 'onPlay', type: 'reviveEngineerHearts', amount: 2 },
  ], ['principia', 'engineer-heart', 'resurrection', 'recovery', 'set-v085']),
  {
    ...equipment('principia-engineer-heart-jacket', '불굴의 스테이지 재킷', 3, '엔지니어 하트에게만 장착한다. 장착 하수인은 +2/+2. 생명력이 처음으로 0 이하가 될 때 이 장비를 파괴하고 생명력 1로 살아남는다.', {
      target: 'chosenFriendlyUnit', targetKey: 'host', filter: { tag: 'engineer-heart' }, attack: 2, health: 2,
    }, [], ['principia', 'engineer-heart', 'equipment', 'defense', 'set-v085']),
    preventLethalOnce: true,
  },
  {
    ...spell('principia-engineer-heart-one-heart', '하나로 뛰는 심장', 7, '기술 단계가 3이고 아군 엔지니어 하트가 있을 때만 사용할 수 있다. 모든 아군 엔지니어 하트에게 +2/+2.', [
      { trigger: 'onPlay', type: 'buffAllByEngineerHeartCount' },
    ], ['principia', 'engineer-heart', 'buff', 'finisher', 'set-v085']),
    conditions: [
      { type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 3 },
      { type: 'unitCount', side: 'friendly', min: 1, filter: { tag: 'engineer-heart' } },
    ],
  },
  {
    ...spell('principia-engineer-heart-roar', '무대를 뒤덮는 굉음', 6, '기술 단계가 2 이상이고 아군 엔지니어 하트가 있을 때만 사용할 수 있다. 아군 엔지니어 하트와 마주 보는 모든 적 하수인을 임시 유폐한다.', [
      { trigger: 'onPlay', type: 'temporaryExileFacingEngineerHearts' },
    ], ['principia', 'engineer-heart', 'temporary-exile', 'control', 'set-v085']),
    conditions: [
      { type: 'heroStatus', side: 'friendly', status: 'technologyProgress', min: 2 },
      { type: 'unitCount', side: 'friendly', min: 1, filter: { tag: 'engineer-heart' } },
    ],
  },
  unit('principia-escaped-yokai-subject', '탈출한 요괴 개조체', 2, 1, 2, '유일. 이 카드가 내 손에 있고 사용할 수 있다면, 마나를 소모하고 무작위 빈 칸에 자동으로 사용된다. 죽으면 묘지로 가지 않고 굶주린 요괴 개조체가 되어 손으로 돌아간다.', ['unique', 'principia', 'yokai-subject', 'forced-play', 'evolution', 'set-v084'], [], {
    forcedPlayFromHand: true,
    evolvesOnDeathTo: 'principia-starving-yokai-subject',
  }),
  {
    ...unit('principia-starving-yokai-subject', '굶주린 요괴 개조체', 4, 3, 4, '생성 전용. 속공. 이 카드가 내 손에 있고 사용할 수 있다면, 마나를 소모하고 무작위 빈 칸에 자동으로 사용된다. 죽으면 묘지로 가지 않고 재생하는 요괴 개조체가 되어 손으로 돌아간다.', ['unique', 'rush', 'principia', 'yokai-subject', 'forced-play', 'evolution', 'generated', 'set-v084'], [], {
      forcedPlayFromHand: true,
      evolvesOnDeathTo: 'principia-regenerating-yokai-subject',
    }),
    token: true,
    collectible: false,
  },
  {
    ...unit('principia-regenerating-yokai-subject', '재생하는 요괴 개조체', 6, 5, 6, '생성 전용. 속공. 보호막. 이 카드가 내 손에 있고 사용할 수 있다면, 마나를 소모하고 무작위 빈 칸에 자동으로 사용된다. 죽으면 묘지로 가지 않고 폭주하는 요괴 개조체가 되어 손으로 돌아간다.', ['unique', 'rush', 'shield', 'principia', 'yokai-subject', 'forced-play', 'evolution', 'generated', 'set-v084'], [], {
      forcedPlayFromHand: true,
      evolvesOnDeathTo: 'principia-rampaging-yokai-subject',
    }),
    token: true,
    collectible: false,
  },
  {
    ...unit('principia-rampaging-yokai-subject', '폭주하는 요괴 개조체', 8, 7, 8, '생성 전용. 속공. 보호막. 흡혈. 이 카드가 내 손에 있고 사용할 수 있다면, 마나를 소모하고 무작위 빈 칸에 자동으로 사용된다. 죽으면 묘지로 가지 않고 완성된 요괴 개조체가 되어 손으로 돌아간다.', ['unique', 'rush', 'shield', 'lifesteal', 'principia', 'yokai-subject', 'forced-play', 'evolution', 'generated', 'set-v084'], [], {
      forcedPlayFromHand: true,
      evolvesOnDeathTo: 'principia-completed-yokai-subject',
    }),
    token: true,
    collectible: false,
  },
  {
    ...unit('principia-completed-yokai-subject', '완성된 요괴 개조체', 10, 10, 10, '생성 전용. 돌진. 보호막. 흡혈. 이 카드가 내 손에 있고 사용할 수 있다면, 마나를 소모하고 무작위 빈 칸에 자동으로 사용된다. 죽으면 무덤 대신 유폐된다.', ['unique', 'charge', 'shield', 'lifesteal', 'principia', 'yokai-subject', 'forced-play', 'evolution', 'generated', 'finisher', 'set-v084'], [], {
      forcedPlayFromHand: true,
      deathReplacement: 'exile',
    }),
    token: true,
    collectible: false,
  },
  unit('principia-siege-colossus', '프린키피아 공성거신', 7, 6, 10, '유일. 도발. 보호막. 출전: 모든 적 하수인에게 1 피해.', ['unique', 'taunt', 'shield', 'principia', 'siege', 'machine', 'high-value', 'finisher', 'set-v056'], [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1 },
  ]),

  // 용신 크라파딜라 교단 — 사용해도 다시 손에 남는 불씨를 반복 점화한다.
  {
    ...spell('krapadila-undying-ember', '꺼지지 않는 불씨', 1, '생성 전용. 턴마다 한 번만 사용할 수 있다. 적 하수인에게 사용하면 2 피해를 주고 이 카드 1장을 손에 생성한다. 내 영웅에게 사용하면 이 카드를 완전히 소모하고 생명력을 3 회복한다.', [
      { trigger: 'onPlay', type: 'branchByTargetKind', target: 'chosenEnemyUnitOrDamagedFriendlyHero', prompt: '피해를 줄 적 하수인 또는 회복할 내 영웅을 선택하세요.', branches: [
        { kind: 'unit', side: 'enemy', effects: [
          { type: 'damage', target: 'branchTarget', amount: 2 },
          { type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1 },
        ] },
        { kind: 'hero', side: 'friendly', effects: [
          { type: 'consumeSourceCard' },
          { type: 'heal', target: 'branchTarget', amount: 3 },
        ] },
      ] },
    ], ['krapadila', 'eternal-flame', 'undying-ember', 'generated', 'damage', 'healing', 'flexible-target', 'set-v079']),
    conditions: [{ type: 'gameStat', side: 'friendly', stat: 'eternalFlamesThisTurn', min: 1, not: true }],
    token: true,
    collectible: false,
  },
  {
    ...spell('krapadila-heartflame', '용신의 심화', 4, '생성 전용. 모든 적 하수인과 상대 영웅에게 2 피해를 주고 꺼지지 않는 불씨 1장을 손에 생성한다.', [
      { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2 },
      { trigger: 'onPlay', type: 'damage', target: 'enemyHero', amount: 2 },
      { trigger: 'onPlay', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1 },
    ], ['krapadila', 'eternal-flame', 'generated', 'area-removal', 'finisher', 'set-v054']),
    token: true,
    collectible: false,
  },
  {
    ...unit('krapadila-rekindled-avatar', '꺼지지 않는 화신', 6, 6, 6, '생성 전용. 속공. 죽음: 꺼지지 않는 불씨 1장을 손에 생성한다.', ['rush', 'krapadila', 'dragon', 'generated', 'set-v054'], [
      { trigger: 'onDeath', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1 },
    ]),
    token: true,
    collectible: false,
  },
  {
    ...unit('krapadila-defiled-bastard', '범해진 신의 사생아', 4, 3, 4, '생성 전용. 속공. 출전: 내 패의 꺼지지 않는 불씨 1장을 소모할 수 있다. 그렇게 했다면 +2/+2. 죽음: 꺼지지 않는 불씨 1장을 손에 생성한다.', ['rush', 'krapadila', 'dragon', 'generated', 'ember-consumer', 'set-v079'], [
      { trigger: 'onPlay', type: 'chooseOne', choiceId: 'krapadila-defiled-bastard', prompt: '범해진 신의 사생아에게 불씨를 먹일까요?', options: [
        { id: 'feed-ember', label: '불씨를 먹인다', description: '꺼지지 않는 불씨 1장을 소모하고 이 하수인에게 +2/+2.', aiScore: 6.0, conditions: [
          { type: 'handCard', side: 'friendly', min: 1, filter: { cardId: 'krapadila-undying-ember' } },
        ], effects: [
          { type: 'consumeHandCard', cardId: 'krapadila-undying-ember', amount: 1 },
          { type: 'buff', target: 'self', attack: 2, health: 2 },
        ] },
        { id: 'keep-ember', label: '그대로 소환한다', description: '불씨를 소모하지 않습니다.', aiScore: 0.8, effects: [
          { type: 'buff', target: 'self', attack: 0, health: 0 },
        ] },
      ] },
      { trigger: 'onDeath', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1 },
    ]),
    token: true,
    collectible: false,
  },
  {
    ...unit('krapadila-dragon-child', '용신의 아이', 1, 1, 1, '생성 전용.', ['krapadila', 'dragon', 'generated', 'set-v079']),
    token: true,
    collectible: false,
  },
  project('krapadila-eternal-brazier', '영겁의 화로', 2, '프로젝트. 착수: 꺼지지 않는 불씨 1장을 손에 생성한다. 착수 후 불씨를 4회 사용하면 완료: 용신의 심화 1장을 손에 생성한다.', 'eternalFlamesCast', 4, '점화한 불씨', [
    { trigger: 'onPlay', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1 },
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'krapadila-heartflame', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['krapadila', 'eternal-flame', 'project', 'set-v054']),
  unit('krapadila-ember-acolyte', '불씨를 품은 신도', 1, 1, 2, '출전: 꺼지지 않는 불씨 1장을 손에 생성한다.', ['krapadila', 'eternal-flame', 'engine', 'set-v054'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  unit('krapadila-ash-keeper', '재를 지키는 사제', 2, 2, 3, '출전: 이번 게임에서 꺼지지 않는 불씨를 사용했다면 공격력 +1.', ['krapadila', 'eternal-flame', 'tempo', 'set-v054'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 0, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'eternalFlamesCast', min: 1 }] },
  ]),
  spell('krapadila-kindling', '용린 점화', 2, '적 하나에게 2 피해를 주고 꺼지지 않는 불씨 1장을 손에 생성한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemy', amount: 2 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['krapadila', 'damage', 'eternal-flame', 'set-v054']),
  spell('krapadila-rekindle', '불씨 되살리기', 2, '카드 1장을 뽑는다. 내 패에 꺼지지 않는 불씨가 없다면 1장을 생성한다.', [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
    { trigger: 'onPlay', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 1, conditions: [{ type: 'handCard', side: 'friendly', min: 1, filter: { cardId: 'krapadila-undying-ember' }, not: true }] },
  ], ['krapadila', 'eternal-flame', 'draw', 'set-v054']),
  spell('krapadila-open-brazier', '화로 개방', 4, '적 하나에게 4 피해를 준다. 내 패의 꺼지지 않는 불씨 또는 범해진 신의 사생아를 원하는 만큼 소모할 수 있으며, 소모한 카드 하나마다 피해가 3 증가한다.', [
    { trigger: 'onPlay', type: 'consumeHandFuelForDamage', target: 'chosenEnemy', cardIds: ['krapadila-undying-ember', 'krapadila-defiled-bastard'], baseAmount: 4, perCard: 3, prompt: '화로 개방에 바칠 불씨와 사생아를 선택하세요.' },
  ], ['krapadila', 'eternal-flame', 'damage', 'finisher', 'ember-consumer', 'set-v0541']),
  spell('krapadila-ash-womb', '잿더미의 잉태', 3, '유일. 내 패의 꺼지지 않는 불씨를 1~3장 소모한다. 소모한 수에 따라 용신의 아이 하나를 소환한다: 1장—3/3, 2장—5/5 도발, 3장—7/7 도발 속공.', [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'krapadila-ash-womb', prompt: '잿더미에 몇 개의 불씨를 바칠까요?', options: [
      { id: 'one-ember', label: '불씨 1장', description: '불씨 1장을 소모하고 3/3 용신의 아이를 소환합니다.', aiScore: 4.5, conditions: [
        { type: 'handCard', side: 'friendly', min: 1, filter: { cardId: 'krapadila-undying-ember' } },
      ], effects: [
        { type: 'consumeHandCard', cardId: 'krapadila-undying-ember', amount: 1 },
        { type: 'summon', cardId: 'krapadila-dragon-child', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'dragonChildSlot', summonTransform: { baseAttack: 3, baseHealth: 3 } },
      ] },
      { id: 'two-embers', label: '불씨 2장', description: '불씨 2장을 소모하고 5/5 도발 용신의 아이를 소환합니다.', aiScore: 7.2, conditions: [
        { type: 'handCard', side: 'friendly', min: 2, filter: { cardId: 'krapadila-undying-ember' } },
      ], effects: [
        { type: 'consumeHandCard', cardId: 'krapadila-undying-ember', amount: 2 },
        { type: 'summon', cardId: 'krapadila-dragon-child', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'dragonChildSlot', summonTransform: { baseAttack: 5, baseHealth: 5, grantTags: ['taunt'] } },
      ] },
      { id: 'three-embers', label: '불씨 3장', description: '불씨 3장을 소모하고 7/7 도발·속공 용신의 아이를 소환합니다.', aiScore: 10.4, conditions: [
        { type: 'handCard', side: 'friendly', min: 3, filter: { cardId: 'krapadila-undying-ember' } },
      ], effects: [
        { type: 'consumeHandCard', cardId: 'krapadila-undying-ember', amount: 3 },
        { type: 'summon', cardId: 'krapadila-dragon-child', amount: 1, target: 'chosenFriendlyEmptySlot', targetKey: 'dragonChildSlot', summonTransform: { baseAttack: 7, baseHealth: 7, grantTags: ['taunt', 'rush'] } },
      ] },
    ] },
  ], ['unique', 'krapadila', 'eternal-flame', 'ember-consumer', 'summon', 'choice', 'set-v079']),
  unit('krapadila-flame-bearer', '영원화염 운반자', 3, 3, 4, '출전: 이번 게임에서 불씨를 사용했다면 상대 영웅에게 1 피해.', ['krapadila', 'eternal-flame', 'pressure', 'set-v054'], [
    { trigger: 'onPlay', type: 'damage', target: 'enemyHero', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'eternalFlamesCast', min: 1 }] },
  ]),
  unit('krapadila-scale-priest', '용린 방화사제', 4, 3, 5, '도발. 출전: 이번 게임에서 불씨를 2회 이상 사용했다면 내 영웅을 2 회복한다.', ['taunt', 'krapadila', 'dragon', 'defense', 'set-v054'], [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'eternalFlamesCast', min: 2 }] },
  ]),
  spell('krapadila-wildfire', '식지 않는 화재', 4, '모든 적 하수인에게 2 피해. 이번 게임에서 불씨를 3회 이상 사용했다면 1 피해를 추가로 준다.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2 },
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'eternalFlamesCast', min: 3 }] },
  ], ['krapadila', 'area-removal', 'eternal-flame', 'set-v054']),
  unit('krapadila-flame-eater', '불꽃을 삼킨 용아병', 5, 4, 5, '돌진. 출전: 이번 게임에서 불씨를 3회 이상 사용했다면 공격력 +1.', ['charge', 'krapadila', 'dragon', 'eternal-flame', 'finisher', 'set-v054'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 1, health: 0, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'eternalFlamesCast', min: 3 }] },
  ]),
  spell('krapadila-dragon-revelation', '용신의 계시', 3, '이번 게임에서 용신 크라파딜라를 소환하지 않았다면 내 덱에서 용신 크라파딜라를 찾아 손으로 가져온다. 이미 소환했다면 대신 추기경 아브라함을 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'krapadila-dragon-god', fromZones: ['deck'], to: 'hand', fallbackDraw: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsSummoned', cardId: 'krapadila-dragon-god', min: 1, not: true }] },
    { trigger: 'onPlay', type: 'searchCard', cardId: 'krapadila-cardinal-abraham', fromZones: ['deck'], to: 'hand', fallbackDraw: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsSummoned', cardId: 'krapadila-dragon-god', min: 1 }] },
  ], ['cult', 'krapadila', 'dragon', 'search', 'draw', 'engine', 'set-v0805']),
  unit('krapadila-high-priest', '영겁화염의 대사제', 6, 4, 7, '주역. 유일. 출전: 꺼지지 않는 불씨 2장을 손에 생성한다. 이번 게임에서 불씨를 3회 이상 사용했다면 카드 1장을 뽑는다.', ['unique', 'lead', 'krapadila', 'eternal-flame', 'engine', 'high-value', 'set-v054'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'krapadila-undying-ember', zone: 'hand', side: 'friendly', amount: 2 },
    { trigger: 'onPlay', type: 'draw', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'eternalFlamesCast', min: 3 }] },
  ]),
  unit('krapadila-dragon-god', '용신 크라파딜라', 9, 7, 9, '주역. 유일. 도발. 출전: 용신의 심화 1장을 손에 생성한다. 죽거나 유폐될 때 꺼지지 않는 화신을 소환한다.', ['unique', 'lead', 'taunt', 'krapadila', 'dragon', 'eternal-flame', 'high-value', 'finisher', 'set-v054'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'krapadila-heartflame', zone: 'hand', side: 'friendly', amount: 1 },
    { trigger: 'onDeath', type: 'summon', cardId: 'krapadila-rekindled-avatar', amount: 1 },
    { trigger: 'onExile', type: 'summon', cardId: 'krapadila-rekindled-avatar', amount: 1 },
  ]),
  {
    ...unit('krapadila-cardinal-abraham', '추기경 아브라함', 10, 10, 10, '주역. 유일. 면역. 이번 게임에서 내가 용신 크라파딜라를 소환했다면 사용할 수 있다. 출전: 내 패와 덱의 모든 하수인을 범해진 신의 사생아로 변신시킨다.', ['unique', 'lead', 'immune', 'krapadila', 'eternal-flame', 'high-value', 'finisher', 'set-v079'], [
      { trigger: 'onPlay', type: 'transformZoneCards', fromZones: ['hand', 'deck'], toCardId: 'krapadila-defiled-bastard', filter: { type: 'unit' } },
    ]),
    conditions: [{ type: 'gameStat', side: 'friendly', stat: 'unitsSummoned', cardId: 'krapadila-dragon-god', min: 1 }],
  },

  {
    ...unit('tower-trickster-rabbit', '소동 토끼', 1, 1, 1, '생성 전용. 트릭스터의 대소동으로 상대 필드에 소환되는 토끼.', ['tower', 'generated', 'rabbit']),
    token: true,
    collectible: false,
  },
  spell('tower-trickster-commotion', '트릭스터의 대소동', 3, '적 필드에 1/1 토끼를 넷 소환하고, 카드를 2장 뽑는다.', [
    { trigger: 'onPlay', type: 'summon', cardId: 'tower-trickster-rabbit', amount: 4, side: 'enemy', optionalTarget: true },
    { trigger: 'onPlay', type: 'draw', amount: 2 },
  ], ['tower', 'trickster', 'summon', 'draw', 'temporary-exile-support']),

  // 트릭스터 한나 — 프로젝트로 한나를 확보하고, 임시 유폐와 반복 등장으로 전장을 압박한다.
  {
    ...spell('hanna-escape-act', '탈출 연기', 1, '생성 전용. 내 유폐 공간의 하수인 하나를 손으로 가져온다. 그 카드는 다음에 사용할 때 비용이 1 감소한다. 최소 1.', [
      { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyExileCard', to: 'hand', filter: { type: 'unit' }, allowExileRecovery: true, nextUseCostReduction: 1, nextUseMinimumCost: 1 },
    ], ['hanna', 'exile', 'generated', 'recovery', 'set-v077']),
    token: true,
    collectible: false,
  },
  {
    ...spell('hanna-stolen-key', '축제의 비밀 초대장', 0, '생성 전용. 내 유폐 공간의 하수인 하나를 손으로 가져온다. 그 카드는 다음에 사용할 때 비용이 2 감소한다. 최소 1. 카드 1장을 뽑는다.', [
      { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyExileCard', to: 'hand', filter: { type: 'unit' }, allowExileRecovery: true, nextUseCostReduction: 2, nextUseMinimumCost: 1 },
      { trigger: 'onPlay', type: 'draw', amount: 1 },
    ], ['hanna', 'exile', 'generated', 'recovery', 'draw', 'set-v077']),
    token: true,
    collectible: false,
  },
  project('hanna-backstage-prison', '무대 뒤의 비밀 축제', 2, '프로젝트. 착수: 내 덱에서 트릭스터 한나를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다. 착수 후 카드 2장을 유폐하면 완료: 축제의 비밀 초대장 1장을 손에 생성한다.', 'cardsExiledByPlayer', 2, '유폐한 카드', [
    { trigger: 'onPlay', type: 'searchCard', cardId: 'hanna-trickster', fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'hanna-stolen-key', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['hanna', 'exile', 'project', 'search', 'recovery', 'set-v077']),
  unit('hanna-backstage-double', '무대 뒤의 대역', 1, 1, 3, '이 하수인이 유폐되면 내 패의 무작위 카드 하나의 비용을 1 감소시킨다.', ['hanna', 'exile', 'cost-reduction', 'value', 'set-v0798'], [
    { trigger: 'onExile', type: 'reduceRandomHandCost', amount: 1, minimumCost: 0 },
  ]),
  unit('hanna-backstage-runner', '무대 뒤 잔심부름꾼', 2, 2, 2, '등장: 비용이 2 이하인 적 하수인 하나를 임시 유폐할 수 있다.', ['hanna', 'exile', 'temporary-exile', 'tempo', 'set-v077'], [
    { trigger: 'onEnter', type: 'exile', target: 'chosenEnemyUnit', filter: { maxCost: 2 }, temporaryExile: true, optionalTarget: true },
  ]),
  unit('hanna-lockpick-familiar', '자물쇠 따는 사역마', 3, 2, 3, '등장: 내 유폐 공간의 하수인 하나를 손으로 가져올 수 있다. 그 카드는 다음에 사용할 때 비용이 2 감소한다. 최소 1.', ['hanna', 'exile', 'recovery', 'cost-reduction', 'set-v077'], [
    { trigger: 'onEnter', type: 'moveCard', target: 'chosenFriendlyExileCard', to: 'hand', filter: { type: 'unit' }, allowExileRecovery: true, nextUseCostReduction: 2, nextUseMinimumCost: 1, optionalTarget: true },
  ]),
  spell('hanna-stage-door', '무대 옆문', 3, '내 유폐 공간의 비용 6 이하 하수인 하나를 빈 아군 전장 칸으로 돌려보낸다.', [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyExileCard', to: 'board', filter: { type: 'unit', maxCost: 6 }, allowExileRecovery: true },
  ], ['hanna', 'exile', 'recovery', 'summon', 'set-v077']),
  spell('hanna-false-bottom', '이중 바닥 상자', 2, '내 유폐 공간의 하수인 하나를 손으로 가져온다. 그 카드는 다음에 사용할 때 비용이 2 감소한다. 최소 1.', [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyExileCard', to: 'hand', filter: { type: 'unit' }, allowExileRecovery: true, nextUseCostReduction: 2, nextUseMinimumCost: 1 },
  ], ['hanna', 'exile', 'recovery', 'cost-reduction', 'set-v077']),
  unit('hanna-prison-merchant', '축제의 노점상', 3, 2, 3, '등장: 다른 아군 하수인 하나를 유폐한다. 카드 2장을 뽑는다.', ['hanna', 'exile', 'draw', 'value', 'set-v077'], [
    { trigger: 'onEnter', type: 'moveCard', target: 'chosenOtherFriendlyUnit', targetKey: 'merchantPayment', to: 'exile' },
    { trigger: 'onEnter', type: 'draw', amount: 2, requiresTargetKey: 'merchantPayment' },
  ]),
  spell('hanna-vanishing-trick', '대상 소실 마술', 2, '비용이 4 이하인 적 하수인 하나를 임시 유폐한다.', [
    { trigger: 'onPlay', type: 'exile', target: 'chosenEnemyUnit', filter: { maxCost: 4 }, temporaryExile: true },
  ], ['hanna', 'exile', 'temporary-exile', 'tempo', 'set-v077']),
  unit('hanna-empty-cell-warden', '환락의 문지기', 5, 3, 5, '도발. 등장: 내 유폐 공간의 비용 6 이하 하수인 하나를 빈 아군 전장 칸으로 돌려보낼 수 있다.', ['taunt', 'hanna', 'exile', 'recovery', 'defense', 'set-v077'], [
    { trigger: 'onEnter', type: 'moveCard', target: 'chosenFriendlyExileCard', to: 'board', filter: { type: 'unit', maxCost: 6 }, allowExileRecovery: true, optionalTarget: true },
  ]),
  spell('hanna-cell-exchange', '트릭스터의 자리바꿈', 6, '내 유폐 공간의 하수인 하나를 손으로 가져올 수 있다. 그 후 선택한 적 하수인을 유폐한다.', [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyExileCard', targetKey: 'releasedCard', to: 'hand', filter: { type: 'unit' }, allowExileRecovery: true, optionalTarget: true },
    { trigger: 'onPlay', type: 'exile', target: 'chosenEnemyUnit', targetKey: 'imprisonedEnemy' },
  ], ['hanna', 'exile', 'removal', 'recovery', 'set-v077']),
  unit('hanna-backstage-scout', '무대 뒤 정찰꾼', 4, 3, 3, '등장: 비용이 4 이하인 적 하수인 하나를 임시 유폐할 수 있다.', ['hanna', 'exile', 'temporary-exile', 'tempo', 'set-v077'], [
    { trigger: 'onEnter', type: 'exile', target: 'chosenEnemyUnit', filter: { maxCost: 4 }, temporaryExile: true, optionalTarget: true },
  ]),
  unit('hanna-doomed-standin', '원한 맺힌 대역', 6, 3, 3, '등장: 자신과 선택한 적 하수인을 함께 유폐한다.', ['hanna', 'exile', 'removal', 'set-v077'], [
    { trigger: 'onEnter', type: 'exile', target: 'chosenEnemyUnit', targetKey: 'standinVictim' },
    { trigger: 'onEnter', type: 'moveCard', target: 'self', to: 'exile', requiresTargetKey: 'standinVictim' },
  ]),
  unit('hanna-cell-magician', '축제 잠입 마술사', 4, 3, 4, '등장: 다른 아군 하수인 하나를 유폐한다. 자신에게 +2/+2.', ['hanna', 'exile', 'tempo', 'value', 'set-v077'], [
    { trigger: 'onEnter', type: 'moveCard', target: 'chosenOtherFriendlyUnit', targetKey: 'magicianAssistant', to: 'exile' },
    { trigger: 'onEnter', type: 'buff', target: 'self', attack: 2, health: 2, requiresTargetKey: 'magicianAssistant' },
  ]),
  spell('hanna-grand-disappearance', '트릭스터의 만화경', 7, '선택한 적 하수인을 유폐한다. 내 유폐 공간의 하수인 하나를 빈 아군 전장 칸으로 돌려보낼 수 있다.', [
    { trigger: 'onPlay', type: 'exile', target: 'chosenEnemyUnit', targetKey: 'grandVictim' },
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyExileCard', targetKey: 'grandReturn', to: 'board', filter: { type: 'unit' }, allowExileRecovery: true, optionalTarget: true },
  ], ['hanna', 'exile', 'removal', 'recovery', 'high-value', 'set-v077']),
  unit('hanna-trickster', '트릭스터 한나', 6, 6, 3, '주역. 유일. 은신. 등장: 비용이 4 이하인 서로 다른 적 하수인을 최대 둘까지 임시 유폐한다.', ['unique', 'lead', 'stealth', 'hanna', 'exile', 'temporary-exile', 'engine', 'finisher', 'set-v077'], [
    {
      trigger: 'onEnter', type: 'exile',
      target: 'chosenEnemyUnit', targetKey: 'hannaFirstVictim', optionalTarget: true,
      secondaryTarget: 'chosenEnemyUnit', secondaryTargetKey: 'hannaSecondVictim', optionalSecondaryTarget: true,
      distinctSecondaryTarget: true,
      filter: { maxCost: 4 }, temporaryExile: true,
    },
  ]),

  // 중립 기본 세트: 세력 덱의 빈 곡선을 메우되 전용 시너지보다 한 단계 단순하게 설계한다.

  unit('neutral-salvage-merchant', '고철상인', 3, 3, 3, '출전: 표준 규격 부품 1장을 손에 생성한다.', ['neutral', 'value', 'part', 'set-v053'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'principia-spare-part', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  unit('neutral-martial-scribe', '어금니 사부님', 3, 2, 3, '출전: 이번 턴에 아군이 공격했다면 자신에게 +2/+1.', ['neutral', 'martial', 'combo', 'set-v053'], [
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 2, health: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'attacksThisTurn', min: 1 }] },
  ]),
  unit('neutral-shieldbearer', '연맹 보안관', 2, 2, 3, '도발.', ['taunt', 'basic', 'defense']),
  unit('neutral-archivist', '첫 출근의 사서', 3, 2, 3, '출전: 카드 1장을 뽑는다.', ['basic', 'draw'], [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ]),
  unit('neutral-ward-apprentice', '케세라 중등부 실습생', 3, 2, 4, '보호막.', ['shield', 'basic', 'defense']),
  unit('neutral-mercenary', '자유 용병', 4, 4, 4, '출전: 계약을 하나 선택한다. 선봉 계약은 공격력 +2, 호위 계약은 생명력 +2.', ['basic', 'tempo', 'choice'], [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'neutral-mercenary-contract', prompt: '용병에게 맡길 계약을 선택하세요.', options: [
      { id: 'vanguard', label: '선봉 계약', description: '이 하수인에게 공격력 +2.', aiScore: 5.0, effects: [
        { type: 'buff', target: 'self', attack: 2, health: 0 },
      ] },
      { id: 'escort', label: '호위 계약', description: '이 하수인에게 생명력 +2.', aiScore: 4.8, effects: [
        { type: 'buff', target: 'self', attack: 0, health: 2 },
      ] },
    ] },
  ]),
  unit('neutral-pursuer', '용병 추격자', 4, 4, 3, '속공.', ['rush', 'basic', 'removal']),
  unit('neutral-battlemage', '전투 마도사', 4, 3, 3, '출전: 선택한 적 하수인에게 2 피해. 대상이 없어도 소환할 수 있다.', ['basic', 'removal'], [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 2, optionalTarget: true },
  ]),
  unit('neutral-field-healer', '순례에 오른 치유사', 4, 3, 5, '출전: 내 영웅을 3 회복한다.', ['basic', 'healing'], [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 3 },
  ]),
  unit('neutral-salvager', '해리의 뱃사공', 4, 3, 4, '출전: 내 무덤의 하수인 하나를 손으로 가져올 수 있다.', ['basic', 'graveyard'], [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'hand', optionalTarget: true },
  ]),
  unit('neutral-dismantler', '이드니움 심문관', 3, 3, 3, '출전: 적 장비 하나를 파괴할 수 있다.', ['basic', 'equipment-hate'], [
    { trigger: 'onPlay', type: 'destroyEquipment', target: 'chosenEnemyEquipment', optionalTarget: true },
  ]),
  unit('neutral-unbinder', '결속 해제사', 2, 2, 2, '출전: 연결된 아군 하수인 하나의 모든 연결을 끊을 수 있다.', ['basic', 'link-hate'], [
    { trigger: 'onPlay', type: 'disconnect', target: 'chosenConnectedFriendlyUnit', optionalTarget: true },
  ]),
  unit('neutral-purifier', '화공기업 말단법사', 3, 2, 4, '출전: 아군 하수인 하나의 중독 계열 상태를 제거하고 2 회복할 수 있다.', ['basic', 'cleanse'], [
    { trigger: 'onPlay', type: 'removeStatus', target: 'chosenRecoverableFriendlyUnit', targetKey: 'cleanse', status: 'poison', optionalTarget: true },
    { trigger: 'onPlay', type: 'removeStatus', target: 'chosenRecoverableFriendlyUnit', targetKey: 'cleanse', status: 'explosivePoison', optionalTarget: true },
    { trigger: 'onPlay', type: 'removeStatus', target: 'chosenRecoverableFriendlyUnit', targetKey: 'cleanse', status: 'lifestealPoison', optionalTarget: true },
    { trigger: 'onPlay', type: 'repair', target: 'chosenRecoverableFriendlyUnit', targetKey: 'cleanse', amount: 2, optionalTarget: true },
  ]),
  unit('neutral-library-golem', '기록 보관 골렘', 5, 4, 6, '죽음: 내 무덤의 비용 2 이하 주문 하나를 무작위로 손에 가져온다.', ['basic', 'graveyard', 'value'], [
    { trigger: 'onDeath', type: 'moveCard', target: 'randomFriendlyGraveyardCard', filter: { type: 'spell', maxCost: 2 }, to: 'hand', optionalTarget: true },
  ]),
  unit('neutral-colossus', '저주 들린 거상', 7, 6, 8, '출전: 이 하수인이 내 유일한 아군 하수인이라면 연맹 보안관 하나를 소환한다.', ['basic', 'finisher', 'defense'], [
    { trigger: 'onPlay', type: 'summon', cardId: 'neutral-shieldbearer', amount: 1, conditions: [{ type: 'unitCount', side: 'friendly', min: 1, max: 1 }] },
  ]),

  spell('neutral-missile', '응용마법: 화살', 1, '선택한 적 하수인에게 2 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 2 },
  ], ['basic', 'removal']),
  spell('neutral-clarification-cooling', '규명마법체계: 냉각', 2, '선택한 적 하수인을 냉각한다.', [
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemyUnit', status: 'cooling', stacks: 1, duration: 2 },
  ], ['neutral', 'cooling', 'control', 'set-v0624']),
  spell('neutral-lupon-storm', '루폰의 폭풍', 5, '모든 적 하수인을 냉각한다.', [
    { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'cooling', stacks: 1, duration: 2 },
  ], ['neutral', 'cooling', 'control', 'area-control', 'set-v0624']),
  unit('neutral-targash-belimore', '타르가쉬 벨리모어', 6, 4, 6, '유일. 출전: 선택한 적 하수인 하나를 냉각할 수 있다.', ['unique', 'neutral', 'cooling', 'control', 'value', 'set-v0624'], [
    { trigger: 'onPlay', type: 'applyStatus', target: 'chosenEnemyUnit', status: 'cooling', stacks: 1, duration: 2, optionalTarget: true },
  ]),
  spell('neutral-tactical-pivot', '전술 전환', 2, '하나를 선택한다. 적 하수인에게 2 피해를 주거나, 상처 입은 아군 하수인을 3 봉합한다.', [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'neutral-tactical-pivot', prompt: '이번 전술의 방향을 선택하세요.', options: [
      { id: 'pressure', label: '압박 전술', description: '선택한 적 하수인에게 2 피해.', aiScore: 4.2, effects: [
        { type: 'damage', target: 'chosenEnemyUnit', amount: 2 },
      ] },
      { id: 'recovery', label: '수습 전술', description: '상처 입은 아군 하수인 하나를 3 봉합.', aiScore: 4.0, effects: [
        { type: 'repair', target: 'chosenDamagedFriendlyUnit', amount: 3 },
      ] },
    ] },
  ], ['neutral', 'choice', 'utility']),
  spell('neutral-open-catalogue', '개방형 도감', 3, '특수 고가치 카드를 제외한 수집 가능한 중립 카드 3장을 발견하여 하나를 손에 넣는다.', [
    { trigger: 'onPlay', type: 'discoverCard', offerCount: 3, prompt: '도감에서 가져올 카드를 선택하세요.', filter: { faction: 'neutral', collectible: true, excludeTag: 'keystone', excludeCardId: 'neutral-open-catalogue' } },
  ], ['neutral', 'discover', 'value']),

  spell('neutral-rupture', '기초적인 소각 마법', 3, '선택한 적 하수인에게 4 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', amount: 4 },
  ], ['basic', 'removal']),
  spell('neutral-suppression-wave', '소음 공해', 5, '모든 적 하수인에게 2 피해.', [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2 },
  ], ['basic', 'area-removal']),
  spell('neutral-reinforcement', '전투 고양', 2, '선택한 아군 하수인에게 공격력 +2. 그 하수인에게 장비가 장착되어 있다면 보호막도 부여한다.', [
    { trigger: 'onPlay', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'reinforcementTarget', attack: 2, health: 0 },
    { trigger: 'onPlay', type: 'grantTag', target: 'chosenFriendlyUnit', targetKey: 'reinforcementTarget', tag: 'shield', onlyIfEquipped: true },
  ], ['basic', 'buff', 'equipment']),
  spell('neutral-first-aid', '응급 치료', 2, '내 영웅을 4 회복한다.', [
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 4 },
  ], ['basic', 'healing']),
  spell('neutral-deep-study', '심층 탐구', 5, '카드 3장을 뽑는다.', [
    { trigger: 'onPlay', type: 'draw', amount: 3 },
  ], ['basic', 'draw']),
  spell('neutral-salvage', '기록 회수', 2, '내 무덤의 하수인 하나를 손으로 가져온다.', [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'hand' },
  ], ['basic', 'graveyard']),
  spell('neutral-retreat', '전술적 후퇴', 2, '선택한 아군 하수인을 손으로 돌려보낸다.', [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyUnit', to: 'hand' },
  ], ['basic', 'utility']),
  spell('neutral-disjunction', '부숴! 그리고 삼켜!', 3, '적 장비 하나를 파괴한다. 내 영웅을 4 회복한다.', [
    { trigger: 'onPlay', type: 'destroyEquipment', target: 'chosenEnemyEquipment' },
    { trigger: 'onPlay', type: 'heal', target: 'friendlyHero', amount: 4 },
  ], ['basic', 'equipment-hate', 'healing']),
  spell('neutral-reorganize-links', '관계 재정리', 2, '하수인 하나의 모든 연결을 끊을 수 있다. 그 후 카드 1장을 뽑는다.', [
    { trigger: 'onPlay', type: 'disconnect', target: 'chosenConnectedUnit', optionalTarget: true },
    { trigger: 'onPlay', type: 'draw', amount: 1 },
  ], ['basic', 'link-hate', 'draw']),
  spell('neutral-cleansing-breath', '정화의 숨결', 2, '아군 하수인 하나에게 적용된 모든 부정적 상태를 제거하고 2 회복한다.', [
    { trigger: 'onPlay', type: 'removeNegativeStatuses', target: 'chosenRecoverableFriendlyUnit', targetKey: 'cleanse' },
    { trigger: 'onPlay', type: 'repair', target: 'chosenRecoverableFriendlyUnit', targetKey: 'cleanse', amount: 2 },
  ], ['basic', 'cleanse', 'healing']),

  equipment('neutral-iron-talisman', '머리카락 부적', 2, '선택한 아군 하수인에게 장착한다. 장착된 하수인은 체력 +3.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 0, health: 3,
  }, [], ['basic', 'defense']),
  equipment('neutral-balanced-blade', '균형의 검', 2, '선택한 아군 하수인에게 장착한다. 장착된 하수인은 +1/+2.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 1, health: 2,
  }, [], ['basic', 'equipment']),
  equipment('neutral-hunter-spear', '루폰의 도끼', 3, '선택한 아군 하수인에게 장착한다. 장착된 하수인은 공격력 +3.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 3, health: 0,
  }, [], ['basic', 'equipment', 'tempo']),

  spell('neutral-insight', '기록 마법', 3, '카드 2장을 뽑는다.', [
    { trigger: 'onPlay', type: 'draw', amount: 2 },
  ], ['basic', 'draw']),
  unit('neutral-warden', '순회하는 별고래', 4, 3, 5, '도발. 보호막.', ['taunt', 'shield', 'basic', 'defense']),
  spell('neutral-rift', '유폐 공간', 6, '선택한 적 하수인을 유폐한다.', [
    { trigger: 'onPlay', type: 'exile', target: 'chosenEnemyUnit' },
  ], ['basic', 'removal']),
  spell('neutral-dismantle', '장비 해체', 2, '하나를 선택한다. 적 장비 하나를 파괴하거나 아군 장비 하나를 손으로 되돌리고 비용을 1 감소시킨다.', [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'neutral-dismantle', prompt: '장비 해체 방식을 선택하세요.', options: [
      { id: 'break', label: '강제 해체', description: '선택한 적 장비 하나를 파괴한다.', aiScore: 5.2, effects: [
        { type: 'destroyEquipment', target: 'chosenEnemyEquipment' },
      ] },
      { id: 'recover', label: '아군 장비 회수', description: '선택한 아군 장비를 손으로 되돌리고 다음 사용 비용을 1 감소시킨다.', aiScore: 4.8, effects: [
        { type: 'moveCard', target: 'chosenFriendlyEquipment', to: 'hand', nextUseCostReduction: 1 },
      ] },
    ] },
  ], ['basic', 'equipment-hate', 'choice', 'recovery']),
  spell('neutral-purification', '마력 정화', 2, '하나를 선택한다. 아군 하수인 하나의 중독 계열 상태를 모두 제거하거나 내 영웅을 3 회복한다.', [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'neutral-purification', prompt: '정화할 대상을 선택하세요.', options: [
      { id: 'cleanse', label: '상태 정화', description: '아군 하수인 하나의 중독·폭독·흡혈 중독을 제거한다.', aiScore: 4.8, effects: [
        { type: 'removeStatus', target: 'chosenAfflictedFriendlyUnit', targetKey: 'cleanse', status: 'poison' },
        { type: 'removeStatus', target: 'chosenAfflictedFriendlyUnit', targetKey: 'cleanse', status: 'explosivePoison' },
        { type: 'removeStatus', target: 'chosenAfflictedFriendlyUnit', targetKey: 'cleanse', status: 'lifestealPoison' },
      ] },
      { id: 'stabilize', label: '마력 안정', description: '내 영웅을 3 회복한다.', aiScore: 3.6, effects: [
        { type: 'heal', target: 'damagedFriendlyHero', amount: 3 },
      ] },
    ] },
  ], ['basic', 'cleanse', 'healing', 'choice']),
  spell('neutral-sever-link', '전술적 개입', 2, '하나를 선택한다. 선택한 적 하수인에게 2 피해를 주거나 선택한 아군 하수인에게 +1/+2를 부여한다.', [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'neutral-sever-link', prompt: '전술적 개입 방식을 선택하세요.', options: [
      { id: 'pressure', label: '압박 사격', description: '선택한 적 하수인에게 2 피해.', aiScore: 4.6, effects: [
        { type: 'damage', target: 'chosenEnemyUnit', amount: 2 },
      ] },
      { id: 'reinforce', label: '현장 보강', description: '선택한 아군 하수인에게 +1/+2.', aiScore: 4.4, effects: [
        { type: 'buff', target: 'chosenFriendlyUnit', attack: 1, health: 2 },
      ] },
    ] },
  ], ['basic', 'removal', 'buff', 'choice']),
  unit('neutral-field-mender', '현장 급파 치유사', 3, 2, 4, '출전: 상처 입은 아군 하수인 하나를 2 회복한다.', ['basic', 'healing'], [
    { trigger: 'onPlay', type: 'repair', target: 'chosenDamagedFriendlyUnit', amount: 2, optionalTarget: true },
  ]),
  spell('neutral-revival', '속삭임의 권능', 4, '내 무덤의 하수인 하나를 선택해 부활시킨다.', [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'board' },
  ], ['basic', 'graveyard']),

  // v0.83.0 중립 주역·보물 카드군.
  unit('neutral-priscilla', '미검 프리실라', 5, 4, 6, '주역. 유일. 은신. 출전: 내 덱의 소속이 제국이면 라비앙 로즈 1장을, 프린키피아면 노블리스 오블리주 1장을 손에 생성한다.', ['unique', 'lead', 'stealth', 'neutral', 'priscilla', 'high-value', 'set-v083'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'neutral-la-vie-en-rose', zone: 'hand', side: 'friendly', amount: 1, conditions: [{ type: 'playerFaction', faction: 'empire' }] },
    { trigger: 'onPlay', type: 'createCard', cardId: 'neutral-noblesse-oblige', zone: 'hand', side: 'friendly', amount: 1, conditions: [{ type: 'playerFaction', faction: 'principia' }] },
  ]),
  {
    ...equipment('neutral-noblesse-oblige', '노블리스 오블리주', 5, '생성 전용. 미검 프리실라에게만 장착 가능. 장착: 면역이 없는 다른 모든 아군 하수인을 흡수한다. 흡수한 하수인들의 공격력과 현재 생명력의 합만큼 능력치를 얻고, 돌진을 포함한 전투 키워드와 상태를 이어받는다. 같은 상태는 중복되지 않는다.', {
      target: 'chosenFriendlyUnit', targetKey: 'host', attack: 0, health: 0, filter: { cardId: 'neutral-priscilla' },
    }, [
      { trigger: 'onEquip', type: 'absorbFriendlyUnits' },
    ], ['neutral', 'priscilla', 'equipment', 'generated', 'finisher', 'set-v083']),
    token: true,
    collectible: false,
  },
  {
    ...equipment('neutral-la-vie-en-rose', '라비앙 로즈', 5, '생성 전용. 미검 프리실라에게만 장착 가능. 공격력 +4. 장착 하수인이 공격할 때 전투 피해를 받지 않는다. 턴마다 한 번, 공격으로 적 하수인을 처치하면 은신을 얻고 다시 공격할 수 있다.', {
      target: 'chosenFriendlyUnit', targetKey: 'host', attack: 4, health: 0, filter: { cardId: 'neutral-priscilla' },
    }, [], ['neutral', 'priscilla', 'equipment', 'generated', 'finisher', 'set-v083']),
    token: true,
    collectible: false,
    preventAttackRetaliation: true,
    extraAttackOnCombatKill: true,
  },
  unit('neutral-kaladin', '해적신 칼라딘', 7, 5, 5, '유일. 출전: 해적신의 보물 셋 중 하나를 선택해 손에 추가한다.', ['unique', 'neutral', 'pirate', 'treasure', 'high-value', 'set-v083'], [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'neutral-kaladin-treasure', prompt: '가져갈 해적신의 보물을 선택하세요.', options: [
      { id: 'wandering-para', label: '유랑 파라', description: '9코스트. 손패가 가득 찰 때까지 카드를 뽑는다.', aiScore: 7.2, effects: [
        { type: 'createCard', cardId: 'neutral-wandering-para', zone: 'hand', side: 'friendly', amount: 1 },
      ] },
      { id: 'mercator-skull', label: '메르카토르의 해골', description: '1코스트. 이번 대전 동안 상대의 손패를 공개한다.', aiScore: 4.8, effects: [
        { type: 'createCard', cardId: 'neutral-mercator-skull', zone: 'hand', side: 'friendly', amount: 1 },
      ] },
      { id: 'golden-sword-gehenna', label: '황금검 게헨나', description: '4코스트. 장착 하수인이 상대 영웅을 세 번 공격하면 승리한다.', aiScore: 6.8, effects: [
        { type: 'createCard', cardId: 'neutral-golden-sword-gehenna', zone: 'hand', side: 'friendly', amount: 1 },
      ] },
    ] },
  ]),
  {
    ...spell('neutral-wandering-para', '유랑 파라', 9, '생성 전용. 손패가 가득 찰 때까지 카드를 뽑는다.', [
      { trigger: 'onPlay', type: 'drawToHandLimit' },
    ], ['neutral', 'pirate', 'treasure', 'generated', 'draw', 'set-v083']),
    token: true,
    collectible: false,
  },
  {
    ...spell('neutral-mercator-skull', '메르카토르의 해골', 1, '생성 전용. 이번 대전 동안 상대의 손패를 공개한다.', [
      { trigger: 'onPlay', type: 'revealEnemyHand' },
    ], ['neutral', 'pirate', 'treasure', 'generated', 'information', 'set-v083']),
    token: true,
    collectible: false,
  },
  {
    ...equipment('neutral-golden-sword-gehenna', '황금검 게헨나', 4, '생성 전용. 장착 하수인이 상대 영웅을 세 번 공격하면 이 대전에서 승리한다.', {
      target: 'chosenFriendlyUnit', targetKey: 'host', attack: 0, health: 0,
    }, [], ['neutral', 'pirate', 'treasure', 'equipment', 'generated', 'finisher', 'set-v083']),
    token: true,
    collectible: false,
    heroAttackWinGoal: 3,
  },

  // v0.42 중립 고가치 카드 내부 분류. 공개 키워드나 덱 편성 제한으로 사용하지 않는다.
  unit('neutral-fate-broker', '운명의 중개인 메르카토르', 6, 4, 5, '주역. 유일. 출전: 내 덱에서 무작위 유일 카드 하나를 찾아 손으로 가져온다. 찾지 못했다면 카드 1장을 뽑는다.', ['unique', 'lead', 'neutral', 'high-value', 'keystone', 'search', 'value'], [
    { trigger: 'onPlay', type: 'searchCard', filter: { tag: 'unique' }, fromZones: ['deck'], to: 'hand', fallbackDraw: 1 },
  ]),
  unit('neutral-grey-arbiter', '회색 재판관', 9, 4, 7, '유일. 도발. 출전: 선택한 적 하수인 하나를 유폐할 수 있다.', ['unique', 'taunt', 'neutral', 'high-value', 'keystone', 'removal', 'control'], [
    { trigger: 'onPlay', type: 'exile', target: 'chosenEnemyUnit', optionalTarget: true },
  ]),
  unit('neutral-echo-lord', '잔향의 군주 레퀴엠', 8, 5, 6, '유일. 출전: 내 무덤의 하수인 하나를 선택해 손으로 가져올 수 있다.', ['unique', 'neutral', 'high-value', 'keystone', 'graveyard', 'value'], [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'hand', optionalTarget: true },
  ]),
  {
    ...unit('neutral-dawn-pilgrim', '그림달의 여주교', 6, 3, 3, '유일. 출전: 적 하수인 하나를 선택하여 그 하수인으로 변신한다.', ['unique', 'cult', 'high-value', 'transform', 'control'], [
      { trigger: 'onPlay', type: 'transformSelfIntoTarget', target: 'chosenEnemyUnit' },
    ]),
    faction: 'cult',
    tags: ['unique', 'cult', 'high-value', 'transform', 'control'],
  },
  unit('neutral-grand-archivist', '천년서고의 관장', 8, 3, 5, '유일. 도발. 출전: 카드 1장을 뽑는다. 죽음: 카드 1장을 뽑는다.', ['unique', 'taunt', 'neutral', 'high-value', 'keystone', 'draw', 'value'], [
    { trigger: 'onPlay', type: 'draw', amount: 1 },
    { trigger: 'onDeath', type: 'draw', amount: 1 },
  ]),
  equipment('neutral-kingless-crown', '왕 없는 왕관', 5, '유일. 선택한 아군 하수인에게 장착한다. 장착된 하수인은 +3/+3. 장착할 때 그 하수인에게 보호막을 부여한다.', {
    target: 'chosenFriendlyUnit', targetKey: 'host', attack: 3, health: 3,
  }, [
    { trigger: 'onEquip', type: 'grantTag', target: 'equippedHost', tag: 'shield' },
  ], ['unique', 'neutral', 'high-value', 'keystone', 'equipment', 'value']),
  unit('neutral-coalition-commander', '중앙국가연합 사령관', 9, 5, 7, '유일. 출전: 용병 추격자와 연맹 보안관을 하나씩 소환한다.', ['unique', 'neutral', 'high-value', 'keystone', 'summon', 'finisher'], [
    { trigger: 'onPlay', type: 'summon', cardId: 'neutral-pursuer', amount: 1 },
    { trigger: 'onPlay', type: 'summon', cardId: 'neutral-shieldbearer', amount: 1 },
  ]),
  unit('neutral-starsteel-colossus', '현자의 석상', 8, 6, 8, '유일. 도발. 보호막.', ['unique', 'taunt', 'shield', 'neutral', 'high-value', 'keystone', 'finisher', 'defense']),

  // 닐스 보어 탐정사무소 — 단서를 모아 필요한 답을 찾아내는 중립 수사 덱.
  {
    ...spell('neutral-clue-record', '단서 기록', 1, '생성 전용. 중립 카드 3장 중 하나를 발견한다.', [
      { trigger: 'onPlay', type: 'discoverCard', offerCount: 3, prompt: '사건 해결에 쓸 단서를 고르세요.', filter: { faction: 'neutral', collectible: true, excludeTag: 'unique', excludeCardId: 'neutral-clue-record' } },
    ], ['neutral', 'detective', 'clue', 'generated', 'discover', 'set-v056']),
    token: true,
    collectible: false,
  },
  project('neutral-case-board', '사건판 정리', 2, '프로젝트. 착수 후 단서 기록을 3장 사용하면 완료: 덱 또는 무덤에서 닐스 보어를 찾아 손으로 가져오고 단서 기록 1장을 생성한다.', 'clueRecordsUsed', 3, '사용한 단서', [
    { trigger: 'onProjectComplete', type: 'searchCard', cardId: 'neutral-niels-bohr', fromZones: ['deck', 'graveyard'], to: 'hand' },
    { trigger: 'onProjectComplete', type: 'createCard', cardId: 'neutral-clue-record', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['neutral', 'detective', 'clue', 'set-v056']),
  unit('neutral-street-informant', '뒷골목 정보원', 1, 1, 2, '출전: 단서 기록 1장을 손에 생성한다.', ['neutral', 'detective', 'clue', 'engine', 'set-v056'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'neutral-clue-record', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  unit('neutral-private-eye', '마탑 탐정 에이메이', 2, 2, 3, '유일. 출전: 적 하수인이 있다면 단서 기록 1장을 생성한다.', ['unique', 'neutral', 'detective', 'clue', 'tempo', 'set-v056'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'neutral-clue-record', zone: 'hand', side: 'friendly', amount: 1, conditions: [{ type: 'unitCount', side: 'enemy', min: 1 }] },
  ]),
  spell('neutral-witness-interview', '증인 면담', 3, '단서 기록 2장을 손에 생성한다.', [
    { trigger: 'onPlay', type: 'createCard', cardId: 'neutral-clue-record', zone: 'hand', side: 'friendly', amount: 2 },
  ], ['neutral', 'detective', 'clue', 'set-v056']),
  spell('neutral-tail-suspect', '용의자 미행', 3, '선택한 적 하수인에게 2 피해. 그 하수인이 생존했다면 단서 기록 1장을 생성한다.', [
    { trigger: 'onPlay', type: 'damage', target: 'chosenEnemyUnit', targetKey: 'suspectTarget', amount: 2 },
    { trigger: 'onPlay', type: 'createCardIfTargetSurvives', target: 'chosenEnemyUnit', targetKey: 'suspectTarget', cardId: 'neutral-clue-record', zone: 'hand', side: 'friendly', amount: 1 },
  ], ['neutral', 'detective', 'clue', 'removal', 'set-v056']),
  unit('neutral-evidence-locker', '겁에 질린 증인', 3, 2, 5, '도발. 죽음: 단서 기록 1장을 손에 생성한다.', ['taunt', 'neutral', 'detective', 'clue', 'defense', 'set-v056'], [
    { trigger: 'onDeath', type: 'createCard', cardId: 'neutral-clue-record', zone: 'hand', side: 'friendly', amount: 1 },
  ]),
  spell('neutral-scene-reconstruction', '현장 재구성', 3, '내 무덤의 하수인 하나를 손으로 가져온다. 이번 턴에 단서 기록을 사용했다면 그 카드의 다음 사용 비용을 2 감소시킨다.', [
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'hand', nextUseCostReduction: 2, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'clueRecordsThisTurn', min: 1 }] },
    { trigger: 'onPlay', type: 'moveCard', target: 'chosenFriendlyGraveyardUnit', to: 'hand', conditions: [{ type: 'gameStat', side: 'friendly', stat: 'clueRecordsThisTurn', min: 1, not: true }] },
  ], ['neutral', 'detective', 'graveyard', 'cost-reduction', 'set-v056']),
  spell('neutral-survival-101', '전투에서 살아남는 101가지 방법', 2, '아군 하수인 하나를 강화하거나 손으로 피신시킨다.', [
    { trigger: 'onPlay', type: 'chooseOne', choiceId: 'neutral-survival-101', prompt: '닐스의 생존법을 선택하세요.', options: [
      { id: 'stand', label: '버티는 법', description: '선택한 아군 하수인에게 +2/+2.', aiScore: 5.4, effects: [
        { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'survivalTarget', attack: 2, health: 2 },
      ] },
      { id: 'retreat', label: '도망치는 법', description: '선택한 아군 하수인을 손으로 돌리고 다음 사용 비용을 1 감소시킨다.', aiScore: 5.2, effects: [
        { type: 'moveCard', target: 'chosenFriendlyUnit', targetKey: 'survivalTarget', to: 'hand', nextUseCostReduction: 1 },
      ] },
    ] },
  ], ['neutral', 'detective', 'choice', 'utility', 'set-v056']),
  unit('neutral-niels-bohr', '탐정 닐스 보어', 6, 4, 6, '주역. 유일. 도발. 출전: 단서 기록 2장을 손에 생성한다.', ['unique', 'lead', 'taunt', 'neutral', 'detective', 'clue', 'core', 'engine', 'high-value', 'set-v056'], [
    { trigger: 'onPlay', type: 'createCard', cardId: 'neutral-clue-record', zone: 'hand', side: 'friendly', amount: 2 },
  ]),


].filter(card => !new Set(['neutral-purification', 'neutral-reorganize-links', 'neutral-unbinder']).has(card.id));

const copies = (...entries) => entries.map(([cardId, count]) => ({ cardId, count }));

const hero = (id, name, faction, power, maxHealth = 30) => ({
  id, name, faction, maxHealth, power,
});


// 트릭스터 한나 카드군은 파괴된 뒤 무덤이 아닌 유폐 공간으로 이동한다.
for (const card of DEFAULT_CARDS) {
  if (card.type === 'unit' && (card.tags || []).includes('hanna')) {
    card.deathReplacement = 'exile';
    if (!String(card.text || '').includes('파괴되면 유폐된다.')) card.text = `${card.text || ''}${card.text ? ' ' : ''}파괴되면 유폐된다.`;
  }
}

export const DEFAULT_HEROES = [
  hero('hero-pyeonggang', '황녀 평강', 'empire', {
    name: '전열 징집', cost: 2, text: '제국 신병 하나를 소환한다.',
    effects: [{ type: 'summon', cardId: 'emp-recruit', amount: 1 }],
  }),
  hero('hero-emperor', '제국 황제', 'empire', {
    name: '황제의 칙령', cost: 2, text: '선택한 아군 하수인에게 +1/+1.',
    effects: [{ type: 'buff', target: 'chosenFriendlyUnit', attack: 1, health: 1 }],
  }),
  hero('hero-serpentia', '인격신 페름 마지아', 'cult', {
    name: '독혈 채취', cost: 2, text: '상대 영웅에게 1 피해를 주고 내 영웅을 1 회복한다.',
    effects: [
      { type: 'damage', target: 'enemyHero', amount: 1 },
      { type: 'heal', target: 'friendlyHero', amount: 1 },
    ],
  }),
  hero('hero-seria-weaver', '거미모신 세리아', 'cult', {
    name: '실 한 땀', cost: 2, text: '선택한 상처 입은 아군 하수인을 2 봉합한다.',
    effects: [{ type: 'repair', target: 'chosenDamagedFriendlyUnit', amount: 2 }],
  }),
  hero('hero-sigmund', '협회장 지그문트', 'neutral', {
    name: '업무 배정', cost: 2, text: '하나를 선택한다. 1/2 현장 파견 인원 하나를 소환하거나, 선택한 아군 하수인에게 +1/+2를 부여한다.',
    effects: [{ type: 'chooseOne', choiceId: 'hero-sigmund-assignment', prompt: '업무 배정 방식을 선택하세요.', options: [
      { id: 'deploy', label: '현장 배치', description: '1/2 현장 파견 인원 하나를 소환한다.', aiScore: 5.1, effects: [
        { type: 'summon', cardId: 'association-field-staff-token', amount: 1, summonTransform: { baseAttack: 1, baseHealth: 2 } },
      ] },
      { id: 'support', label: '집중 지원', description: '선택한 아군 하수인에게 +1/+2를 부여한다.', aiScore: 5.2, effects: [
        { type: 'buff', target: 'chosenFriendlyUnit', attack: 1, health: 2 },
      ] },
    ] }],
  }),
  hero('hero-arakin', '아라킨 린스테드', 'neutral', {
    name: '실적 압박', cost: 2, text: '카드 1장을 뽑고 내 영웅에게 2 피해를 준다.',
    effects: [
      { type: 'draw', amount: 1 },
      { type: 'damage', target: 'friendlyHero', amount: 2 },
    ],
  }),
  hero('hero-virgil', '버질 니히트', 'tower', {
    name: '관측 기록', cost: 2, text: '내 손에 연구 메모 1장을 생성한다. 이번 턴에 이미 다른 주문을 사용했다면 마나 1을 회복한다.',
    effects: [
      { type: 'createCard', cardId: 'tower-research-note', zone: 'hand', side: 'friendly', amount: 1 },
      { type: 'gainMana', amount: 1, conditions: [{ type: 'gameStat', side: 'friendly', stat: 'spellsThisTurn', min: 1 }] },
    ],
  }),
  hero('hero-huxley', '크롬메이슨 헉슬리', 'principia', {
    name: '구조 보강', cost: 2, text: '선택한 아군 하수인에게 체력 +1을 부여하고 1 봉합한다.',
    effects: [
      { type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'reinforcedUnit', attack: 0, health: 1 },
      { type: 'repair', target: 'chosenFriendlyUnit', targetKey: 'reinforcedUnit', amount: 1 },
    ],
  }),
  hero('hero-aurelio', '기술자 아우렐리오', 'principia', {
    name: '현장 조립', cost: 2, text: '1/1 현장 조립 보조기 하나를 소환한다.',
    conditions: [{ type: 'unitCount', side: 'friendly', min: 5, not: true }],
    effects: [{ type: 'summon', cardId: 'principia-field-helper', amount: 1 }],
  }),
  hero('hero-moses', '모제스 아인슈타인', 'tower', {
    name: '마력 방출', cost: 2, text: '선택한 적 하수인에게 1 피해.',
    effects: [{ type: 'damage', target: 'chosenEnemyUnit', amount: 1 }],
  }),
];

export const DEFAULT_DECKS = [
  {
    id: 'deck-empire',
    name: '황녀 평강: 철벽 전열',
    faction: 'empire',
    heroId: 'hero-pyeonggang',
    archetypeTags: ['제국', '전열', '친위대'],
    cards: copies(
      ['emp-recruit',2], ['emp-formation-trainee',2], ['emp-guard',2], ['emp-smith',2], ['emp-rider',2], ['emp-standard',2],
      ['emp-general',2], ['emp-pyeonggang',1], ['emp-blade',2], ['emp-command',2], ['emp-volley',2],
      ['emp-royal-summons',1], ['emp-princess-escort',2], ['emp-guard-rotation',2], ['neutral-rift',1],
      ['emp-armorer',1], ['emp-jiha-general',1], ['neutral-coalition-commander',1]
    ),
  },
  {
    id: 'deck-suwume',
    name: '세르펜티아: 극소신의 폭독',
    faction: 'cult',
    heroId: 'hero-serpentia',
    archetypeTags: ['세르펜티아', '스우메', '중독', '폭독'],
    cards: copies(
      ['suwume-larva',2], ['suwume-viper',2], ['suwume-inoculator',2], ['suwume-alchemist',2], ['suwume-venom-bramble',2],
      ['suwume-blightguard',1], ['suwume-plaguecaller',2], ['suwume-serpentia',1], ['suwume-god',1], ['suwume-explosive-hunter',2],
      ['suwume-drop',2], ['suwume-spread',2], ['suwume-burst',2], ['suwume-divine-revelation',1], ['suwume-apostle-omen',1],
      ['neutral-warden',2], ['suwume-plague-matriarch',1], ['suwume-venom-reflux',1], ['suwume-great-cycle',1]
    ),
  },
  {
    id: 'deck-seria',
    name: '거미모신 세리아: 거미 직조',
    faction: 'cult',
    heroId: 'hero-seria-weaver',
    archetypeTags: ['세리아', '연결', '봉합'],
    cards: copies(
      ['seria-threadling',2], ['seria-knotclaw-spiderling',2], ['seria-stitcher',2], ['seria-broodkeeper',2], ['seria-duelist',2], ['seria-silk-bastion',2],
      ['seria-matron',2], ['seria-cocoon-sentinel',2], ['seria-goddess',1], ['seria-duel-web',2], ['seria-mending',2],
      ['seria-unravel',1], ['seria-mother-thread',2], ['seria-mother-hatching',1], ['neutral-rift',1],
      ['neutral-revival',2], ['seria-grand-weaving',1], ['seria-funeral-cocoon',1]
    ),
  },
  {
    id: 'deck-association',
    name: '협회장 지그문트: 협회 입회',
    faction: 'neutral',
    heroId: 'hero-sigmund',
    archetypeTags: ['협회', '입회'],
    cards: copies(
      ['association-apprentice',2], ['association-clerk',2], ['association-examiner',2], ['association-initiate',2], ['association-field-agent',2],
      ['association-specialist',2], ['association-veteran',2], ['association-sigmund',1], ['association-arakin',1], ['association-rapid-dispatch',1],
      ['association-training',2], ['association-field-order',2], ['association-report',1], ['association-executive-call',1], ['association-chairman-call',1],
      ['association-sanction',1], ['association-review-chief',1], ['association-emergency-call',1], ['neutral-warden',1], ['association-lifetime-member',1],
      ['association-audit-notice',1]
    ),
  },
  {
    id: 'deck-tower',
    name: '버질 니히트: 마도 연구',
    faction: 'tower',
    heroId: 'hero-virgil',
    archetypeTags: ['마탑', '연구', '주문'],
    cards: copies(
      ['tower-apprentice',2], ['tower-assistant',2], ['tower-warder',2], ['tower-theorist',2], ['tower-safety-officer',2],
      ['tower-virgil',1], ['tower-measuring-golem',2], ['tower-miriam',1], ['tower-archive-golem',1], ['tower-moses',1],
      ['tower-spark',2], ['tower-analysis',2], ['tower-variable-adjustment',1], ['tower-moses-call',1], ['tower-catalyst-stone',1],
      ['tower-virgil-call',1], ['tower-backflow',2], ['neutral-rift',1], ['tower-perpetual-engine',1], ['tower-overload-release',2]
    ),
  },
  {
    id: 'deck-bloodline',
    name: '나탈리아 카스투노바: 검은 장미',
    faction: 'tower',
    heroId: 'hero-moses',
    archetypeTags: ['혈족', '나탈리아', '혈월', '흡혈'],
    cards: copies(
      ['bloodline-succession-rite',1], ['bloodline-house-servant',1], ['bloodline-rose-page',2], ['bloodline-invitation',1],
      ['bloodline-blood-oath',2], ['bloodline-herald',2], ['bloodline-physician',2], ['bloodline-night-stalker',2],
      ['bloodline-rose-guard',2], ['bloodline-blood-levy',2], ['bloodline-crimson-rite',2], ['bloodline-tax-collector',2],
      ['bloodline-night-heir',2], ['bloodline-coffin-keeper',1], ['bloodline-natalia',1], ['bloodline-bloodmoon-executor',1],
      ['bloodline-night-banquet',1], ['bloodline-return',1], ['bloodline-grand-duke',1], ['bloodline-blood-eclipse',1]
    ),
  },

  {
    id: 'deck-empire-arsenal',
    name: '제국 황제: 무장 돌격',
    faction: 'empire',
    heroId: 'hero-emperor',
    archetypeTags: ['제국', '장비', '돌격'],
    cards: copies(
      ['emp-arms-bearer',2], ['emp-guard',2], ['emp-smith',2], ['emp-rider',2], ['emp-supply-quartermaster',2], ['emp-standard',2],
      ['emp-armorer',2], ['emp-general',2], ['emp-pyeonggang',1], ['emp-cheonha-general',1], ['emp-jiha-general',1],
      ['emp-blade',2], ['neutral-balanced-blade',2], ['emp-arsenal-ledger',1], ['emp-command',1],
      ['emp-final-march',1], ['emp-royal-summons',1], ['neutral-rift',1], ['neutral-kingless-crown',1], ['emp-emperor-incarnate',1]
    ),
  },
  {
    id: 'deck-seria-duel',
    name: '거미모신 세리아: 결투 포획',
    faction: 'cult',
    heroId: 'hero-seria-weaver',
    archetypeTags: ['세리아', '결투', '연결'],
    cards: copies(
      ['seria-threadling',2], ['seria-knotclaw-spiderling',2], ['seria-stitcher',1], ['seria-cross-stitcher',1], ['seria-knot-hunter',2], ['seria-duelist',2],
      ['seria-silk-bastion',2], ['seria-matron',2], ['seria-cocoon-sentinel',1], ['seria-funeral-cocoon',1], ['seria-goddess',1],
      ['seria-broodkeeper',2], ['seria-duel-web',2], ['seria-hunting-thread',2], ['seria-mending',2], ['seria-mother-thread',2],
      ['seria-mother-hatching',1], ['neutral-revival',1], ['seria-ancient-cocoon',1]
    ),
  },
  {
    id: 'deck-association-audit',
    name: '아라킨 린스테드: 협회 감사',
    faction: 'neutral',
    heroId: 'hero-arakin',
    archetypeTags: ['협회', '감사', '제어'],
    cards: copies(
      ['association-apprentice',2], ['association-clerk',2], ['association-enforcement-officer',2], ['association-rapid-dispatch',2], ['association-veteran',2],
      ['association-sigmund',1], ['association-arakin',1], ['association-task-supervisor',2], ['neutral-warden',2], ['neutral-archivist',2],
      ['association-examiner',1], ['association-field-order',2], ['association-report',1], ['association-sanction',2], ['association-executive-call',1],
      ['association-arakin-call',1], ['association-audit-notice',2], ['neutral-rift',1], ['association-lifetime-member',1]
    ),
  },
  {
    id: 'deck-tower-ward',
    name: '모제스 아인슈타인: 금단 결사',
    faction: 'tower',
    heroId: 'hero-moses',
    archetypeTags: ['모험시대', '비밀결사', '금단마도'],
    cards: copies(
      ['tower-apprentice',1], ['tower-assistant',2], ['tower-warder',2], ['tower-theorist',2], ['tower-resonance-researcher',2],
      ['tower-bloom-observer',2], ['tower-measuring-golem',1], ['tower-layered-barrier-golem',2], ['tower-virgil',1], ['tower-miriam',1],
      ['tower-archive-golem',1], ['tower-moses',1], ['tower-miriam-call',2], ['tower-spark',2], ['tower-ward',2],
      ['tower-overload-release',1], ['tower-catalyst-stone',1], ['tower-forbidden-black-flame',2], ['tower-forbidden-opening',1], ['tower-abyss-project',1]
    ),
  },

  {
    id: 'deck-principia-engineers',
    name: '프린키피아 수석기술자: 기술 진보',
    faction: 'principia',
    heroId: 'hero-huxley',
    archetypeTags: ['프린키피아', '기술자', '기계'],
    difficulty: '보통',
    playstyle: '시제품으로 기술 단계를 높이고 완성 보상으로 후반 전장을 장악합니다.',
    cards: copies(
      ['principia-prototype-drone',2], ['principia-calibration',2], ['principia-prototype-turret',2], ['principia-field-test',2],
      ['principia-chief-blueprint',2], ['principia-modular-frame',2], ['principia-repair-engineer',2], ['principia-assembly-line',2],
      ['principia-precision-walker',2], ['principia-recovery-hauler',2], ['principia-accelerator-cannon',2], ['principia-mass-production',2],
      ['principia-self-improving-golem',2], ['principia-completion-process',2], ['principia-chief-engineer',1], ['principia-apex-colossus',1]
    ),
  },
  {
    id: 'deck-principia-automata',
    name: '자동인형 공장장: 인형 생산',
    faction: 'principia',
    heroId: 'hero-aurelio',
    archetypeTags: ['프린키피아', '자동인형', '부품'],
    difficulty: '쉬움',
    playstyle: '저비용 자동인형을 연속 생산하고 부품으로 전장을 강화합니다.',
    cards: copies(
      ['principia-line-apprentice',2], ['principia-salvage-bot',2], ['principia-automaton-assembler',2], ['principia-parts-cache',2],
      ['principia-production-supervisor',2], ['principia-assembly-shift',2], ['principia-scrap-hauler',2], ['principia-mass-automata',2],
      ['principia-factory-director',1], ['principia-prototype-drone',2], ['principia-modular-frame',2], ['principia-assembly-line',2],
      ['principia-precision-walker',2], ['neutral-salvage-merchant',2], ['principia-mass-production',2],
      ['principia-field-test',1]
    ),
  },
  {
    id: 'deck-principia-engineer-heart',
    name: '엔지니어 하트: 여섯 별의 무대',
    faction: 'principia',
    heroId: 'hero-huxley',
    archetypeTags: ['프린키피아', '엔지니어 하트', '위치'],
    difficulty: '어려움',
    playstyle: '여섯 멤버를 각자의 전용 칸에 배치하고, 헉슬리의 보강과 기술 단계 주문으로 포메이션을 지킨 뒤 합주 효과로 마무리합니다.',
    cards: copies(
      ['principia-engineer-heart-stage',1],
      ['principia-engineer-heart-neon',2], ['principia-engineer-heart-spark',2], ['principia-engineer-heart-anchor',2],
      ['principia-engineer-heart-beat',2], ['principia-engineer-heart-code',2], ['principia-engineer-heart-rose',2],
      ['principia-engineer-heart-busking',2], ['principia-engineer-heart-reunion',2], ['principia-engineer-heart-jacket',2],
      ['principia-engineer-heart-one-heart',2], ['principia-engineer-heart-roar',2],
      ['principia-calibration',2], ['principia-field-test',2], ['principia-accelerator-cannon',2], ['principia-engineer-heart-united-star',1]
    ),
  },
  {
    id: 'deck-empire-martial',
    name: '제국 무인회 교두: 무인 연격',
    faction: 'empire',
    heroId: 'hero-emperor',
    archetypeTags: ['제국', '무인', '연계'],
    difficulty: '어려움',
    playstyle: '먼저 공격한 뒤 연계 보상을 활성화하고 태세 전환으로 유리한 전투를 만듭니다.',
    cards: copies(
      ['emp-martial-disciple',2], ['emp-following-disciple',2], ['emp-needle-adept',2], ['emp-iron-body-practitioner',2], ['emp-flowing-step-swordswoman',2],
      ['emp-incheok-fist',2], ['emp-stance-transition',2], ['emp-bishin-master',2], ['emp-watermoon-swordmaster',2],
      ['emp-martial-instructor',2], ['emp-grand-tournament',2], ['emp-rider',2], ['emp-general',1],
      ['emp-command',1], ['emp-final-march',1], ['neutral-martial-scribe',2], ['emp-pyeonggang',1]
    ),
  },

  {
    id: 'deck-krapadila',
    name: '용신 크라파딜라: 잿더미의 성찬',
    faction: 'cult',
    heroId: 'hero-serpentia',
    archetypeTags: ['교단', '크라파딜라', '꺼지지 않는 불꽃'],
    difficulty: '보통',
    playstyle: '불씨를 축적해 화로 개방으로 단일 대상을 태우고, 크라파딜라와 아브라함으로 후반 전장을 뒤집습니다.',
    cards: copies(
      ['krapadila-eternal-brazier',1], ['krapadila-ember-acolyte',2], ['krapadila-ash-keeper',2], ['krapadila-kindling',2],
      ['krapadila-rekindle',2], ['krapadila-dragon-revelation',2], ['krapadila-open-brazier',1], ['krapadila-ash-womb',1],
      ['krapadila-flame-bearer',2], ['krapadila-scale-priest',2], ['krapadila-wildfire',2], ['krapadila-flame-eater',2],
      ['krapadila-high-priest',1], ['krapadila-dragon-god',1], ['krapadila-cardinal-abraham',1],
      ['neutral-warden',2], ['neutral-rupture',2], ['neutral-insight',1], ['neutral-field-mender',1]
    ),
  },
  {
    id: 'deck-hanna-exile',
    name: '트릭스터 한나: 유폐극',
    faction: 'tower',
    heroId: 'hero-virgil',
    archetypeTags: ['마탑', '트릭스터 한나', '유폐'],
    difficulty: '어려움',
    playstyle: '무대 뒤의 비밀 축제로 한나를 확보합니다. 강화된 하수인으로 빈 전장을 압박하고, 유폐 공간에서 반복 등장하며 방어진을 계속 무너뜨립니다.',
    cards: copies(
      ['hanna-backstage-prison',1], ['hanna-backstage-double',2], ['hanna-backstage-runner',2], ['hanna-lockpick-familiar',2], ['hanna-stage-door',2],
      ['hanna-false-bottom',2], ['hanna-prison-merchant',2], ['hanna-vanishing-trick',2], ['hanna-empty-cell-warden',2],
      ['hanna-cell-exchange',2], ['hanna-grand-disappearance',2], ['hanna-trickster',1],
      ['hanna-backstage-scout',2], ['hanna-doomed-standin',2], ['hanna-cell-magician',2], ['neutral-warden',2]
    ),
  },

  {
    id: 'deck-haran-duel',
    name: '검객 하란: 승부행',
    faction: 'empire',
    heroId: 'hero-pyeonggang',
    archetypeTags: ['제국', '검객 하란', '일기토'],
    difficulty: '어려움',
    playstyle: '외길의 결투자들을 한 장씩 전개하며 장비와 일기토 보상으로 교환합니다. 지옥도를 착수했다면 전장을 비운 뒤 하란을 불러 붉은 꽃밭까지 이어지는 결전 경로를 선택할 수 있습니다.',
    cards: copies(
      ['emp-haran-hellscape',1], ['emp-haran-victory-road',2],
      ['emp-haran-page',2], ['emp-haran-escort',2], ['emp-haran-retainer',2], ['emp-haran',1],
      ['emp-sheathed-momentum',2], ['emp-single-stroke-challenge',2], ['emp-moonlit-final-duel',2], ['emp-blade',2],
      ['neutral-rupture',2], ['neutral-salvage',2], ['neutral-tactical-pivot',2], ['neutral-insight',2],
      ['emp-volley',2], ['neutral-first-aid',2]
    ),
  },
  {
    id: 'deck-principia-siege',
    name: '프린키피아 공성거신: 중장 공성',
    faction: 'principia',
    heroId: 'hero-huxley',
    archetypeTags: ['프린키피아', '중장기계', '수복'],
    difficulty: '보통',
    playstyle: '도발 기계로 피해를 받아낸 뒤 반복 수복으로 공성 계획을 완성하고 거신으로 전장을 밀어냅니다.',
    cards: copies(
      ['principia-siege-operation',1], ['principia-advance-armor-carrier',2], ['principia-armored-riveter',2], ['principia-boiler-golem',2], ['principia-field-welder',2],
      ['principia-heavy-plating',2], ['principia-overpressure-shot',2], ['principia-siege-walker',2], ['principia-heavy-recovery',2],
      ['principia-siege-colossus',1], ['principia-repair-engineer',2], ['principia-modular-frame',2], ['principia-recovery-hauler',2],
      ['principia-precision-walker',2], ['principia-self-improving-golem',2], ['principia-accelerator-cannon',2]
    ),
  },
  {
    id: 'deck-niels-detective',
    name: '닐스 보어: 단서 추적',
    faction: 'neutral',
    heroId: 'hero-arakin',
    archetypeTags: ['중립', '닐스 보어', '탐정', '단서'],
    difficulty: '어려움',
    playstyle: '드로우와 발견으로 단서를 축적하고 상황에 맞는 중립 카드를 찾아 장기 수사를 승리로 연결합니다.',
    cards: copies(
      ['neutral-case-board',1], ['neutral-street-informant',2], ['neutral-private-eye',1], ['neutral-witness-interview',2],
      ['neutral-tail-suspect',2], ['neutral-evidence-locker',2], ['neutral-scene-reconstruction',2], ['neutral-survival-101',2],
      ['neutral-niels-bohr',1], ['association-apprentice',2], ['association-clerk',2], ['association-enforcement-officer',2],
      ['neutral-pursuer',2], ['neutral-battlemage',2], ['neutral-warden',2], ['neutral-suppression-wave',1],
      ['neutral-rift',1], ['neutral-grey-arbiter',1]
    ),
  },

  {
    id: 'hellfire-hanna',
    name: '트릭스터 한나: 환락의 윤회',
    faction: 'tower',
    heroId: 'hero-virgil',
    archetypeTags: ['지옥불', '마탑', '트릭스터 한나', '유폐', '혈족', '템포'],
    difficulty: '지옥불',
    playstyle: '유폐와 재등장으로 상대 전장을 비우고, 저비용 혈족과 회복·흡혈 전투원으로 그 틈을 압박하는 템포 덱입니다.',
    systemOpponent: true,
    hellfireOpponent: true,
    cards: copies(
      ['hanna-backstage-prison',1], ['hanna-backstage-double',2], ['hanna-backstage-runner',2], ['hanna-lockpick-familiar',2],
      ['hanna-stage-door',2], ['hanna-prison-merchant',2], ['hanna-vanishing-trick',2], ['hanna-empty-cell-warden',2],
      ['hanna-cell-exchange',1], ['hanna-doomed-standin',2], ['hanna-cell-magician',1], ['hanna-grand-disappearance',1], ['hanna-trickster',1],
      ['bloodline-rose-page',2], ['bloodline-physician',2], ['bloodline-night-stalker',2], ['bloodline-rose-guard',2],
      ['bloodline-bloodmoon-executor',1]
    ),
  },
  {
    id: 'hellfire-engineer-heart',
    name: '엔지니어 하트: 일곱 번째 별',
    faction: 'principia',
    heroId: 'hero-huxley',
    archetypeTags: ['지옥불', '프린키피아', '엔지니어 하트', '선교사 조슈아', '위치'],
    difficulty: '지옥불',
    playstyle: '메인 스테이지와 하나된 별을 모두 직접 편입하고, 여섯 멤버의 정위치 편성에 조슈아의 좌우 축복을 더해 완성된 포메이션으로 밀어붙이는 지옥불 전용 덱입니다.',
    systemOpponent: true,
    hellfireOpponent: true,
    cards: copies(
      ['principia-engineer-heart-stage',1], ['principia-engineer-heart-united-star',1], ['principia-missionary-joshua',1],
      ['principia-engineer-heart-neon',2], ['principia-engineer-heart-spark',2], ['principia-engineer-heart-anchor',2],
      ['principia-engineer-heart-beat',2], ['principia-engineer-heart-code',2], ['principia-engineer-heart-rose',2],
      ['principia-engineer-heart-busking',2], ['principia-engineer-heart-jacket',2], ['principia-engineer-heart-reunion',1],
      ['principia-engineer-heart-one-heart',1], ['principia-engineer-heart-roar',1], ['principia-calibration',2],
      ['principia-field-test',2], ['principia-accelerator-cannon',2], ['principia-modular-frame',2]
    ),
  },
  {
    id: 'hellfire-abraham',
    name: '추기경 아브라함: 잿더미의 용신',
    faction: 'cult',
    heroId: 'hero-seria-weaver',
    heroPresentation: {
      name: '추기경 아브라함',
      portraitUrl: 'assets/heroes/hero-abraham.webp',
      portraitCrop: { x: 0.562, y: 0, zoom: 1 },
    },
    archetypeTags: ['지옥불', '교단', '크라파딜라', '아브라함'],
    difficulty: '지옥불',
    playstyle: '불씨를 낭비하지 않고 축적해 화로 개방의 치명타를 준비하고, 크라파딜라와 아브라함으로 전장을 뒤집는 지옥불 전용 덱입니다.',
    systemOpponent: true,
    hellfireOpponent: true,
    cards: copies(
      ['krapadila-eternal-brazier',1], ['krapadila-ember-acolyte',2], ['krapadila-ash-keeper',2], ['krapadila-kindling',2],
      ['krapadila-rekindle',2], ['krapadila-dragon-revelation',2], ['krapadila-open-brazier',2], ['krapadila-ash-womb',1],
      ['krapadila-flame-bearer',2], ['krapadila-scale-priest',2], ['krapadila-wildfire',2], ['krapadila-flame-eater',1],
      ['krapadila-high-priest',1], ['krapadila-dragon-god',1], ['krapadila-cardinal-abraham',1],
      ['neutral-insight',2], ['neutral-warden',2], ['neutral-suppression-wave',1], ['neutral-rupture',1]
    ),
  },
];


export const OFFICIAL_DECK_LEGACY_NAMES = Object.freeze({
  'deck-empire': Object.freeze(['제국 전열', '철벽 전열']),
  'deck-suwume': Object.freeze(['극소신의 숭배자들', '극소신', '폭독 사냥단', '폭독 사냥']),
  'deck-seria': Object.freeze(['거미모신의 직조망', '거미 직조']),
  'deck-association': Object.freeze(['협회 입회단', '협회 입회']),
  'deck-tower': Object.freeze(['마탑 연구단', '마도 연구']),
  'deck-bloodline': Object.freeze(['검은 장미의 혈족', '검은 장미', '혈월 사냥대', '혈월 사냥']),
  'deck-empire-arsenal': Object.freeze(['제국 무장 돌격대', '무장 돌격']),
  'deck-seria-duel': Object.freeze(['결투 포획망', '결투 포획']),
  'deck-association-audit': Object.freeze(['협회 감사국', '협회 감사']),
  'deck-tower-ward': Object.freeze(['비밀결사', '금단 결사']),
  'deck-principia-engineers': Object.freeze(['프린키피아 기술자', '기술 진보']),
  'deck-principia-automata': Object.freeze(['자동인형 생산소', '인형 생산']),
  'deck-principia-engineer-heart': Object.freeze(['엔지니어 하트', '여섯 별의 무대']),
  'deck-empire-martial': Object.freeze(['제국 무인회', '무인 연격']),
  'deck-krapadila': Object.freeze(['크라파딜라 용신교단', '크라파딜라', '용신 공양']),
  'deck-hanna-exile': Object.freeze(['트릭스터 한나의 유폐극', '트릭스터 한나 유폐극', '유폐극']),
  'deck-haran-duel': Object.freeze(['검객 하란의 승부행', '검객 하란 승부행', '승부행']),
  'deck-principia-siege': Object.freeze(['프린키피아 중장기계 공성단', '중장 공성']),
  'deck-niels-detective': Object.freeze(['닐스 보어 탐정사무소', '닐스 보어', '단서 추적']),
});

const RETIRED_OFFICIAL_DECK_IDS = new Set([
  'deck-association',
  'deck-tower',
  'deck-seria-duel',
  'deck-association-audit',
  'deck-principia-siege',
  'deck-niels-detective',
]);

const STARTER_RECOMMENDED_DECK_IDS = new Set([
  'deck-empire',
  'deck-tower-ward',
  'deck-suwume',
  'deck-principia-engineers',
]);

const HIDDEN_AI_OPPONENT_DECK_IDS = new Set([
  'deck-seria',
]);

const OFFICIAL_DECK_GUIDES = {
  'deck-empire': { difficulty: '쉬움', playstyle: '친위대와 광역 강화로 안정적인 전장을 만듭니다.' },
  'deck-empire-arsenal': { difficulty: '보통', playstyle: '장비와 군수관을 연계해 공격력을 빠르게 누적합니다.' },
  'deck-empire-martial': { difficulty: '어려움', playstyle: '먼저 공격한 뒤 연계 보상을 활성화하고 태세 전환으로 유리한 전투를 만듭니다.' },
  'deck-krapadila': { difficulty: '보통', playstyle: '불씨를 반복 점화하거나 손에 모아 화로 개방으로 한꺼번에 폭발시키고 용신의 재림으로 마무리합니다.' },
  'deck-hanna-exile': { difficulty: '어려움', playstyle: '임시 유폐로 방어진을 반복해서 비우고, 한나를 다시 등장시키며 템포 우위를 이어 갑니다.' },
  'deck-suwume': { difficulty: '보통', playstyle: '세르펜티아로 중독을 퍼뜨리고 스우메와 폭독으로 누적 피해를 폭발시킵니다.' },
  'deck-seria': { difficulty: '어려움', playstyle: '아군 연결과 봉합으로 피해를 분산하고 전장을 유지합니다.' },
  'deck-seria-duel': { difficulty: '어려움', playstyle: '적과의 연결을 이용해 공격 대상을 강제하고 유리한 교환을 반복합니다.' },
  'deck-association': { difficulty: '보통', playstyle: '협회 카드 사용 기록을 쌓아 입회 조건 하수인을 전개합니다.' },
  'deck-association-audit': { difficulty: '어려움', playstyle: '드로우와 제거를 반복하며 감사 조건을 완성하는 제어 덱입니다.' },
  'deck-tower': { difficulty: '어려움', playstyle: '저비용 주문을 사용해 연구 조건과 생성 카드 보상을 활성화합니다.' },
  'deck-tower-ward': { difficulty: '보통', playstyle: '주문을 거듭 사용해 금단마도를 활성화하고 소환수와 고비용 카드로 전장을 장악합니다.' },
  'deck-bloodline': { difficulty: '어려움', playstyle: '초반에는 영웅 생명력을 지불해 강한 전장을 만들고, 흡혈로 되찾은 생명력을 후반 보상과 나탈리아의 반복 귀환으로 전환합니다.' },
  'deck-principia-engineers': { difficulty: '보통', playstyle: '시제품으로 기술 단계를 높이고 완성 보상으로 후반 전장을 장악합니다.' },
  'deck-principia-automata': { difficulty: '쉬움', playstyle: '저비용 자동인형을 연속 생산하고 부품으로 전장을 강화합니다.' },
  'deck-principia-engineer-heart': { difficulty: '어려움', playstyle: '여섯 멤버를 각자의 전용 칸에 배치하고 기술 단계와 합주 주문으로 포메이션을 완성합니다.' },
  'deck-haran-duel': { difficulty: '어려움', playstyle: '기존 고독·일기토 하수인을 한 장씩 운용하고, 지옥도는 하란과 붉은 꽃밭으로 이어지는 선택형 결전 경로로 사용합니다.' },
  'deck-principia-siege': { difficulty: '보통', playstyle: '중장기계가 피해를 받아낸 뒤 반복 수복과 공성 병기로 전장을 장악합니다.' },
  'deck-niels-detective': { difficulty: '어려움', playstyle: '카드를 뽑고 단서를 발견해 상황에 맞는 중립 해답을 찾아냅니다.' },
};

const OFFICIAL_PROJECT_SLOTS = {
  'deck-empire': ['emp-recruit', 'emp-continental-campaign'],
  'deck-empire-arsenal': ['neutral-balanced-blade', 'emp-continental-campaign'],
  'deck-suwume': ['suwume-viper', 'suwume-toxic-ecosystem'],
  'deck-seria': ['neutral-revival', 'seria-grand-web-project'],
  'deck-seria-duel': ['neutral-warden', 'seria-grand-web-project'],
  'deck-association': ['association-training', 'association-general-assembly-project'],
  'deck-tower': ['tower-safety-officer', 'tower-grand-thesis'],
  'deck-bloodline': [null, null],
  'deck-principia-engineers': ['principia-chief-blueprint', 'principia-master-plan'],
  'deck-principia-automata': ['principia-field-test', 'principia-automaton-plan'],
  'deck-empire-martial': ['neutral-warden', 'emp-continental-campaign'],
};

for (const deck of DEFAULT_DECKS) {
  if (deck.systemOpponent === true) {
    deck.official = false;
    deck.starterRecommended = false;
    deck.aiOpponent = false;
    continue;
  }
  deck.official = true;
  deck.retiredOfficial = RETIRED_OFFICIAL_DECK_IDS.has(deck.id);
  deck.starterRecommended = !deck.retiredOfficial && STARTER_RECOMMENDED_DECK_IDS.has(deck.id);
  deck.aiOpponent = !deck.retiredOfficial && !HIDDEN_AI_OPPONENT_DECK_IDS.has(deck.id);
  Object.assign(deck, OFFICIAL_DECK_GUIDES[deck.id] || {});
  const [removeId, projectId] = OFFICIAL_PROJECT_SLOTS[deck.id] || [];
  if (!removeId || !projectId || deck.cards.some(row => row.cardId === projectId)) continue;
  const row = deck.cards.find(entry => entry.cardId === removeId && entry.count > 0);
  if (!row) continue;
  row.count -= 1;
  if (row.count <= 0) deck.cards = deck.cards.filter(entry => entry !== row);
  deck.cards.push({ cardId: projectId, count: 1 });
}


for (const card of DEFAULT_CARDS) {
  card.text = normalizePlayerFacingText(card.text, { cardId: card.id, cardText: true });
  normalizeDisplayNode(card.effects);
  normalizeDisplayNode(card.project);
  normalizeDisplayNode(card.equip);
  if (card.collectible === false && !(card.tags || []).includes('generated')) card.tags = [...(card.tags || []), 'generated'];
}
for (const heroDefinition of DEFAULT_HEROES) {
  if (heroDefinition?.power) {
    heroDefinition.power.text = normalizePlayerFacingText(heroDefinition.power.text);
    normalizeDisplayNode(heroDefinition.power.effects);
  }
}
const FINAL_DECK_PLAYSTYLES = Object.freeze({
  'deck-empire': '친위대와 광역 강화로 안정적인 전장을 만듭니다.',
  'deck-suwume': '중독을 누적한 뒤 스우메와 폭독으로 큰 피해를 냅니다.',
  'deck-seria': '연결과 봉합으로 피해를 나누며 전장을 유지합니다.',
  'deck-association': '협회 카드를 사용해 입회 조건을 차례로 달성합니다.',
  'deck-tower': '저비용 주문을 사용해 연구 보상과 생성 카드를 얻습니다.',
  'deck-bloodline': '생명력을 지불해 전장을 잡고 흡혈과 반복 귀환으로 버팁니다.',
  'deck-empire-arsenal': '장비와 군수관을 연계해 공격력을 빠르게 높입니다.',
  'deck-seria-duel': '적과 연결해 공격 대상을 제한하고 유리한 교환을 만듭니다.',
  'deck-association-audit': '카드를 뽑고 적을 제거하며 감사 조건을 완성합니다.',
  'deck-tower-ward': '주문을 거듭 사용해 금단마도와 고비용 카드를 준비합니다.',
  'deck-principia-engineers': '시제품으로 기술 단계를 올리고 완성 보상으로 승부합니다.',
  'deck-principia-automata': '자동인형을 연속 생산하고 부품으로 전장을 강화합니다.',
  'deck-principia-engineer-heart': '여섯 멤버를 전용 칸에 배치해 완성된 진형을 만듭니다.',
  'deck-empire-martial': '먼저 공격해 연계 보상을 얻고 태세 전환으로 교환합니다.',
  'deck-krapadila': '불씨를 모아 화로를 열고 용신의 재림으로 마무리합니다.',
  'deck-hanna-exile': '적을 임시 유폐하고 한나를 반복 등장시켜 전장을 비웁니다.',
  'deck-haran-duel': '하수인을 하나만 유지하며 하란의 결전을 준비합니다.',
  'deck-principia-siege': '중장기계가 피해를 버틴 뒤 수복과 공성 병기로 압박합니다.',
  'deck-niels-detective': '단서를 발견해 상황에 맞는 중립 카드를 찾아냅니다.',
  'hellfire-hanna': '유폐로 전장을 비운 뒤 혈족의 회복과 흡혈로 템포를 이어갑니다.',
  'hellfire-engineer-heart': '정위치 편성과 조슈아의 위치 효과로 진형을 완성합니다.',
  'hellfire-abraham': '불씨를 모아 화로를 열고 두 주역으로 전장을 뒤집습니다.',
});
for (const deck of DEFAULT_DECKS) {
  deck.playstyle = FINAL_DECK_PLAYSTYLES[deck.id] || normalizePlayerFacingText(deck.playstyle);
  if (Array.isArray(deck.archetypeTags)) deck.archetypeTags = deck.archetypeTags.map(tag => normalizePlayerFacingText(tag));
}

applyArtManifest({ cards: DEFAULT_CARDS, heroes: DEFAULT_HEROES });
applyHeroDialogueManifest({ heroes: DEFAULT_HEROES });

export const DEFAULT_DATA = {
  version: 123,
  engineRulesVersion: 44,
  settings: {
    boardSlots: 6,
    minDeckSize: 30,
    maxDeckSize: 30,
    maxCopies: 2,
    uniqueCopies: 1,
    // 구형 저장 데이터 호환용 필드. 현재 덱 편성 제한에는 사용하지 않는다.
    maxKeystoneCards: 1,
    maxLeadCards: 3,
    maxLinksPerUnit: 2,
    maxEquipmentPerUnit: 1,
    allowExileRecovery: false,
    maxEventsPerAction: 500,
    turnTimeSeconds: 75,
    maxMatchTurns: 240,
    secondPlayerBonus: 'manaToken',
    presentationDelays: {
      turn: 820,
      card: 740,
      effect: 320,
      damage: 700,
      attack: 1020,
      death: 880,
      aiThink: 600,
      aiStep: 390,
    },
  },
  cards: DEFAULT_CARDS,
  heroes: DEFAULT_HEROES,
  decks: DEFAULT_DECKS,
};
