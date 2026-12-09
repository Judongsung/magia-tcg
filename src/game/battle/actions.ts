import { BATTLE_ACTION, BATTLE_FIELD, BATTLE_PHASE, MANA_TOKEN_ID } from '../../constants/battle/rules.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { battleCards } from './cards/cardCatalog.ts'
import { findHero } from '../../data/heroes/index.ts'
import { heroPowerInstanceId } from './players.ts'
import { emptySlots, unitPlacementSlots } from './board/board.ts'
import { effectiveCardCost } from './cards/cardCost.ts'
import { attackActions } from './combat/combat.ts'
import { summonPlacementActions } from './effects/board/summon.ts'
import { usesAutomaticChoices } from './resolution/autoChoice.ts'
import { COMPLETE_CHOICE, nextChoices, remainingChoices, selectionAt, selectionIndex, type ChoicePlan } from './resolution/choicePlan.ts'
import { conditionsMet } from './resolution/conditions.ts'
import { effectSelections, planCardPlay, supportsCard, type CardPlayPlan } from './resolution/effectPlan.ts'
import type { BattleAction, BattleCard, BattleState, EffectSelections, PlayerIndex } from './types.ts'

const PLAY_ACTION = {
  [CARD_TYPES.SPELL]: BATTLE_ACTION.CAST,
  [CARD_TYPES.EQUIPMENT]: BATTLE_ACTION.EQUIP,
  [CARD_TYPES.PROJECT]: BATTLE_ACTION.PROJECT,
} as const

export interface BattleActionGroup {
  actions: BattleAction[]
  choices: ChoicePlan
  cardPlan?: CardPlayPlan
}

function mulliganActions(hand: BattleCard[]): BattleAction[] {
  const selections: number[][] = [[]]

  for (const card of hand) selections.push(...selections.map(ids => [...ids, card.instanceId]))

  return selections.map(replace => ({ type: BATTLE_ACTION.MULLIGAN, replace }))
}

export function powerSelections(state: BattleState, owner: PlayerIndex) {
  const player = state.players[owner]
  const power = findHero(player.heroId)!.power

  if (!power.effects.length || player.powerUsed || player.mana < power.cost || !conditionsMet(state, owner, power.conditions)) return null

  return effectSelections(state, owner, heroPowerInstanceId(owner), power.effects)
}

export function* battleActionGroups(state: BattleState, owner: PlayerIndex, include: (action: BattleAction) => boolean = () => true): Generator<BattleActionGroup> {
  const group = (actions: BattleAction[], choices: ChoicePlan = COMPLETE_CHOICE) => ({ actions: actions.filter(include), choices })

  if (state.phase === BATTLE_PHASE.FINISHED) return
  if (state.pendingSummon) {
    yield group(summonPlacementActions(state, owner))

    return
  }
  if (state.pendingChoice) {
    if (state.pendingChoice.owner === owner) yield group([{ type: BATTLE_ACTION.SELECT_EFFECT, choices: {} }], state.pendingChoice.options)

    return
  }

  yield group([{ type: BATTLE_ACTION.SURRENDER }])

  const player = state.players[owner]

  if (state.phase === BATTLE_PHASE.MULLIGAN) {
    if (!player.mulliganDone) yield group(mulliganActions(player.hand))

    return
  }
  if (owner !== state.active) return

  const automatic = usesAutomaticChoices(state, owner)
  const slots = emptySlots(state, player)

  for (const entry of player.hand) {
    const card = battleCards(state).get(entry.cardId)!
    const instanceId = entry.instanceId

    if (card.id === MANA_TOKEN_ID) {
      if (effectiveCardCost(entry, card, state, owner) <= player.mana && supportsCard(card)) yield group([{ type: BATTLE_ACTION.MANA_TOKEN, instanceId }])
      continue
    }

    const actions: BattleAction[] = card.type === CARD_TYPES.UNIT
      ? unitPlacementSlots(state, player, card, slots).map(slot => ({ type: BATTLE_ACTION.SUMMON, instanceId, slot }))
      : [{ type: PLAY_ACTION[card.type], instanceId }]
    const possible = actions.filter(include)

    if (!possible.length || effectiveCardCost(entry, card, state, owner) > player.mana || !supportsCard(card)) continue
    if (card.project && (player.project || player.board.filter(Boolean).length > (card.project.boardUnitLimit ?? Infinity))) continue

    const cardPlan = planCardPlay(state, owner, card, instanceId, automatic)

    if (cardPlan.commitments) yield { actions: possible, choices: automatic ? COMPLETE_CHOICE : cardPlan.commitments, cardPlan }
  }

  const power: BattleAction = { type: BATTLE_ACTION.POWER }

  if (include(power)) {
    const choices = powerSelections(state, owner)

    if (choices) yield { actions: [power], choices: automatic ? COMPLETE_CHOICE : choices }
  }

  const attacks = new Map<number, BattleAction[]>()

  for (const action of attackActions(state, owner)) {
    if (action.type !== BATTLE_ACTION.ATTACK || !include(action)) continue

    const actions = attacks.get(action.attackerId) ?? []

    actions.push(action)
    attacks.set(action.attackerId, actions)
  }
  for (const actions of attacks.values()) yield { actions, choices: COMPLETE_CHOICE }
  yield group([{ type: BATTLE_ACTION.END_TURN }])
}

export function actionGroupSize(group: BattleActionGroup) {
  return BigInt(group.actions.length) * (group.choices?.count ?? 0n)
}

function withChoices(action: BattleAction, choices: EffectSelections): BattleAction {
  return Object.keys(choices).length ? { ...action, choices } as BattleAction : action
}

export function actionAt(group: BattleActionGroup, index: bigint): BattleAction | undefined {
  if (index < 0n || index >= actionGroupSize(group)) return

  const placements = BigInt(group.actions.length)
  const action = group.actions[Number(index % placements)]
  const choices = selectionAt(group.choices, index / placements)!

  return withChoices(action, choices)
}

export function describedBattleChoices(group: BattleActionGroup, action: BattleAction, picked: EffectSelections) {
  const decision = nextChoices(remainingChoices(group.choices, picked))

  return { options: decision.options, complete: decision.complete ? withChoices(action, picked) : undefined }
}

export function nextBattleChoices(group: BattleActionGroup, action: BattleAction, picked: EffectSelections) {
  const decision = describedBattleChoices(group, action, picked)

  return { options: decision.options.map(([key, value]) => [key, value] as const), complete: decision.complete }
}

function matchesActionSource(candidate: BattleAction, action: BattleAction) {
  if (candidate.type !== action.type) return false
  if (BATTLE_FIELD.REPLACE in candidate) {
    return BATTLE_FIELD.REPLACE in action && candidate.replace.length === action.replace.length && candidate.replace.every(id => action.replace.includes(id))
  }
  if (BATTLE_FIELD.ATTACKER_ID in candidate) {
    return BATTLE_FIELD.ATTACKER_ID in action && candidate.attackerId === action.attackerId && candidate.target === action.target
  }
  if (BATTLE_FIELD.INSTANCE_ID in candidate && BATTLE_FIELD.INSTANCE_ID in action && candidate.instanceId !== action.instanceId) return false
  if (BATTLE_FIELD.SLOT in candidate && BATTLE_FIELD.SLOT in action && candidate.slot !== action.slot) return false

  return true
}

export function actionIndex(group: BattleActionGroup, action: BattleAction) {
  const source = group.actions.findIndex(candidate => matchesActionSource(candidate, action))

  if (source < 0) return

  const index = selectionIndex(group.choices, BATTLE_FIELD.CHOICES in action ? action.choices ?? {} : {})

  return index === undefined ? undefined : index * BigInt(group.actions.length) + BigInt(source)
}

export function matchingActionGroup(state: BattleState, owner: PlayerIndex, action: BattleAction) {
  for (const group of battleActionGroups(state, owner, candidate => matchesActionSource(candidate, action))) {
    if (actionIndex(group, action) !== undefined) return group
  }
}

export function legalBattleActions(state: BattleState, owner: PlayerIndex) {
  const actions: BattleAction[] = []

  for (const group of battleActionGroups(state, owner)) {
    for (let index = 0n; index < actionGroupSize(group); index++) actions.push(actionAt(group, index)!)
  }

  return actions
}
