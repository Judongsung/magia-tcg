import { RESOLUTION_STEP } from '../../../src/constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_FIELD, COMBAT_TAGS, GRANTABLE_TAGS, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { CARD_ZONE, EFFECT, EFFECT_TARGET, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { targetStatus } from '../../../src/game/battle/board/status.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { effectTargetKey } from '../../../src/game/battle/effects/targets.ts'
import { heroCanPreventDamage } from '../../../src/game/battle/hooks.ts'
import { heroPowerInstanceId, opponent } from '../../../src/game/battle/players.ts'
import { conditionsMet, matchesUnit } from '../../../src/game/battle/resolution/conditions.ts'
import { selectedTargets } from '../../../src/game/battle/resolution/multipleTargets.ts'
import { planSteps } from '../../../src/game/battle/resolution/planSteps.ts'
import { effectDamage, statBuffGain } from '../../../src/game/battle/values.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import type { BattleAction, BattleCard, BattleState, PlayerIndex, TriggerStep } from '../../../src/game/battle/types.ts'

const TYPES = [EFFECT.SEARCH_CARD, EFFECT.SUMMON, EFFECT.DRAW, EFFECT.CREATE_CARD, EFFECT.BUFF, EFFECT.DAMAGE,
  EFFECT.HEAL, EFFECT.MOVE_CARD, EFFECT.GRANT_TAG, EFFECT.APPLY_STATUS, EFFECT.EXILE, EFFECT.CHANGE_MANA,
  EFFECT.CONNECT, EFFECT.DISCARD_FROM_HAND, EFFECT.SET_HEALTH, EFFECT.DESTROY_AND_EXILE, EFFECT.REPAIR]
export const EFFECT_COLUMNS = [
  'targetsEnemyHero', 'targetsOwnHero', 'heroDamage', 'heroKill', 'targetDamage', 'unitKill', 'removal',
  'chosenAttackBuff', 'chosenHealthBuff', 'chosenHeal', 'chosenDraw', 'chosenSummon', 'area', 'chosenMana',
  ...TYPES.map(type => 'active.' + type), ...GRANTABLE_TAGS.map(tag => 'grant.' + tag),
]
const EMPTY = EFFECT_COLUMNS.map(() => 0)

function actionTrigger(state: BattleState, owner: PlayerIndex, action: BattleAction, source?: BattleCard): TriggerStep | undefined {
  if (action.type === BATTLE_ACTION.SELECT_EFFECT) {
    const step = state.pendingChoice?.step

    return step?.kind === RESOLUTION_STEP.TRIGGER ? step : undefined
  }
  const kind = RESOLUTION_STEP.TRIGGER
  const trigger = TRIGGER.PLAY
  if (action.type === BATTLE_ACTION.POWER) {
    const cardId = state.players[owner].heroId

    return { owner, kind, trigger, source: { cardId, instanceId: heroPowerInstanceId(owner) }, effects: findHero(cardId)!.power.effects }
  }
  if (source) return { owner, kind, trigger, source }
}

// Read the selected branch of the engine's plan. Never execute effects, roll RNG or inspect a successor.
export function effectSignals(state: BattleState, owner: PlayerIndex, action: BattleAction, source?: BattleCard) {
  const trigger = actionTrigger(state, owner, action, source)
  if (!trigger) return EMPTY

  const choices = { ...state.pendingChoice?.committedPlay?.choices, ...(BATTLE_FIELD.CHOICES in action ? action.choices : {}) }
  const other = opponent(owner)
  const enemy = state.players[other]
  const tags = trigger.source.instanceId > 0 ? battleCards(state).get(trigger.source.cardId)?.tags : undefined
  const active = new Set<string>()
  const granted = new Set<string>()
  let face = false, friendlyHero = false, heroDamage = 0, unitDamage = 0, kill = false, removal = false
  let attack = 0, health = 0, heal = 0, draw = 0, summon = 0, area = false, mana = 0

  for (const step of planSteps(state, trigger, choices)) {
    if (step.kind !== RESOLUTION_STEP.EFFECT) continue
    const { effect, path } = step
    if (!conditionsMet(state, owner, effect.conditions)) continue
    active.add(effect.type)
    if (effect.tag && effect.type === EFFECT.GRANT_TAG) granted.add(effect.tag)
    if (effect.type === EFFECT.BUFF) {
      const bonus = statBuffGain(state, owner, effect.attack ?? 0, effect.health ?? 0)

      attack += bonus.attack
      health += bonus.health
    }
    if (effect.type === EFFECT.HEAL) heal += effect.amount ?? 0
    if (effect.type === EFFECT.CHANGE_MANA) mana += effect.amount ?? 0
    if (effect.type === EFFECT.DRAW) draw += effect.amount ?? 1
    if (effect.type === EFFECT.SUMMON) summon += effect.amount ?? 1
    const selected: (number | string)[] = effect.selection ? selectedTargets(path, choices) : [choices[effectTargetKey(effect, path)]]
    const hitsHero = effect.target === EFFECT_TARGET.ENEMY_HERO || selected.includes(HERO_TARGET)
    const all = effect.target === EFFECT_TARGET.ENEMY_UNITS
    face ||= hitsHero
    friendlyHero ||= effect.target === EFFECT_TARGET.FRIENDLY_HERO || selected.includes(EFFECT_TARGET.FRIENDLY_HERO)
    area ||= all || effect.target === EFFECT_TARGET.FRIENDLY_UNITS
    const victims = enemy.board.filter(unit => unit && (all || selected.includes(unit.instanceId)))

    if (victims.length && (effect.type === EFFECT.EXILE || effect.type === EFFECT.DESTROY_AND_EXILE ||
      effect.type === EFFECT.MOVE_CARD && effect.to !== CARD_ZONE.BOARD)) removal = true
    if (effect.type !== EFFECT.DAMAGE) continue

    const filter = effect.amountPerFriendlyUnit
    const base = filter ? state.players[owner].board.filter(u => u && u.health > 0 && matchesUnit(state, u, filter)).length : effect.amount
    if (base === undefined) continue

    function damage(id: string | number) {
      const bonus = effect.amountIfTargetHasStatus
      const status = bonus && targetStatus(state, owner, id)?.store[bonus.status]

      return effectDamage(state, owner, bonus && status && status.stacks > 0 ? bonus.amount : base!, tags)
    }

    if (hitsHero) heroDamage += damage(HERO_TARGET)
    for (const unit of victims) {
      if (!unit || unit.tags.includes(COMBAT_TAGS.SHIELD)) continue
      const amount = Math.max(0, damage(unit.instanceId) - (unit.damageReduction ?? 0))

      unitDamage += amount
      kill ||= !unit.links?.length && amount >= unit.health
    }
  }
  const lethal = heroDamage >= enemy.health && !heroCanPreventDamage(state, other)

  return [face, friendlyHero, heroDamage, lethal, unitDamage, kill, removal, attack, health, heal, draw, summon, area, mana,
    ...TYPES.map(type => active.has(type)), ...GRANTABLE_TAGS.map(tag => granted.has(tag))]
}
