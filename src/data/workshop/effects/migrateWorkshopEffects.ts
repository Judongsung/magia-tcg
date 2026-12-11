import { RESULT_FIELD as FIELD } from '../../../constants/cards/results.ts'
import { CARD_ZONE, CREATED_CARD_SOURCE, EFFECT, EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { MAX_EFFECT_CARD_COUNT, WORKSHOP_ABILITY_FIELD } from '../../../constants/workshop.ts'
import { RULE_PARAM } from './effectSpecs.ts'

const LEGACY_MANA = { GAIN: 'gainMana', REDUCE_NEXT: 'reduceNextMana' } as const
const LEGACY_ADJUSTED_COPY = 'createAdjustedCardCopy'
const EFFECT_LIST_FIELDS = ['abilities', 'effectRows', RULE_PARAM.EFFECTS, RULE_PARAM.OPTIONS, RULE_PARAM.BRANCHES] as const

export function migrateWorkshopEffects(value: unknown, heroPower = false): unknown {
  if (!value || typeof value !== 'object') return value

  const { includeImmune: _removed, ...fields } = value as Record<string, unknown>
  const amount = fields.amount

  if (fields.type === LEGACY_MANA.GAIN && typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0) {
    return { ...fields, type: EFFECT.CHANGE_MANA }
  }
  if (fields.type === LEGACY_MANA.REDUCE_NEXT && typeof amount === 'number' && Number.isSafeInteger(amount)
    && amount > 0 && amount <= MAX_EFFECT_CARD_COUNT && fields.effects === undefined) {
    // Existing custom descriptions can still reference the positive outer amount.
    return { ...fields, type: EFFECT.SCHEDULE_TURN_START, effects: [{ type: EFFECT.CHANGE_MANA, amount: -amount }] }
  }
  if (fields.type === LEGACY_ADJUSTED_COPY) {
    return { ...fields, type: EFFECT.CREATE_ADJUSTED_CARD, cardSource: CREATED_CARD_SOURCE.SELF }
  }
  if (fields.type === EFFECT.CREATE_CARD
    && (fields.costReduction !== undefined || fields.costIncrease !== undefined || fields.minimumCost !== undefined)) {
    return { ...fields, type: EFFECT.CREATE_ADJUSTED_CARD, cardSource: CREATED_CARD_SOURCE.SPECIFIED }
  }

  const migrated = { ...fields }

  if (WORKSHOP_ABILITY_FIELD.RULE in fields) migrated.rule = migrateWorkshopEffects(fields.rule)
  if (fields.modifier && typeof fields.modifier === 'object') {
    const { includeImmune: _removed, ...modifier } = fields.modifier as Record<string, unknown>

    migrated.modifier = modifier
  }
  for (const key of EFFECT_LIST_FIELDS) {
    if (!Array.isArray(fields[key])) continue

    const entries = fields[key].map(entry => migrateWorkshopEffects(entry))
    migrated[key] = key === RULE_PARAM.BRANCHES || key === RULE_PARAM.OPTIONS ? entries
      : migrateResults(entries, key !== RULE_PARAM.EFFECTS, heroPower)
  }

  return migrated
}

type Stored = Record<string, unknown>

function migrateResults(entries: unknown[], wrapped: boolean, heroPower: boolean) {
  const groups = new Map<unknown, Stored[]>()

  return entries.flatMap(entry => {
    if (!entry || typeof entry !== 'object') return [entry]

    const row = entry as Stored
    const source = wrapped ? row.rule : row
    if (!source || typeof source !== 'object') return [entry]

    const group = heroPower ? row.kind : undefined
    const previous = groups.get(group) ?? []
    const rules = splitLegacyRule(source as Stored, previous)

    previous.push(...rules)
    groups.set(group, previous)

    return rules.map((rule, i) => !wrapped ? rule : i === 0 ? { ...row, rule }
      : { id: row.id + '/result-' + i, kind: row.kind, rule })
  })
}

const LEGACY_FUEL = 'consumeHandFuelForDamage'
const LEGACY_SURVIVOR = 'createCardIfTargetSurvives'
const LEGACY_SACRIFICE_STATS = 'sacrificedStats'

function splitLegacyRule(source: Stored, previous: Stored[]) {
  const resultIndex = previous.length
  const { handStatBonus, fallbackDraw, drawOnSuccess, drawIfTargetAlreadyHasStatus, gainSacrificedStats, ...rule } = source
  const { trigger, activeZone, type } = rule
  const rules: Stored[] = [rule]
  const follow = (effect: Stored) => rules.push({ trigger, activeZone, ...effect })

  if (handStatBonus !== undefined) {
    const bonus = handStatBonus as Stored
    if (type !== EFFECT.SEARCH_CARD || rule.to !== CARD_ZONE.HAND || !Number.isSafeInteger(bonus?.attack)
      || !Number.isSafeInteger(bonus?.health)) throw new Error('Invalid search hand bonus')

    follow({ type: EFFECT.BUFF, target: EFFECT_TARGET.HAND_UNITS, attack: bonus.attack, health: bonus.health,
      resultRefs: { target: { resultIndex, field: FIELD.MOVED } } })
  }
  if (fallbackDraw !== undefined) {
    if (type !== EFFECT.SEARCH_CARD) throw new Error('Invalid fallback draw')

    rule.optionalTarget = true
    follow({ type: EFFECT.DRAW, amount: fallbackDraw, resultRefs: { condition: { resultIndex, field: FIELD.MOVED, min: 0, max: 0 } } })
  }
  if (drawOnSuccess !== undefined) {
    if (type !== EFFECT.REPAIR) throw new Error('Invalid repair draw')

    follow({ type: EFFECT.DRAW, amount: drawOnSuccess, resultRefs: { condition: { resultIndex, field: FIELD.HEALED } } })
  }
  if (drawIfTargetAlreadyHasStatus !== undefined) {
    const draw = drawIfTargetAlreadyHasStatus as Stored
    if (type !== EFFECT.APPLY_STATUS || !draw) throw new Error('Invalid prior status draw')

    follow({ type: EFFECT.DRAW, amount: draw.amount, resultRefs: {
      condition: { resultIndex, field: FIELD.PRIOR_STATUS, status: draw.status },
    } })
  }
  if (gainSacrificedStats !== undefined) {
    if (type !== EFFECT.SACRIFICE_UNIT || typeof gainSacrificedStats !== 'boolean') throw new Error('Invalid sacrifice bonus')

    if (gainSacrificedStats) follow({ type: EFFECT.BUFF, target: EFFECT_TARGET.SELF, resultRefs: {
      attack: { resultIndex, field: FIELD.ATTACK }, health: { resultIndex, field: FIELD.HEALTH },
    } })
  }
  if (type === EFFECT.SACRIFICE_UNIT && Array.isArray(rule.effects)
    && rule.effects.some(child => child?.summonTransform?.statBonus === LEGACY_SACRIFICE_STATS)) {
    const children = rule.effects

    delete rule.effects
    for (const child of children) {
      const inherits = child.summonTransform?.statBonus === LEGACY_SACRIFICE_STATS
      const transform = { ...child.summonTransform }

      delete transform.statBonus
      follow({ ...child, ...(inherits && { summonTransform: Object.keys(transform).length ? transform : undefined }),
        resultRefs: { condition: { resultIndex, field: FIELD.SACRIFICED }, ...(inherits && {
          summonAttack: { resultIndex, field: FIELD.ATTACK }, summonHealth: { resultIndex, field: FIELD.HEALTH },
        }) } })
    }
  }
  if (type === LEGACY_SURVIVOR && rule.targetKey) {
    const earlier = previous.findLastIndex(item => item.targetKey === rule.targetKey && item.trigger === trigger && item.activeZone === activeZone)

    if (earlier >= 0) {
      delete rule.target
      delete rule.targetKey
      rule.type = EFFECT.CREATE_CARD
      rule.resultRefs = { condition: { resultIndex: earlier, field: FIELD.SURVIVORS } }
    }
  }
  if (type === LEGACY_FUEL) {
    const { perCard, baseAmount, cardIds, ...damage } = rule

    rules[0] = { trigger, activeZone, type: EFFECT.CONSUME_SELECTED_CARDS, cardIds, conditions: rule.conditions }
    follow({ ...damage, type: EFFECT.DAMAGE, resultRefs: {
      amount: { resultIndex, field: FIELD.CONSUMED, multiplier: perCard, offset: baseAmount },
    } })
  }

  return rules
}
