export const SUPPORTED_ZONES = new Set(['deck', 'hand', 'graveyard', 'exile', 'board']);

export const SUPPORTED_EFFECT_TYPES = new Set([
  'damage',
  'damageFromStatus',
  'consumeHandCardsForDamage',
  'consumeHandFuelForDamage',
  'consumeHandCard',
  'consumeSourceCard',
  'transformZoneCards',
  'transformSelfIntoTarget',
  'heal',
  'draw',
  'reduceRandomHandCost',
  'searchCard',
  'gainMana',
  'buff',
  'grantTag',
  'createCardIfTargetSurvives',
  'applyStatus',
  'removeStatus',
  'removeNegativeStatuses',
  'consumeStatus',
  'extendStatus',
  'setStatusStacks',
  'summon',
  'exile',
  'moveCard',
  'createCard',
  'destroyEquipment',
  'sacrificeUnit',
  'connect',
  'disconnect',
  'repair',
  'chooseOne',
  'randomEffect',
  'discoverCard',
  'branchByTargetKind',
  'absorbFriendlyUnits',
  'drawToHandLimit',
  'revealEnemyHand',
  'directionalBlessing',
  'engineerHeartUnitedStar',
  'engineerHeartCodeCycle',
  'reviveEngineerHearts',
  'buffAllByEngineerHeartCount',
  'temporaryExileFacingEngineerHearts',
]);

export const SUPPORTED_TARGET_SELECTORS = new Set([
  'self',
  'selfCard',
  'eventSource',
  'eventSourceUnit',
  'eventTarget',
  'deathSourceUnit',
  'friendlyHero',
  'damagedFriendlyHero',
  'enemyHero',
  'allFriendlyUnits',
  'allOtherFriendlyUnits',
  'allEnemyUnits',
  'randomEnemyUnit',
  'randomEnemy',
  'chosenFriendlyUnit',
  'chosenOtherFriendlyUnit',
  'chosenPoisonedFriendlyUnit',
  'chosenAfflictedFriendlyUnit',
  'chosenRecoverableFriendlyUnit',
  'chosenEnemyUnit',
  'chosenPoisonedEnemyUnit',
  'chosenEnemy',
  'chosenEnemyUnitOrDamagedFriendlyHero',
  'chosenFriendlyGraveyardUnit',
  'randomFriendlyGraveyardUnit',
  'randomFriendlyGraveyardCard',
  'allFriendlyGraveyardUnits',
  'chosenFriendlyExileCard',
  'randomFriendlyExileCard',
  'equippedHost',
  'chosenEquippedFriendlyUnit',
  'chosenFriendlyEquipment',
  'chosenEnemyEquipment',
  'allFriendlyEquipment',
  'allEnemyEquipment',
  'chosenUnit',
  'chosenConnectedUnit',
  'chosenConnectedEnemyUnit',
  'chosenOtherUnit',
  'chosenDamagedFriendlyUnit',
  'allDamagedFriendlyUnits',
  'chosenConnectedFriendlyUnit',
  'allConnectedFriendlyUnits',
  'chosenFriendlyEmptySlot',
  'branchTarget',
]);

export const SUPPORTED_TRIGGERS = new Set([
  'onPlay',
  'onProjectComplete',
  'onDeath',
  'onDraw',
  'onEnter',
  'onSummon',
  'onExile',
  'onTakeDamage',
  'onDealDamage',
  'onPoisonDamage',
  'onEquip',
  'onUnequip',
  'turnStart',
  'turnEnd',
]);
export const SUPPORTED_CONDITION_TYPES = new Set(['unitCount', 'heroStatus', 'gameStat', 'sourceStatus', 'handCard', 'projectStarted', 'playerFaction']);
export const SUPPORTED_ADDITIONAL_COST_TYPES = new Set(['status']);
export const SUPPORTED_ADDITIONAL_COST_TARGET_SELECTORS = new Set([
  'self',
  'friendlyHero',
  'allFriendlyUnits',
  'allOtherFriendlyUnits',
  'chosenFriendlyUnit',
]);
export const SUPPORTED_AURA_TYPES = new Set(['stat', 'setAttackFromSource', 'grantTag', 'statFromSoleEnemyAttack']);
export const SUPPORTED_AURA_TARGET_SELECTORS = new Set([
  'self',
  'allFriendlyUnits',
  'allOtherFriendlyUnits',
  'allEnemyUnits',
]);
export const SUPPORTED_GAME_STATS = new Set([
  'cardsPlayed',
  'unitsPlayed',
  'spellsPlayed',
  'spellsThisTurn',
  'heroPowerUses',
  'unitsDestroyed',
  'cardsDrawn',
  'cardsCreated',
  'cardsExiled',
  'unitsSummoned',
  'unitsResurrected',
  'equipmentPlayed',
  'equipmentDestroyed',
  'linksCreated',
  'repairsPerformed',
  'attacksMade',
  'attacksThisTurn',
  'solitaryAttacks',
  'poisonApplied',
  'healingDone',
  'heroHealingDone',
  'technologyProgressGained',
  'projectsStarted',
  'projectsCompleted',
  'associationCardsPlayed',
  'eternalFlamesCast',
  'eternalFlamesThisTurn',
  'cardsExiledByPlayer',
  'spellManaSpent',
  'clueRecordsThisTurn',
  'clueRecordsUsed',
  'engineerHeartFormation',
]);
export const SUPPORTED_SIDES = new Set(['friendly', 'enemy']);

export const TARGETED_EFFECT_TYPES = new Set([
  'damage',
  'damageFromStatus',
  'consumeHandCardsForDamage',
  'consumeHandFuelForDamage',
  'heal',
  'buff',
  'grantTag',
  'createCardIfTargetSurvives',
  'applyStatus',
  'removeStatus',
  'removeNegativeStatuses',
  'consumeStatus',
  'extendStatus',
  'setStatusStacks',
  'exile',
  'moveCard',
  'destroyEquipment',
  'sacrificeUnit',
  'connect',
  'disconnect',
  'repair',
  'transformSelfIntoTarget',
  'branchByTargetKind',
]);

export const SINGLE_CHOICE_SELECTORS = new Set([
  'chosenFriendlyUnit',
  'chosenOtherFriendlyUnit',
  'chosenPoisonedFriendlyUnit',
  'chosenAfflictedFriendlyUnit',
  'chosenRecoverableFriendlyUnit',
  'chosenEnemyUnit',
  'chosenPoisonedEnemyUnit',
  'chosenEnemy',
  'chosenEnemyUnitOrDamagedFriendlyHero',
  'chosenFriendlyGraveyardUnit',
  'chosenFriendlyExileCard',
  'chosenEquippedFriendlyUnit',
  'chosenFriendlyEquipment',
  'chosenEnemyEquipment',
  'chosenUnit',
  'chosenConnectedUnit',
  'chosenConnectedEnemyUnit',
  'chosenOtherUnit',
  'chosenDamagedFriendlyUnit',
  'chosenConnectedFriendlyUnit',
  'chosenFriendlyEmptySlot',
]);

export const RANDOM_SINGLE_SELECTORS = new Set([
  'randomEnemyUnit',
  'randomEnemy',
  'randomFriendlyGraveyardUnit',
  'randomFriendlyGraveyardCard',
  'randomFriendlyExileCard',
]);

// 전체 대상 효과는 대상이 0명이어도 사용할 수 있다. 나머지 대상 효과는
// optionalTarget: true가 없는 한 적어도 하나의 유효 대상이 필요하다.
export const EMPTY_TARGET_ALLOWED_SELECTORS = new Set([
  'allFriendlyUnits',
  'allOtherFriendlyUnits',
  'allEnemyUnits',
  'allFriendlyGraveyardUnits',
  'allFriendlyEquipment',
  'allEnemyEquipment',
  'allDamagedFriendlyUnits',
  'allConnectedFriendlyUnits',
]);


export const UNIT_TARGET_SELECTORS = new Set([
  'self',
  'eventSource',
  'eventSourceUnit',
  'eventTarget',
  'deathSourceUnit',
  'allFriendlyUnits',
  'allOtherFriendlyUnits',
  'allEnemyUnits',
  'randomEnemyUnit',
  'chosenFriendlyUnit',
  'chosenOtherFriendlyUnit',
  'chosenPoisonedFriendlyUnit',
  'chosenAfflictedFriendlyUnit',
  'chosenRecoverableFriendlyUnit',
  'chosenEnemyUnit',
  'chosenPoisonedEnemyUnit',
  'chosenEquippedFriendlyUnit',
  'equippedHost',
  'chosenUnit',
  'chosenConnectedUnit',
  'chosenConnectedEnemyUnit',
  'chosenOtherUnit',
  'chosenDamagedFriendlyUnit',
  'allDamagedFriendlyUnits',
  'chosenConnectedFriendlyUnit',
  'allConnectedFriendlyUnits',
]);

export const CHARACTER_TARGET_SELECTORS = new Set([
  ...UNIT_TARGET_SELECTORS,
  'friendlyHero',
  'damagedFriendlyHero',
  'enemyHero',
  'randomEnemy',
  'chosenEnemy',
  'chosenEnemyUnitOrDamagedFriendlyHero',
  'branchTarget',
]);

export const EQUIPMENT_TARGET_SELECTORS = new Set([
  'self',
  'selfCard',
  'chosenFriendlyEquipment',
  'chosenEnemyEquipment',
  'allFriendlyEquipment',
  'allEnemyEquipment',
]);

export const CARD_MOVEMENT_TARGET_SELECTORS = new Set([
  'self',
  'selfCard',
  'allFriendlyUnits',
  'allOtherFriendlyUnits',
  'allEnemyUnits',
  'randomEnemyUnit',
  'chosenFriendlyUnit',
  'chosenOtherFriendlyUnit',
  'chosenPoisonedFriendlyUnit',
  'chosenAfflictedFriendlyUnit',
  'chosenRecoverableFriendlyUnit',
  'chosenEnemyUnit',
  'chosenPoisonedEnemyUnit',
  'chosenEquippedFriendlyUnit',
  'chosenUnit',
  'chosenConnectedUnit',
  'chosenConnectedEnemyUnit',
  'chosenOtherUnit',
  'chosenDamagedFriendlyUnit',
  'allDamagedFriendlyUnits',
  'chosenConnectedFriendlyUnit',
  'allConnectedFriendlyUnits',
  'chosenFriendlyGraveyardUnit',
  'randomFriendlyGraveyardUnit',
  'randomFriendlyGraveyardCard',
  'allFriendlyGraveyardUnits',
  'chosenFriendlyExileCard',
  'randomFriendlyExileCard',
  'equippedHost',
  'chosenFriendlyEquipment',
  'chosenEnemyEquipment',
  'allFriendlyEquipment',
  'allEnemyEquipment',
]);

export const SUPPORTED_EQUIP_TARGET_SELECTORS = new Set([
  'chosenFriendlyUnit',
  'chosenEquippedFriendlyUnit',
]);

export const SUPPORTED_COST_MODIFIER_OPERATIONS = new Set(['add', 'set']);

export function effectNeedsTarget(effect) {
  return TARGETED_EFFECT_TYPES.has(effect?.type);
}

export function effectRequiresAvailableTarget(effect) {
  const explicitlyTargetedSummon = effect?.type === 'summon' && Boolean(effect.target);
  if ((!effectNeedsTarget(effect) && !explicitlyTargetedSummon) || effect.optionalTarget === true) return false;
  return !EMPTY_TARGET_ALLOWED_SELECTORS.has(effect.target);
}

function validateTargetKey(value, label, errors) {
  if (value !== undefined && (typeof value !== 'string' || !/^[a-z][a-z0-9_-]*$/i.test(value))) {
    errors.push(`${label}는 영문으로 시작하는 영문·숫자·밑줄·하이픈 문자열이어야 합니다.`);
  }
}

function validateNonNegativeInteger(value, label, errors, required = true) {
  if (!required && value === undefined) return;
  if (!Number.isInteger(value) || value < 0) errors.push(`${label}는 0 이상의 정수여야 합니다.`);
}

function validatePositiveInteger(value, label, errors) {
  if (!Number.isInteger(value) || value < 1) errors.push(`${label}는 1 이상의 정수여야 합니다.`);
}

export function validateUnitFilter(filter, label = 'filter') {
  const errors = [];
  if (filter === undefined) return errors;
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return [`${label}는 객체여야 합니다.`];
  if (filter.cardId !== undefined && (typeof filter.cardId !== 'string' || !filter.cardId)) errors.push(`${label}.cardId는 문자열이어야 합니다.`);
  if (filter.minCost !== undefined) validateNonNegativeInteger(filter.minCost, `${label}.minCost`, errors);
  if (filter.maxCost !== undefined) validateNonNegativeInteger(filter.maxCost, `${label}.maxCost`, errors);
  if (Number.isInteger(filter.minCost) && Number.isInteger(filter.maxCost) && filter.maxCost < filter.minCost) errors.push(`${label}.maxCost는 minCost 이상이어야 합니다.`);
  if (filter.tag !== undefined && (typeof filter.tag !== 'string' || !filter.tag)) errors.push(`${label}.tag는 문자열이어야 합니다.`);
  if (filter.status !== undefined && (typeof filter.status !== 'string' || !filter.status)) errors.push(`${label}.status는 문자열이어야 합니다.`);
  if (filter.minStatus !== undefined) validateNonNegativeInteger(filter.minStatus, `${label}.minStatus`, errors);
  if (filter.damaged !== undefined && typeof filter.damaged !== 'boolean') errors.push(`${label}.damaged는 boolean이어야 합니다.`);
  if (filter.token !== undefined && typeof filter.token !== 'boolean') errors.push(`${label}.token은 boolean이어야 합니다.`);
  if (filter.equipped !== undefined && typeof filter.equipped !== 'boolean') errors.push(`${label}.equipped는 boolean이어야 합니다.`);
  if (filter.connected !== undefined && typeof filter.connected !== 'boolean') errors.push(`${label}.connected는 boolean이어야 합니다.`);
  if (filter.linkedToEnemy !== undefined && typeof filter.linkedToEnemy !== 'boolean') errors.push(`${label}.linkedToEnemy는 boolean이어야 합니다.`);
  return errors;
}

export function validateCardFilter(filter, label = 'filter') {
  const errors = [];
  if (filter === undefined) return errors;
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return [`${label}는 객체여야 합니다.`];
  if (filter.cardId !== undefined && (typeof filter.cardId !== 'string' || !filter.cardId)) errors.push(`${label}.cardId는 문자열이어야 합니다.`);
  if (filter.minCost !== undefined) validateNonNegativeInteger(filter.minCost, `${label}.minCost`, errors);
  if (filter.maxCost !== undefined) validateNonNegativeInteger(filter.maxCost, `${label}.maxCost`, errors);
  if (Number.isInteger(filter.minCost) && Number.isInteger(filter.maxCost) && filter.maxCost < filter.minCost) errors.push(`${label}.maxCost는 minCost 이상이어야 합니다.`);
  if (filter.excludeCardId !== undefined && (typeof filter.excludeCardId !== 'string' || !filter.excludeCardId)) errors.push(`${label}.excludeCardId는 문자열이어야 합니다.`);
  if (filter.type !== undefined && !['unit', 'spell', 'equipment', 'project'].includes(filter.type)) errors.push(`${label}.type은 unit, spell, equipment, project 중 하나여야 합니다.`);
  if (filter.faction !== undefined && (typeof filter.faction !== 'string' || !filter.faction)) errors.push(`${label}.faction은 문자열이어야 합니다.`);
  if (filter.tag !== undefined && (typeof filter.tag !== 'string' || !filter.tag)) errors.push(`${label}.tag는 문자열이어야 합니다.`);
  if (filter.excludeTag !== undefined && (typeof filter.excludeTag !== 'string' || !filter.excludeTag)) errors.push(`${label}.excludeTag는 문자열이어야 합니다.`);
  if (filter.collectible !== undefined && typeof filter.collectible !== 'boolean') errors.push(`${label}.collectible은 boolean이어야 합니다.`);
  return errors;
}

export function validateEquipDefinition(equip, label = 'equip') {
  const errors = [];
  if (!equip || typeof equip !== 'object' || Array.isArray(equip)) return [`${label}는 객체여야 합니다.`];
  if (!SUPPORTED_EQUIP_TARGET_SELECTORS.has(equip.target)) errors.push(`${label}.target은 장착 가능한 아군 하수인 선택자여야 합니다.`);
  validateTargetKey(equip.targetKey, `${label}.targetKey`, errors);
  if (equip.filter !== undefined) errors.push(...validateUnitFilter(equip.filter, `${label}.filter`));
  if (equip.attack !== undefined && !Number.isInteger(equip.attack)) errors.push(`${label}.attack은 정수여야 합니다.`);
  if (equip.health !== undefined && !Number.isInteger(equip.health)) errors.push(`${label}.health는 정수여야 합니다.`);
  if (equip.grantTags !== undefined && (!Array.isArray(equip.grantTags) || equip.grantTags.some(tag => typeof tag !== 'string' || !tag))) {
    errors.push(`${label}.grantTags는 비어 있지 않은 문자열 배열이어야 합니다.`);
  }
  if (equip.attack === undefined && equip.health === undefined && !equip.grantTags?.length) errors.push(`${label}에는 attack 또는 health 또는 grantTags가 필요합니다.`);
  return errors;
}

export function validateCostModifier(modifier, label = 'costModifier') {
  const errors = [];
  if (!modifier || typeof modifier !== 'object' || Array.isArray(modifier)) return [`${label}는 객체여야 합니다.`];
  if (!SUPPORTED_SIDES.has(modifier.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
  if (!SUPPORTED_COST_MODIFIER_OPERATIONS.has(modifier.operation)) errors.push(`${label}.operation은 add 또는 set이어야 합니다.`);
  if (!Number.isInteger(modifier.amount)) errors.push(`${label}.amount는 정수여야 합니다.`);
  if (modifier.operation === 'set' && modifier.amount < 0) errors.push(`${label}.amount는 set일 때 0 이상이어야 합니다.`);
  if (modifier.priority !== undefined && !Number.isInteger(modifier.priority)) errors.push(`${label}.priority는 정수여야 합니다.`);
  errors.push(...validateCardFilter(modifier.filter, `${label}.filter`));
  return errors;
}

export function validateCondition(condition, label = 'condition') {
  const errors = [];
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) return [`${label}는 객체여야 합니다.`];
  if (!SUPPORTED_CONDITION_TYPES.has(condition.type)) {
    errors.push(`${label}.type "${condition.type ?? ''}"은 지원하지 않는 조건입니다.`);
    return errors;
  }
  if (condition.not !== undefined && typeof condition.not !== 'boolean') errors.push(`${label}.not은 boolean이어야 합니다.`);

  if (condition.type === 'unitCount') {
    if (!SUPPORTED_SIDES.has(condition.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
    validateNonNegativeInteger(condition.min, `${label}.min`, errors);
    if (condition.max !== undefined) {
      validateNonNegativeInteger(condition.max, `${label}.max`, errors);
      if (Number.isInteger(condition.min) && Number.isInteger(condition.max) && condition.max < condition.min) errors.push(`${label}.max는 min 이상이어야 합니다.`);
    }
    errors.push(...validateUnitFilter(condition.filter, `${label}.filter`));
  }
  if (condition.type === 'heroStatus') {
    if (!SUPPORTED_SIDES.has(condition.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
    if (!condition.status || typeof condition.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    validateNonNegativeInteger(condition.min, `${label}.min`, errors);
  }
  if (condition.type === 'gameStat') {
    if (!SUPPORTED_SIDES.has(condition.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
    if (!SUPPORTED_GAME_STATS.has(condition.stat)) errors.push(`${label}.stat "${condition.stat ?? ''}"은 지원하지 않습니다.`);
    validateNonNegativeInteger(condition.min, `${label}.min`, errors);
    if (condition.cardId !== undefined && (typeof condition.cardId !== 'string' || !condition.cardId)) errors.push(`${label}.cardId는 비어 있지 않은 문자열이어야 합니다.`);
    if (condition.cardId !== undefined && condition.stat !== 'unitsSummoned') errors.push(`${label}.cardId는 unitsSummoned 통계 조건에서만 사용할 수 있습니다.`);
  }
  if (condition.type === 'projectStarted') {
    if (!SUPPORTED_SIDES.has(condition.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
    if (typeof condition.cardId !== 'string' || !condition.cardId) errors.push(`${label}.cardId가 필요합니다.`);
  }
  if (condition.type === 'playerFaction') {
    if (typeof condition.faction !== 'string' || !condition.faction) errors.push(`${label}.faction이 필요합니다.`);
  }
  if (condition.type === 'sourceStatus') {
    if (!condition.status || typeof condition.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    validateNonNegativeInteger(condition.min, `${label}.min`, errors);
  }
  if (condition.type === 'handCard') {
    if (!SUPPORTED_SIDES.has(condition.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
    validateNonNegativeInteger(condition.min, `${label}.min`, errors);
    if (condition.max !== undefined) {
      validateNonNegativeInteger(condition.max, `${label}.max`, errors);
      if (Number.isInteger(condition.min) && Number.isInteger(condition.max) && condition.max < condition.min) errors.push(`${label}.max는 min 이상이어야 합니다.`);
    }
    errors.push(...validateCardFilter(condition.filter, `${label}.filter`));
  }
  return errors;
}

export function validateAdditionalCost(cost, label = 'additionalCost') {
  const errors = [];
  if (!cost || typeof cost !== 'object' || Array.isArray(cost)) return [`${label}는 객체여야 합니다.`];
  if (!SUPPORTED_ADDITIONAL_COST_TYPES.has(cost.type)) {
    errors.push(`${label}.type "${cost.type ?? ''}"은 지원하지 않는 추가 비용입니다.`);
    return errors;
  }
  if (!SUPPORTED_ADDITIONAL_COST_TARGET_SELECTORS.has(cost.target)) errors.push(`${label}.target "${cost.target ?? ''}"은 추가 비용에서 지원하지 않는 대상 선택자입니다.`);
  validateTargetKey(cost.targetKey, `${label}.targetKey`, errors);
  if (cost.type === 'status') {
    if (!cost.status || typeof cost.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    validatePositiveInteger(cost.amount, `${label}.amount`, errors);
  }
  return errors;
}

export function validateAura(aura, label = 'aura') {
  const errors = [];
  if (!aura || typeof aura !== 'object' || Array.isArray(aura)) return [`${label}는 객체여야 합니다.`];
  if (!SUPPORTED_AURA_TYPES.has(aura.type)) {
    errors.push(`${label}.type "${aura.type ?? ''}"은 지원하지 않는 지속 효과입니다.`);
    return errors;
  }
  if (!SUPPORTED_AURA_TARGET_SELECTORS.has(aura.target)) errors.push(`${label}.target "${aura.target ?? ''}"은 지속 효과에서 지원하지 않는 대상 선택자입니다.`);
  errors.push(...validateUnitFilter(aura.filter, `${label}.filter`));
  if (aura.conditions !== undefined && !Array.isArray(aura.conditions)) errors.push(`${label}.conditions는 배열이어야 합니다.`);
  if (Array.isArray(aura.conditions)) {
    aura.conditions.forEach((condition, index) => errors.push(...validateCondition(condition, `${label}.conditions[${index}]`)));
  }
  if (aura.type === 'stat') {
    if (aura.attack !== undefined && !Number.isInteger(aura.attack)) errors.push(`${label}.attack은 정수여야 합니다.`);
    if (aura.health !== undefined && !Number.isInteger(aura.health)) errors.push(`${label}.health는 정수여야 합니다.`);
    if (aura.attack === undefined && aura.health === undefined) errors.push(`${label}에는 attack 또는 health가 필요합니다.`);
  }
  if (aura.type === 'setAttackFromSource') {
    if (aura.offset !== undefined && !Number.isInteger(aura.offset)) errors.push(`${label}.offset은 정수여야 합니다.`);
  }
  if (aura.type === 'grantTag') {
    if (!aura.tag || typeof aura.tag !== 'string') errors.push(`${label}.tag는 비어 있지 않은 문자열이어야 합니다.`);
  }
  if (aura.type === 'statFromSoleEnemyAttack') {
    if (aura.attackScale !== undefined && (!Number.isInteger(aura.attackScale) || aura.attackScale < 0)) errors.push(`${label}.attackScale은 0 이상의 정수여야 합니다.`);
    if (aura.healthScale !== undefined && (!Number.isInteger(aura.healthScale) || aura.healthScale < 0)) errors.push(`${label}.healthScale은 0 이상의 정수여야 합니다.`);
    if (aura.attackScale === undefined && aura.healthScale === undefined) errors.push(`${label}에는 attackScale 또는 healthScale이 필요합니다.`);
  }
  return errors;
}

export function validateEffect(effect, label = 'effect') {
  const errors = [];
  if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return [`${label}는 객체여야 합니다.`];
  if (!SUPPORTED_EFFECT_TYPES.has(effect.type)) errors.push(`${label}.type "${effect.type ?? ''}"은 지원하지 않는 효과입니다.`);
  if (effect.trigger !== undefined && !SUPPORTED_TRIGGERS.has(effect.trigger)) errors.push(`${label}.trigger "${effect.trigger}"은 지원하지 않습니다.`);
  if (effect.target !== undefined && !SUPPORTED_TARGET_SELECTORS.has(effect.target)) errors.push(`${label}.target "${effect.target}"은 지원하지 않는 대상 선택자입니다.`);
  if (effect.secondaryTarget !== undefined && !SUPPORTED_TARGET_SELECTORS.has(effect.secondaryTarget)) errors.push(`${label}.secondaryTarget "${effect.secondaryTarget}"은 지원하지 않는 대상 선택자입니다.`);
  if (effectNeedsTarget(effect) && !effect.target) errors.push(`${label}에는 target이 필요합니다.`);
  if (effect.type === 'connect' && !effect.secondaryTarget) errors.push(`${label}.connect에는 secondaryTarget이 필요합니다.`);
  if (['connect', 'disconnect', 'repair'].includes(effect.type) && effect.target && !UNIT_TARGET_SELECTORS.has(effect.target)) {
    errors.push(`${label}.${effect.type}의 target은 하수인 대상 선택자여야 합니다.`);
  }
  if (effect.type === 'connect' && effect.secondaryTarget && !UNIT_TARGET_SELECTORS.has(effect.secondaryTarget)) {
    errors.push(`${label}.connect의 secondaryTarget은 하수인 대상 선택자여야 합니다.`);
  }
  if (['damage', 'damageFromStatus', 'consumeHandCardsForDamage', 'consumeHandFuelForDamage', 'heal', 'applyStatus', 'removeStatus', 'removeNegativeStatuses', 'consumeStatus', 'extendStatus', 'setStatusStacks'].includes(effect.type)
      && effect.target && !CHARACTER_TARGET_SELECTORS.has(effect.target)) {
    errors.push(`${label}.${effect.type}의 target은 영웅 또는 하수인 대상 선택자여야 합니다.`);
  }
  if (['buff', 'grantTag', 'createCardIfTargetSurvives', 'exile', 'transformSelfIntoTarget'].includes(effect.type) && effect.target && !UNIT_TARGET_SELECTORS.has(effect.target)) {
    errors.push(`${label}.${effect.type}의 target은 하수인 대상 선택자여야 합니다.`);
  }
  if (effect.type === 'destroyEquipment' && effect.target && !EQUIPMENT_TARGET_SELECTORS.has(effect.target)) {
    errors.push(`${label}.destroyEquipment의 target은 장비 대상 선택자여야 합니다.`);
  }
  if (effect.type === 'sacrificeUnit' && effect.target && !UNIT_TARGET_SELECTORS.has(effect.target)) {
    errors.push(`${label}.sacrificeUnit의 target은 하수인 대상 선택자여야 합니다.`);
  }
  if (effect.type === 'moveCard' && effect.target && !CARD_MOVEMENT_TARGET_SELECTORS.has(effect.target)) {
    errors.push(`${label}.moveCard의 target은 카드·하수인·장비 대상 선택자여야 합니다.`);
  }
  validateTargetKey(effect.targetKey, `${label}.targetKey`, errors);
  validateTargetKey(effect.secondaryTargetKey, `${label}.secondaryTargetKey`, errors);
  validateTargetKey(effect.requiresTargetKey, `${label}.requiresTargetKey`, errors);
  if (effect.optionalTarget !== undefined && typeof effect.optionalTarget !== 'boolean') errors.push(`${label}.optionalTarget은 boolean이어야 합니다.`);
  if (effect.optionalSecondaryTarget !== undefined && typeof effect.optionalSecondaryTarget !== 'boolean') errors.push(`${label}.optionalSecondaryTarget은 boolean이어야 합니다.`);
  if (effect.distinctSecondaryTarget !== undefined && typeof effect.distinctSecondaryTarget !== 'boolean') errors.push(`${label}.distinctSecondaryTarget은 boolean이어야 합니다.`);
  if (effect.distinctSecondaryTarget === true && !effect.secondaryTarget) errors.push(`${label}.distinctSecondaryTarget에는 secondaryTarget이 필요합니다.`);
  if (effect.type === 'exile' && effect.secondaryTarget && !UNIT_TARGET_SELECTORS.has(effect.secondaryTarget)) {
    errors.push(`${label}.exile의 secondaryTarget은 하수인 대상 선택자여야 합니다.`);
  }
  if (effect.oncePerGameKey !== undefined && (typeof effect.oncePerGameKey !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(effect.oncePerGameKey))) {
    errors.push(`${label}.oncePerGameKey는 영문·숫자·하이픈 문자열이어야 합니다.`);
  }
  if (effect.conditions !== undefined && !Array.isArray(effect.conditions)) errors.push(`${label}.conditions는 배열이어야 합니다.`);
  if (Array.isArray(effect.conditions)) {
    effect.conditions.forEach((condition, index) => errors.push(...validateCondition(condition, `${label}.conditions[${index}]`)));
  }

  if (['chooseOne', 'randomEffect'].includes(effect.type)) {
    if (effect.type === 'randomEffect') validatePositiveInteger(effect.amount, `${label}.amount`, errors);
    if (!Array.isArray(effect.options) || effect.options.length < 2) {
      errors.push(`${label}.options는 두 개 이상의 선택지를 담은 배열이어야 합니다.`);
    } else {
      const optionIds = new Set();
      effect.options.forEach((option, index) => {
        const optionLabel = `${label}.options[${index}]`;
        if (!option || typeof option !== 'object' || Array.isArray(option)) {
          errors.push(`${optionLabel}는 객체여야 합니다.`);
          return;
        }
        if (typeof option.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/i.test(option.id)) errors.push(`${optionLabel}.id는 영문·숫자·하이픈 문자열이어야 합니다.`);
        else if (optionIds.has(option.id)) errors.push(`${label}.options에 중복 id ${option.id}가 있습니다.`);
        else optionIds.add(option.id);
        if (typeof option.label !== 'string' || !option.label) errors.push(`${optionLabel}.label이 필요합니다.`);
        if (option.description !== undefined && typeof option.description !== 'string') errors.push(`${optionLabel}.description은 문자열이어야 합니다.`);
        if (option.aiScore !== undefined && typeof option.aiScore !== 'number') errors.push(`${optionLabel}.aiScore는 숫자여야 합니다.`);
        if (option.conditions !== undefined && !Array.isArray(option.conditions)) errors.push(`${optionLabel}.conditions는 배열이어야 합니다.`);
        if (Array.isArray(option.conditions)) option.conditions.forEach((condition, conditionIndex) => errors.push(...validateCondition(condition, `${optionLabel}.conditions[${conditionIndex}]`)));
        if (!Array.isArray(option.effects) || option.effects.length < 1) errors.push(`${optionLabel}.effects는 하나 이상의 효과를 담은 배열이어야 합니다.`);
        else option.effects.forEach((nested, nestedIndex) => errors.push(...validateEffect(nested, `${optionLabel}.effects[${nestedIndex}]`)));
      });
    }
  }

  if (effect.type === 'directionalBlessing') {
    validateNonNegativeInteger(effect.leftAttack, `${label}.leftAttack`, errors, true);
    validateNonNegativeInteger(effect.rightHealth, `${label}.rightHealth`, errors, true);
    validatePositiveInteger(effect.coolingDuration, `${label}.coolingDuration`, errors);
  }
  if (effect.type === 'reviveEngineerHearts') {
    validatePositiveInteger(effect.amount ?? 3, `${label}.amount`, errors);
  }
  if (effect.type === 'buffAllByEngineerHeartCount') {
    if (effect.tag !== undefined && (typeof effect.tag !== 'string' || !effect.tag)) errors.push(`${label}.tag는 문자열이어야 합니다.`);
  }
  if (effect.type === 'temporaryExileFacingEngineerHearts') {
    if (effect.tag !== undefined && (typeof effect.tag !== 'string' || !effect.tag)) errors.push(`${label}.tag는 문자열이어야 합니다.`);
  }
  if (effect.type === 'branchByTargetKind') {
    if (!effect.target) errors.push(`${label}.branchByTargetKind에는 target이 필요합니다.`);
    if (!Array.isArray(effect.branches) || effect.branches.length < 2) {
      errors.push(`${label}.branches는 두 개 이상의 분기를 담은 배열이어야 합니다.`);
    } else {
      effect.branches.forEach((branch, index) => {
        const branchLabel = `${label}.branches[${index}]`;
        if (!branch || typeof branch !== 'object' || Array.isArray(branch)) {
          errors.push(`${branchLabel}는 객체여야 합니다.`);
          return;
        }
        if (!['unit', 'hero'].includes(branch.kind)) errors.push(`${branchLabel}.kind는 unit 또는 hero여야 합니다.`);
        if (branch.side !== undefined && !['friendly', 'enemy'].includes(branch.side)) errors.push(`${branchLabel}.side는 friendly 또는 enemy여야 합니다.`);
        if (!Array.isArray(branch.effects) || branch.effects.length < 1) errors.push(`${branchLabel}.effects는 하나 이상의 효과를 담은 배열이어야 합니다.`);
        else branch.effects.forEach((nested, nestedIndex) => errors.push(...validateEffect(nested, `${branchLabel}.effects[${nestedIndex}]`)));
      });
    }
  }
  if (effect.type === 'discoverCard') {
    const hasCardIds = Array.isArray(effect.cardIds) && effect.cardIds.length > 0 && effect.cardIds.every(cardId => typeof cardId === 'string' && cardId.length > 0);
    const hasFilter = effect.filter && typeof effect.filter === 'object' && !Array.isArray(effect.filter) && Object.keys(effect.filter).length > 0;
    if (Number(hasCardIds) + Number(hasFilter) !== 1) errors.push(`${label}.discoverCard에는 cardIds 또는 filter 중 하나만 필요합니다.`);
    if (effect.cardIds !== undefined && !hasCardIds) errors.push(`${label}.cardIds는 카드 ID 문자열을 하나 이상 담은 배열이어야 합니다.`);
    if (effect.filter !== undefined) errors.push(...validateCardFilter(effect.filter, `${label}.filter`));
    if (effect.offerCount !== undefined) validatePositiveInteger(effect.offerCount, `${label}.offerCount`, errors);
  }

  const nonNegativeInteger = (field, required = false) => validateNonNegativeInteger(effect[field], `${label}.${field}`, errors, required);
  const integer = field => {
    if (effect[field] !== undefined && !Number.isInteger(effect[field])) errors.push(`${label}.${field}는 정수여야 합니다.`);
  };

  if (['damage', 'heal', 'repair'].includes(effect.type)) nonNegativeInteger('amount', true);
  if (effect.drawOnSuccess !== undefined) {
    if (effect.type !== 'repair') errors.push(`${label}.drawOnSuccess는 repair 효과에서만 사용할 수 있습니다.`);
    validateNonNegativeInteger(effect.drawOnSuccess, `${label}.drawOnSuccess`, errors, true);
  }
  if (effect.drawIfTargetAlreadyHasStatus !== undefined) {
    if (effect.type !== 'applyStatus') errors.push(`${label}.drawIfTargetAlreadyHasStatus는 applyStatus 효과에서만 사용할 수 있습니다.`);
    const rule = effect.drawIfTargetAlreadyHasStatus;
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) errors.push(`${label}.drawIfTargetAlreadyHasStatus는 객체여야 합니다.`);
    else {
      if (!rule.status || typeof rule.status !== 'string') errors.push(`${label}.drawIfTargetAlreadyHasStatus.status가 필요합니다.`);
      validatePositiveInteger(rule.amount, `${label}.drawIfTargetAlreadyHasStatus.amount`, errors);
    }
  }
  if (effect.damageType !== undefined && (typeof effect.damageType !== 'string' || !effect.damageType)) errors.push(`${label}.damageType은 문자열이어야 합니다.`);
  if (['draw', 'summon', 'createCard', 'consumeHandCard'].includes(effect.type)) nonNegativeInteger('amount');
  if (effect.type === 'reduceRandomHandCost') {
    validatePositiveInteger(effect.amount ?? 1, `${label}.amount`, errors);
    nonNegativeInteger('minimumCost');
  }
  if (effect.type === 'summon' && effect.target !== undefined && effect.target !== 'chosenFriendlyEmptySlot') errors.push(`${label}.summon의 target은 chosenFriendlyEmptySlot만 사용할 수 있습니다.`);
  if (effect.type === 'moveCard') {
    nonNegativeInteger('nextUseCostReduction');
    nonNegativeInteger('nextUseMinimumCost');
  }
  if (effect.temporaryExile !== undefined) {
    if (effect.type !== 'exile') errors.push(`${label}.temporaryExile은 exile 효과에서만 사용할 수 있습니다.`);
    if (typeof effect.temporaryExile !== 'boolean') errors.push(`${label}.temporaryExile은 boolean이어야 합니다.`);
  }
  if (effect.filter !== undefined && ['exile', 'moveCard'].includes(effect.type)) {
    const usesCardEntries = ['chosenFriendlyExileCard', 'randomFriendlyExileCard', 'chosenFriendlyGraveyardUnit', 'randomFriendlyGraveyardUnit', 'randomFriendlyGraveyardCard', 'allFriendlyGraveyardUnits'].includes(effect.target);
    errors.push(...(usesCardEntries ? validateCardFilter(effect.filter, `${label}.filter`) : validateUnitFilter(effect.filter, `${label}.filter`)));
  }
  if (effect.type === 'searchCard') {
    const hasCardId = typeof effect.cardId === 'string' && effect.cardId.length > 0;
    const hasCardIds = Array.isArray(effect.cardIds) && effect.cardIds.length > 0
      && effect.cardIds.every(cardId => typeof cardId === 'string' && cardId.length > 0);
    const hasFilter = effect.filter !== undefined
      && effect.filter !== null
      && typeof effect.filter === 'object'
      && !Array.isArray(effect.filter)
      && Object.keys(effect.filter).length > 0;
    const queryCount = Number(hasCardId) + Number(hasCardIds) + Number(hasFilter);
    if (queryCount === 0) errors.push(`${label}.cardId, cardIds 또는 filter가 필요합니다.`);
    if (queryCount > 1) errors.push(`${label}.cardId, cardIds, filter는 동시에 사용할 수 없으며 중 하나만 사용할 수 있습니다.`);
    if (effect.cardId !== undefined && !hasCardId) errors.push(`${label}.cardId는 비어 있지 않은 문자열이어야 합니다.`);
    if (effect.cardIds !== undefined && !hasCardIds) errors.push(`${label}.cardIds는 카드 ID 문자열을 하나 이상 담은 배열이어야 합니다.`);
    if (hasCardIds && new Set(effect.cardIds).size !== effect.cardIds.length) errors.push(`${label}.cardIds에는 중복 카드 ID를 넣을 수 없습니다.`);
    if (effect.filter !== undefined) errors.push(...validateCardFilter(effect.filter, `${label}.filter`));
    if (!Array.isArray(effect.fromZones) || effect.fromZones.length < 1 || effect.fromZones.some(zone => !['deck', 'graveyard', 'exile'].includes(zone))) {
      errors.push(`${label}.fromZones는 deck, graveyard, exile 중 하나 이상을 담은 배열이어야 합니다.`);
    }
    if (effect.fromZones?.includes('exile') && effect.allowExileRecovery !== true) {
      errors.push(`${label}.fromZones에 exile을 사용하려면 allowExileRecovery가 true여야 합니다.`);
    }
    if (!['hand', 'board'].includes(effect.to)) errors.push(`${label}.to는 hand 또는 board여야 합니다.`);
    if (effect.replaceIfBoardFull !== undefined && typeof effect.replaceIfBoardFull !== 'boolean') errors.push(`${label}.replaceIfBoardFull은 boolean이어야 합니다.`);
    if (effect.allowExileRecovery !== undefined && typeof effect.allowExileRecovery !== 'boolean') errors.push(`${label}.allowExileRecovery는 boolean이어야 합니다.`);
    nonNegativeInteger('fallbackDraw');
    nonNegativeInteger('costReduction');
    nonNegativeInteger('minimumCost');
  }
  if (effect.type === 'gainMana') integer('amount');
  if (effect.type === 'grantTag') {
    if (!effect.tag || typeof effect.tag !== 'string') errors.push(`${label}.tag가 필요합니다.`);
    if (effect.onlyIfEquipped !== undefined && typeof effect.onlyIfEquipped !== 'boolean') errors.push(`${label}.onlyIfEquipped은 boolean이어야 합니다.`);
  }
  if (effect.type === 'createCardIfTargetSurvives') {
    if (!effect.cardId || typeof effect.cardId !== 'string') errors.push(`${label}.cardId가 필요합니다.`);
    if (!SUPPORTED_ZONES.has(effect.zone) || effect.zone === 'board') errors.push(`${label}.zone은 deck, hand, graveyard, exile 중 하나여야 합니다.`);
    if (effect.side !== undefined && !SUPPORTED_SIDES.has(effect.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
    if (effect.amount !== undefined) validatePositiveInteger(effect.amount, `${label}.amount`, errors);
  }
  if (effect.type === 'buff') { integer('attack'); integer('health'); if (effect.attack === undefined && effect.health === undefined) errors.push(`${label}.buff에는 attack 또는 health가 필요합니다.`); }
  if (effect.type === 'applyStatus') {
    if (!effect.status || typeof effect.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    if (effect.stacks !== undefined) validatePositiveInteger(effect.stacks, `${label}.stacks`, errors);
    if (effect.duration !== undefined && effect.duration !== null) validatePositiveInteger(effect.duration, `${label}.duration`, errors);
    if (effect.durationMode !== undefined && !['max', 'add', 'replace'].includes(effect.durationMode)) {
      errors.push(`${label}.durationMode는 max, add, replace 중 하나여야 합니다.`);
    }
    if (effect.applierSide !== undefined && !SUPPORTED_SIDES.has(effect.applierSide)) {
      errors.push(`${label}.applierSide는 friendly 또는 enemy여야 합니다.`);
    }
    if (effect.ifTargetHasStatus !== undefined) {
      const rule = effect.ifTargetHasStatus;
      if (!rule || typeof rule !== 'object' || Array.isArray(rule)) errors.push(`${label}.ifTargetHasStatus는 객체여야 합니다.`);
      else {
        if (!rule.status || typeof rule.status !== 'string') errors.push(`${label}.ifTargetHasStatus.status가 필요합니다.`);
        if (!rule.applyStatus || typeof rule.applyStatus !== 'string') errors.push(`${label}.ifTargetHasStatus.applyStatus가 필요합니다.`);
        if (rule.stacks !== undefined) validatePositiveInteger(rule.stacks, `${label}.ifTargetHasStatus.stacks`, errors);
        if (rule.duration !== undefined && rule.duration !== null) validatePositiveInteger(rule.duration, `${label}.ifTargetHasStatus.duration`, errors);
        if (rule.durationMode !== undefined && !['max', 'add', 'replace'].includes(rule.durationMode)) {
          errors.push(`${label}.ifTargetHasStatus.durationMode는 max, add, replace 중 하나여야 합니다.`);
        }
      }
    }
  }
  if (effect.type === 'removeStatus') {
    if (!effect.status || typeof effect.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
  }
  if (effect.type === 'consumeStatus') {
    if (!effect.status || typeof effect.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    validatePositiveInteger(effect.amount, `${label}.amount`, errors);
  }
  if (effect.type === 'extendStatus') {
    if (!effect.status || typeof effect.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    validatePositiveInteger(effect.duration, `${label}.duration`, errors);
  }
  if (effect.type === 'setStatusStacks') {
    if (!effect.status || typeof effect.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    nonNegativeInteger('stacks', true);
  }
  if (effect.type === 'damageFromStatus') {
    if (!effect.status || typeof effect.status !== 'string') errors.push(`${label}.status가 필요합니다.`);
    nonNegativeInteger('multiplier');
  }
  if (effect.type === 'consumeHandCardsForDamage') {
    if (!effect.cardId || typeof effect.cardId !== 'string') errors.push(`${label}.cardId가 필요합니다.`);
    nonNegativeInteger('baseAmount', true);
    nonNegativeInteger('perCard', true);
  }
  if (effect.type === 'consumeHandFuelForDamage') {
    if (!Array.isArray(effect.cardIds) || effect.cardIds.length < 1 || effect.cardIds.some(cardId => typeof cardId !== 'string' || !cardId)) {
      errors.push(`${label}.cardIds는 카드 ID 문자열을 하나 이상 담은 배열이어야 합니다.`);
    } else if (new Set(effect.cardIds).size !== effect.cardIds.length) errors.push(`${label}.cardIds에는 중복 카드 ID를 넣을 수 없습니다.`);
    nonNegativeInteger('baseAmount', true);
    nonNegativeInteger('perCard', true);
    if (effect.prompt !== undefined && (typeof effect.prompt !== 'string' || !effect.prompt)) errors.push(`${label}.prompt는 비어 있지 않은 문자열이어야 합니다.`);
  }
  if (effect.type === 'consumeHandCard') {
    if (!effect.cardId || typeof effect.cardId !== 'string') errors.push(`${label}.cardId가 필요합니다.`);
    validatePositiveInteger(effect.amount ?? 1, `${label}.amount`, errors);
  }
  if (effect.type === 'consumeSourceCard' && Object.prototype.hasOwnProperty.call(effect, 'amount')) {
    errors.push(`${label}.consumeSourceCard에는 amount를 사용할 수 없습니다.`);
  }
  if (effect.type === 'transformZoneCards') {
    if (!Array.isArray(effect.fromZones) || effect.fromZones.length < 1 || effect.fromZones.some(zone => !['deck', 'hand'].includes(zone))) {
      errors.push(`${label}.fromZones는 deck 또는 hand를 하나 이상 담은 배열이어야 합니다.`);
    }
    if (!effect.toCardId || typeof effect.toCardId !== 'string') errors.push(`${label}.toCardId가 필요합니다.`);
    errors.push(...validateCardFilter(effect.filter, `${label}.filter`));
  }
  if (['summon', 'createCard'].includes(effect.type) && (!effect.cardId || typeof effect.cardId !== 'string')) errors.push(`${label}.cardId가 필요합니다.`);
  if (effect.type === 'createCard') {
    nonNegativeInteger('costReduction');
    nonNegativeInteger('minimumCost');
    if (!SUPPORTED_ZONES.has(effect.zone) || effect.zone === 'board') errors.push(`${label}.zone은 deck, hand, graveyard, exile 중 하나여야 합니다.`);
    if (effect.side !== undefined && !SUPPORTED_SIDES.has(effect.side)) errors.push(`${label}.side는 friendly 또는 enemy여야 합니다.`);
    if (effect.shuffle !== undefined && typeof effect.shuffle !== 'boolean') errors.push(`${label}.shuffle은 boolean이어야 합니다.`);
    if (effect.overflowZone !== undefined && !['graveyard', 'exile'].includes(effect.overflowZone)) errors.push(`${label}.overflowZone은 graveyard 또는 exile이어야 합니다.`);
  }
  if (effect.type === 'moveCard') {
    if (!SUPPORTED_ZONES.has(effect.to)) errors.push(`${label}.to는 지원하는 카드 영역이어야 합니다.`);
    if (effect.to === 'board' && effect.target === 'selfCard' && effect.optionalTarget === true) {
      // 허용되지만 명시적으로 아무것도 할 수 없는 설정이 되기 쉬워 경고 대신 통과시킨다.
    }
    if (effect.shuffle !== undefined && typeof effect.shuffle !== 'boolean') errors.push(`${label}.shuffle은 boolean이어야 합니다.`);
    if (effect.allowExileRecovery !== undefined && typeof effect.allowExileRecovery !== 'boolean') errors.push(`${label}.allowExileRecovery는 boolean이어야 합니다.`);
  }
  if (effect.summonTransform !== undefined) {
    if (!['searchCard', 'moveCard', 'summon'].includes(effect.type)) errors.push(`${label}.summonTransform은 searchCard, moveCard 또는 summon 효과에서만 사용할 수 있습니다.`);
    const transform = effect.summonTransform;
    if (!transform || typeof transform !== 'object' || Array.isArray(transform)) errors.push(`${label}.summonTransform은 객체여야 합니다.`);
    else {
      if (transform.baseAttack !== undefined && (!Number.isInteger(transform.baseAttack) || transform.baseAttack < 0)) errors.push(`${label}.summonTransform.baseAttack은 0 이상의 정수여야 합니다.`);
      if (transform.baseHealth !== undefined && (!Number.isInteger(transform.baseHealth) || transform.baseHealth < 1)) errors.push(`${label}.summonTransform.baseHealth는 1 이상의 정수여야 합니다.`);
      if (transform.grantTags !== undefined && (!Array.isArray(transform.grantTags) || transform.grantTags.some(tag => typeof tag !== 'string' || !tag))) errors.push(`${label}.summonTransform.grantTags는 비어 있지 않은 문자열 배열이어야 합니다.`);
      if (transform.suppressIntrinsicAuras !== undefined && typeof transform.suppressIntrinsicAuras !== 'boolean') errors.push(`${label}.summonTransform.suppressIntrinsicAuras는 boolean이어야 합니다.`);
    }
  }
  if (effect.bypassAdmission !== undefined) {
    if (effect.type !== 'summon') errors.push(`${label}.bypassAdmission은 summon 효과에만 사용할 수 있습니다.`);
    if (typeof effect.bypassAdmission !== 'boolean') errors.push(`${label}.bypassAdmission은 boolean이어야 합니다.`);
  }
  return errors;
}
