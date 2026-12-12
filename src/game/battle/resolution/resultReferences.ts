import { boardUnit } from '../board/positions.ts'
import { RESULT_FIELD as F, RESULT_USE as U, type ResultUse } from '../../../constants/cards/results.ts'
import { BATTLE_EVENT } from '../../../constants/battle/events.ts'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import { damageMultiplier, statBuffGain } from '../values.ts'
import type { CardEffect, ResultReference } from '../../cards/definition.ts'
import type { BattleState, EffectResult, EffectResults, PlayerIndex } from '../types.ts'

function readResult(state: BattleState, result: EffectResult, { field, status }: ResultReference) {
  if (field === F.DRAWN) return result.draws?.flatMap(draw => draw.kind === BATTLE_EVENT.DRAW ? [draw.instanceId] : []) ?? []
  if (field === F.TARGETS) return result.targets ?? []
  if (field === F.SURVIVORS) return result.targets?.filter(id => (boardUnit(state, id)?.health ?? 0) > 0) ?? []
  if (field === F.PRIOR_STATUS) return Number(result.priorStatuses?.includes(status!) ?? false)

  const value = result[field]

  return Array.isArray(value) ? value.map(entry => entry.instanceId) : value ?? 0
}

const COUNT_EFFECTS = new Set<string>([EFFECT.DRAW, EFFECT.SUMMON, EFFECT.CREATE_CARD, EFFECT.CREATE_ADJUSTED_CARD, EFFECT.CREATE_RANDOM_CARD])

export function resolveReferences(state: BattleState, owner: PlayerIndex, rule: CardEffect, results: EffectResults) {
  const effect = { ...rule }
  let ids: (string | number)[] | undefined
  let bonus = typeof rule.summonTransform?.statBonus === 'object' ? rule.summonTransform.statBonus : undefined

  for (const [key, ref] of Object.entries(rule.resultRefs!)) {
    const use = key as ResultUse
    const source = results[ref.resultIndex]
    if (!source) return

    const value = readResult(state, source, ref)
    if (use === U.TARGET) {
      if (!Array.isArray(value) || !value.length) return
      ids = value
      continue
    }

    const number = Array.isArray(value) ? value.length : value
    if (use === U.CONDITION) {
      if (number < (ref.min ?? 1) || (ref.max !== undefined && number > ref.max)) return
      continue
    }

    const multiplier = typeof ref.multiplier === 'object' ? damageMultiplier(state, owner, ref.multiplier) : ref.multiplier ?? 1
    const amount = number * multiplier + (ref.offset ?? 0)
    if (!Number.isSafeInteger(amount)) throw new Error('Invalid computed effect amount')
    if (use === U.SUMMON_ATTACK || use === U.SUMMON_HEALTH) {
      bonus = { attack: bonus?.attack ?? 0, health: bonus?.health ?? 0, [use === U.SUMMON_ATTACK ? U.ATTACK : U.HEALTH]: amount }
    } else if (use === U.AMOUNT && COUNT_EFFECTS.has(rule.type)) {
      if (amount <= 0) return
      effect.amount = Math.min(amount, MAX_EFFECT_CARD_COUNT)
    } else {
      if (use === U.AMOUNT && amount <= 0 && rule.type !== EFFECT.CHANGE_MANA) return
      effect[use] = amount
    }
  }
  if (bonus && (rule.resultRefs?.summonAttack || rule.resultRefs?.summonHealth)) {
    effect.summonTransform = { ...rule.summonTransform, statBonus: statBuffGain(state, owner, bonus.attack, bonus.health) }
  }

  return { effect, ids }
}
