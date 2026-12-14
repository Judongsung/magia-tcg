import { STATUS } from '../constants/battle/mechanics.ts'
import { BATTLE_VALUE } from '../constants/battle/values.ts'
import { EFFECT } from '../constants/cards/effects.ts'
import { effectOwner } from '../game/battle/players.ts'
import { battleCards } from '../game/battle/cards/cardCatalog.ts'
import { valueSources } from '../game/battle/hooks.ts'
import { buffAmount, damageMultiplier, effectDamage, statusStacks, valueAdjustment } from '../game/battle/values.ts'
import { cardStatBonus } from '../game/battle/board/statModifiers.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../game/battle/types.ts'
import { baseUnitStats, type CardDefinition, type CardEffect, type SummonTransform } from '../game/cards/definition.ts'
import type { HeroDefinition } from '../game/heroes/definition.ts'
import { appendPassiveAbilities, renderRuleText, resolveAbilityText, type CombatNumberFormatters } from './abilityTemplate.ts'
import type { AbilityText, GameText } from './types.ts'

function hasModifiers(state: BattleState) {
  return Boolean(state.valueModifiers?.length || valueSources(state)?.length)
}

function displayEffect(state: BattleState, owner: PlayerIndex, effect: CardEffect, tags?: readonly string[]): CardEffect {
  const display = { ...effect }
  const applier = effectOwner(owner, effect.applierSide)

  if (effect.type === EFFECT.APPLY_STATUS && effect.status) {
    display.stacks = statusStacks(state, applier, effect.status, effect.stacks)
    const alternate = effect.ifTargetHasStatus

    if (alternate) display.ifTargetHasStatus = { ...alternate, stacks: statusStacks(state, applier, alternate.applyStatus, alternate.stacks) }
  }
  if (effect.type === EFFECT.EXTEND_STATUS && effect.status === STATUS.POISON && effect.duration !== undefined && effect.duration !== null) {
    display.duration = statusStacks(state, owner, effect.status, effect.duration)
  }
  const amountRef = effect.resultRefs?.amount

  if (typeof amountRef?.multiplier === 'object') {
    const multiplier = damageMultiplier(state, owner, amountRef.multiplier)

    display.resultRefs = { ...effect.resultRefs, amount: { ...amountRef, multiplier } }
  }
  if (effect.type === EFFECT.DAMAGE && effect.amount !== undefined) display.amount = effectDamage(state, owner, effect.amount, tags)
  if (effect.type === EFFECT.DAMAGE && effect.amountIfTargetHasStatus) {
    const { status, amount } = effect.amountIfTargetHasStatus

    display.amountIfTargetHasStatus = { status, amount: effectDamage(state, owner, amount, tags) }
  }
  if (effect.type === EFFECT.BUFF) {
    if (effect.attack !== undefined) display.attack = buffAmount(state, owner, BATTLE_VALUE.BUFF_ATTACK, effect.attack)
    if (effect.health !== undefined) display.health = buffAmount(state, owner, BATTLE_VALUE.BUFF_HEALTH, effect.health)
  }
  const child = (rule: CardEffect) => displayEffect(state, owner, rule, tags)

  if (effect.effects) display.effects = effect.effects.map(rule => displayEffect(state, effectOwner(owner, effect.side), rule, tags))
  if (effect.options) display.options = effect.options.map(option => ({ ...option, effects: option.effects.map(child) }))
  if (effect.branches) display.branches = effect.branches.map(branch => ({ ...branch, effects: branch.effects.map(child) }))

  return display
}

function variableDamage(effect: CardEffect): boolean {
  return effect.type === EFFECT.DAMAGE_FROM_STATUS || (effect.type === EFFECT.DAMAGE && !!effect.resultRefs?.amount) || Boolean(effect.amountPerFriendlyUnit)
    || Boolean(effect.options?.some(option => option.effects.some(variableDamage)))
    || Boolean(effect.effects?.some(variableDamage))
    || Boolean(effect.branches?.some(branch => branch.effects.some(variableDamage)))
}

function describeVariableDamage(copy: AbilityText, effects: CardEffect[], state: BattleState, owner: PlayerIndex, text: GameText, tags?: readonly string[]) {
  const adjustment = valueAdjustment(state, owner, BATTLE_VALUE.EFFECT_DAMAGE, { tags })

  if (!adjustment || !effects.some(variableDamage)) return copy

  const note = text.battle.variableDamageAdjustment.replace('{amount}', String(adjustment))

  return { ...copy, text: copy.text + note, textParts: [...copy.textParts ?? [copy.text], note] }
}

function summonStats(state: BattleState, owner: PlayerIndex, card: CardDefinition, transform?: SummonTransform, entry?: BattleCard) {
  const base = baseUnitStats(card, transform, cardStatBonus(entry))
  const options = {
    tags: transform?.grantTags ? [...card.tags, ...transform.grantTags] : card.tags,
    entering: transform?.suppressIntrinsicAuras ? undefined : card.valueModifiers,
  }

  return {
    attack: Math.max(0, base.attack + valueAdjustment(state, owner, BATTLE_VALUE.UNIT_ATTACK, options)),
    health: Math.max(1, base.health + valueAdjustment(state, owner, BATTLE_VALUE.UNIT_HEALTH, options)),
  }
}

export function expectedUnitStats(state: BattleState, owner: PlayerIndex, card: CardDefinition, entry?: BattleCard) {
  return card.attack === undefined || card.health === undefined ? {} : summonStats(state, owner, card, undefined, entry)
}

function battleFormatters(state: BattleState, owner: PlayerIndex, tags?: readonly string[]): CombatNumberFormatters {
  return {
    summonStats: (card, effect) => summonStats(state, effectOwner(owner, effect.side), card, effect.summonTransform),
    [BATTLE_VALUE.EFFECT_DAMAGE]: (base: number) => effectDamage(state, owner, base, tags),
    [BATTLE_VALUE.BUFF_ATTACK]: (base: number) => buffAmount(state, owner, BATTLE_VALUE.BUFF_ATTACK, base),
    [BATTLE_VALUE.BUFF_HEALTH]: (base: number) => buffAmount(state, owner, BATTLE_VALUE.BUFF_HEALTH, base),
  }
}

export function battleCardView(state: BattleState, owner: PlayerIndex, card: CardDefinition, text: GameText) {
  const template = text.cardTemplates?.[card.id]
  const base = text.cards[card.id]

  if (!hasModifiers(state) && !card.valueModifiers?.length) return { card, copy: base }

  const effects = card.effects.map(effect => displayEffect(state, owner, effect, card.tags))
  const display = { ...card, ...expectedUnitStats(state, owner, card), effects }
  const formatters = battleFormatters(state, owner, card.tags)
  const copy = template ? resolveAbilityText(template, display, { ...text, cardDefinitions: battleCards(state) }, card.id, formatters) : base

  return { card: display, copy: describeVariableDamage(copy, card.effects, state, owner, text, card.tags) }
}

export function battlePowerText(state: BattleState, owner: PlayerIndex, hero: HeroDefinition, text: GameText) {
  const template = text.powerTemplates?.[hero.id]

  if (!template || !hasModifiers(state)) return text.heroes[hero.id].power

  const child = (effect: CardEffect) => displayEffect(state, owner, effect)
  const power = { ...hero.power, effects: hero.power.effects.map(child) }

  if (power.passive) power.passive = { ...power.passive, effects: power.passive.effects.map(child) }

  const formatters = battleFormatters(state, owner)
  const lookup = { ...text, cardDefinitions: battleCards(state) }
  const active = resolveAbilityText(template, power, lookup, hero.id, formatters)
  const passive = template.passiveText && renderRuleText(template.passiveText, power, lookup, hero.id, undefined, formatters)

  const copy = passive ? appendPassiveAbilities(active, [passive.textParts ?? [passive.text]], text.keywords) : active

  return describeVariableDamage(copy, [...power.effects, ...power.passive?.effects ?? []], state, owner, text)
}
