import { EFFECT } from '../../constants/cards/effects.ts'
import { RESULT_USE } from '../../constants/cards/results.ts'
import { EFFECT_MODIFIERS } from './effectModifiers.ts'
import { EFFECT_SPECS, RULE_PARAM } from './effectSpecs.ts'

// null denotes a leaf. Value types, required fields and cross-field rules are checked by validateEffect.
interface Fields { [field: string]: Fields | null }

function leaves(...keys: string[]): Fields {
  return Object.fromEntries(keys.map(key => [key, null]))
}

const FILTER = leaves('inFormation', 'cardId', 'excludeCardId', 'faction', 'tag', 'excludeTag', 'type',
  'collectible', 'minCost', 'maxCost', 'damaged', 'equipped', 'connected', 'status')
const CONDITION = { ...leaves('type', 'side', 'stat', 'min', 'max', 'not', 'faction', 'cardId', 'status', 'template'), filter: FILTER }
const REFERENCE = { ...leaves('resultIndex', 'field', 'status', 'min', 'max', 'offset'), multiplier: leaves('base', 'value', 'tag') }
const TRANSFORM = { ...leaves('baseAttack', 'baseHealth', 'grantTags', 'suppressIntrinsicAuras'), statBonus: leaves('attack', 'health') }
const COMMON = {
  ...leaves('type', 'id', 'textKey', 'trigger', 'activeZone', 'sourceInFormation', 'playedCardType',
    'oncePerGameKey', 'requiresTargetKey', 'optionalTarget'),
  conditions: CONDITION, eventFilter: FILTER, originFilter: FILTER, selection: leaves('min', 'max'),
  turnLimit: { count: null, upgrade: { count: null, conditions: CONDITION } },
  resultRefs: Object.fromEntries(Object.values(RESULT_USE).map(use => [use, REFERENCE])),
}

const SPECIAL: Record<string, Fields> = {
  [EFFECT.DAMAGE]: { amountPerFriendlyUnit: FILTER, amountIfTargetHasStatus: leaves('status', 'amount') },
  [EFFECT.APPLY_STATUS]: { ...leaves('duration', 'applierSide'), ifTargetHasStatus: leaves('status', 'applyStatus', 'stacks', 'duration') },
  [EFFECT.BUFF]: leaves('duration'),
  [EFFECT.CHOOSE_ONE]: leaves('choiceId'),
  [EFFECT.ADD_VALUE_MODIFIER]: { modifier: leaves('value', 'amount', 'status', 'side', 'tag', 'linkedToSide') },
  [EFFECT.REPEAT]: { amount: null, repeatWhile: { type: null, conditions: CONDITION, filter: FILTER } },
  [EFFECT.DISCOVER_CARD]: leaves('cardIds'),
  [EFFECT.SEARCH_CARD]: { ...leaves('amount', 'cardIds'), summonTransform: TRANSFORM },
  [EFFECT.MOVE_CARD]: { summonTransform: TRANSFORM },
  [EFFECT.SUMMON]: { ...leaves('copySourceStats'), summonTransform: TRANSFORM },
  // Earlier workshop descriptions reference the outer amount of a scheduled mana change.
  [EFFECT.SCHEDULE_TURN_START]: leaves('amount'),
}

const RULE_FIELDS = Object.fromEntries(Object.entries(EFFECT_SPECS).map(([type, spec]) => {
  const params = spec.params ?? []
  const modifiers = EFFECT_MODIFIERS[type]
  const fields: Fields = {
    ...COMMON, ...leaves(...spec.numbers, ...params),
    ...leaves(...(modifiers?.flags ?? []), ...(modifiers?.numbers ?? [])), ...SPECIAL[type],
  }

  if (spec.referencesCard) fields.cardId = null
  if (spec.targets.length || spec.defaultTarget) Object.assign(fields, leaves('target', 'targetKey'))
  if (spec.targets.length || modifiers?.filter) fields.filter = FILTER
  if (params.includes(RULE_PARAM.SECONDARY)) Object.assign(fields, leaves('secondaryTargetKey', 'optionalSecondaryTarget', 'distinctSecondaryTarget'))
  if (params.includes(RULE_PARAM.COMPARISON)) fields.comparison = leaves('source', 'target')
  if (params.includes(RULE_PARAM.OPTIONS)) fields.options = { ...leaves('id', 'name', 'aiScore', 'effects'), conditions: CONDITION }
  if (params.includes(RULE_PARAM.BRANCHES)) fields.branches = { ...leaves('kind', 'side', 'effects'), conditions: CONDITION }

  return [type, fields]
}))

function unknownField(value: unknown, fields: Fields, path: string): string | undefined {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) {
      const issue = unknownField(entry, fields, `${path}[${index}]`)
      if (issue) return issue
    }
    return
  }
  for (const [key, child] of Object.entries(value)) {
    if (child === undefined) continue
    const next = path + '.' + key
    if (!Object.hasOwn(fields, key)) return next
    if (fields[key]) {
      const issue = unknownField(child, fields[key], next)
      if (issue) return issue
    }
  }
}

export function unknownEffectField(rule: { type: string }, path: string) {
  return unknownField(rule, RULE_FIELDS[rule.type], path)
}
