import { RESOLUTION_STEP } from '../../../src/constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_FIELD, COMBAT_TAGS, GRANTABLE_TAGS, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { CARD_ZONE, EFFECT, EFFECT_SIDE, EFFECT_TARGET, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { targetStatus } from '../../../src/game/battle/board/status.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { cardStatBonus } from '../../../src/game/battle/board/statModifiers.ts'
import { isChosenTarget } from '../../../src/game/cards/effectSpecs.ts'
import { equipmentBonus } from '../../../src/game/cards/definition.ts'
import { effectTargetKey } from '../../../src/game/battle/effects/targets.ts'
import { heroCanPreventDamage } from '../../../src/game/battle/hooks.ts'
import { heroPowerInstanceId, opponent } from '../../../src/game/battle/players.ts'
import { conditionsMet, matchesUnit } from '../../../src/game/battle/resolution/conditions.ts'
import { selectedTargets } from '../../../src/game/battle/resolution/multipleTargets.ts'
import { planSteps } from '../../../src/game/battle/resolution/planSteps.ts'
import { resolveReferences } from '../../../src/game/battle/resolution/resultReferences.ts'
import { effectDamage, statBuffGain } from '../../../src/game/battle/values.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import type { BattleAction, BattleCard, BattleState, EffectResults, PlayerIndex, TriggerStep } from '../../../src/game/battle/types.ts'
import { manaOptions, NO_MANA_OPTIONS } from './manaOptions.ts'
import { turnDamage, type ReadyAttacks } from './turnDamage.ts'
import type { choiceOutcomes } from './choiceOutcomes.ts'

const TARGET_KIND = { UNIT: 'unit', HERO: 'hero' } as const
const TYPES = [EFFECT.SEARCH_CARD, EFFECT.SUMMON, EFFECT.DRAW, EFFECT.CREATE_CARD, EFFECT.BUFF, EFFECT.DAMAGE,
  EFFECT.HEAL, EFFECT.MOVE_CARD, EFFECT.GRANT_TAG, EFFECT.APPLY_STATUS, EFFECT.EXILE, EFFECT.CHANGE_MANA,
  EFFECT.CONNECT, EFFECT.DISCARD_FROM_HAND, EFFECT.SET_HEALTH, EFFECT.DESTROY_AND_EXILE, EFFECT.REPAIR]
export const EFFECT_COLUMNS = [
  'targetsEnemyHero', 'targetsOwnHero', 'heroDamage', 'heroKill', 'targetDamage', 'unitKill', 'removal',
  'chosenAttackBuff', 'chosenHealthBuff', 'chosenHeal', 'chosenDraw', 'chosenSummon', 'area', 'chosenMana',
  ...TYPES.map(type => 'active.' + type), ...GRANTABLE_TAGS.map(tag => 'grant.' + tag),
]
const EMPTY = EFFECT_COLUMNS.map(() => 0)
const EMPTY_WITH_MANA = [...EMPTY, ...NO_MANA_OPTIONS]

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
export function effectSignals(state: BattleState, owner: PlayerIndex, action: BattleAction, source: BattleCard | undefined,
  cost: number, { dynamic, extended, ready, resources, branches, outcomes }: {
    dynamic: boolean; extended: boolean; ready?: ReadyAttacks; resources: boolean; branches: boolean
    outcomes?: ReturnType<typeof choiceOutcomes>
  }) {
  const trigger = actionTrigger(state, owner, action, source)
  if (!trigger) return resources ? EMPTY_WITH_MANA : EMPTY

  const choices = { ...state.pendingChoice?.committedPlay?.choices, ...(BATTLE_FIELD.CHOICES in action ? action.choices : {}) }
  const other = opponent(owner)
  const enemy = state.players[other]
  const tags = trigger.source.instanceId > 0 ? battleCards(state).get(trigger.source.cardId)?.tags : undefined
  const active = new Set<string>()
  const granted = new Set<string>()
  const scopes = new Map<EffectResults, EffectResults>()
  const own = state.players[owner]
  const projection = ready && state.active === owner ? turnDamage(state, owner, ready, action, source) : undefined
  let handKnown = true
  let manaKnown = true
  let face = false, friendlyHero = false, heroDamage = 0, unitDamage = 0, kill = false, removal = false
  let attack = 0, health = 0, heal = 0, draw = 0, summon = 0, area = false, mana = 0

  const steps = planSteps(state, trigger, choices)
  if (extended && action.type === BATTLE_ACTION.EQUIP && source) {
    const bonus = equipmentBonus(battleCards(state).get(source.cardId)!, cardStatBonus(source))
    projection?.equip(bonus.attack ?? 0)
    attack += bonus.attack ?? 0
    health += bonus.health ?? 0
    for (const tag of bonus.grantTags ?? []) granted.add(tag)
    // Equipping also fires a separate trigger after the ordinary play effects.
    steps.push(...planSteps(state, { ...trigger, trigger: TRIGGER.EQUIP }, choices))
  }

  for (const [index, step] of steps.entries()) {
    if (step.kind !== RESOLUTION_STEP.EFFECT) continue
    const { path, resultIndex } = step
    let effect = step.effect
    let referenced: (string | number)[] | undefined
    if (!conditionsMet(state, owner, effect.conditions)) continue
    const target = branches && effect.target === EFFECT_TARGET.BRANCH_TARGET
      ? step.context?.branchTarget : choices[effectTargetKey(effect, path)]
    if (branches && effect.type === EFFECT.BRANCH_BY_TARGET_KIND) {
      // Only follow an already selected target. A random selector would need the engine's RNG.
      if (target === undefined || (!isChosenTarget(effect.target) && effect.target !== EFFECT_TARGET.BRANCH_TARGET)) continue
      const kind = typeof target === 'number' ? TARGET_KIND.UNIT : TARGET_KIND.HERO
      const side = target === EFFECT_TARGET.FRIENDLY_HERO ? EFFECT_SIDE.FRIENDLY : EFFECT_SIDE.ENEMY
      const branch = effect.branches?.find(b => b.kind === kind && b.side === side)
      if (branch) {
        const context = { ...step.context, branchTarget: target, results: [] }
        const event = { ...trigger, effects: branch.effects, path: path + '/' + kind, context }

        steps.splice(index + 1, 0, ...planSteps(state, event, choices))
      }
      continue
    }
    const scope = step.context?.results
    let known = !effect.resultRefs
    if (dynamic && scope && resultIndex !== undefined) {
      // Each choice branch owns its result indices. Do not mutate a pending trigger's context.
      const results = scopes.get(scope) ?? scope.slice()
      scopes.set(scope, results)
      if (effect.resultRefs && Object.values(effect.resultRefs).every(ref => results[ref.resultIndex])) {
        const resolved = resolveReferences(state, owner, effect, results)
        if (!resolved) continue
        effect = resolved.effect
        known = true
        if (extended) referenced = resolved.ids
      }
      const type = effect.type
      if (extended && type === EFFECT.SET_HEALTH && effect.amount !== undefined && effect.target === EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT) {
        const unit = own.board.find(u => u && u.instanceId === choices[effectTargetKey(effect, path)])
        if (unit && unit.health > 0) {
          const remaining = Math.min(unit.maxHealth, effect.amount)
          results[resultIndex] = { type, path, targets: [unit.instanceId], healthLost: Math.max(0, unit.health - remaining) }
        }
      }
      if (handKnown && type === EFFECT.COUNT_HAND_CARDS) {
        const handCardCount = own.hand.filter(c => c.instanceId !== source?.instanceId &&
          (!effect.cardId || c.cardId === effect.cardId)).length
        results[resultIndex] = { type, path, handCardCount }
      }
      if ((manaKnown || outcomes) && type === EFFECT.SPEND_ALL_MANA) {
        results[resultIndex] = { type, path, manaSpent: outcomes?.mana ?? Math.max(0, own.mana - cost) }
      }
      if (handKnown && type === EFFECT.MOVE_CARD && effect.target === EFFECT_TARGET.CHOSEN_HAND_CARD &&
        effect.to === CARD_ZONE.GRAVEYARD && effect.selection) {
        const ids = selectedTargets(path, choices)
        const movedCards = own.hand.filter(c => ids.includes(c.instanceId)).map(c => ({ owner, ...c }))
        if (ids.length === movedCards.length) results[resultIndex] = { type, path, movedCards }
      }
      if (type !== EFFECT.COUNT_HAND_CARDS && type !== EFFECT.SPEND_ALL_MANA) handKnown = false
      if (type !== EFFECT.COUNT_HAND_CARDS) manaKnown = false
    }
    active.add(effect.type)
    const selected: (number | string)[] = effect.selection ? selectedTargets(path, choices) : target === undefined ? [] : [target]
    if (known) outcomes?.observe(effect, selected)
    if (known && (effect.type === EFFECT.SUMMON || effect.to === CARD_ZONE.BOARD)) {
      projection?.summon(effect, selected)
    }
    if (effect.tag && effect.type === EFFECT.GRANT_TAG) granted.add(effect.tag)
    if (effect.type === EFFECT.BUFF) {
      const bonus = statBuffGain(state, owner, effect.attack ?? 0, effect.health ?? 0)

      attack += bonus.attack
      health += bonus.health
      if (known) projection?.buff(effect, selected, bonus.attack, referenced)
    }
    if (effect.type === EFFECT.HEAL) heal += effect.amount ?? 0
    if (effect.type === EFFECT.CHANGE_MANA) mana += effect.amount ?? 0
    if (effect.type === EFFECT.DRAW) draw += effect.amount ?? 1
    if (effect.type === EFFECT.SUMMON) summon += effect.amount ?? 1
    const hitsHero = effect.target === EFFECT_TARGET.ENEMY_HERO || selected.includes(HERO_TARGET)
    const all = effect.target === EFFECT_TARGET.ENEMY_UNITS
    face ||= hitsHero
    friendlyHero ||= effect.target === EFFECT_TARGET.FRIENDLY_HERO || selected.includes(EFFECT_TARGET.FRIENDLY_HERO)
    area ||= !referenced && (all || effect.target === EFFECT_TARGET.FRIENDLY_UNITS)
    const victims = enemy.board.filter(unit => unit && (all || selected.includes(unit.instanceId))
      && (!referenced || referenced.includes(unit.instanceId)))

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
  // v5 expands the kill hint to include available follow-up attacks. The
  // separate heroDamage column still reports damage from the effect itself.
  const lethal = (projection?.total(heroDamage) ?? heroDamage) >= enemy.health && !heroCanPreventDamage(state, other)

  const signals = [face, friendlyHero, heroDamage, lethal, unitDamage, kill, removal, attack, health, heal, draw, summon, area, mana,
    ...TYPES.map(type => active.has(type)), ...GRANTABLE_TAGS.map(tag => granted.has(tag))]

  if (resources) {
    // Compound effects can change the hand or board before the mana is available.
    const direct = mana > cost && active.size === 1 && active.has(EFFECT.CHANGE_MANA)

    signals.push(...(direct ? manaOptions(state, owner, action, cost, mana) : NO_MANA_OPTIONS))
  }

  return signals
}
