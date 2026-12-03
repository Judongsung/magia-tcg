import { opponent } from '../players.ts'
import { BATTLE_EVENT, RESOLUTION_STEP, TURN_STEP } from '../../../constants/battle/events.ts'
import { BATTLE_END_REASON, BATTLE_FIELD, BATTLE_PHASE, BATTLE_RULES, HERO_TARGET } from '../../../constants/battle/rules.ts'
import { STATUS, DAMAGE_KIND, MECHANICS } from '../../../constants/battle/mechanics.ts'
import { EFFECT_TARGET, TRIGGER } from '../../../constants/cards/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { automaticSelection } from '../resolution/autoChoice.ts'
import { emptySlots, unitPlacementSlots } from '../board/board.ts'
import { effectiveCardCost } from '../cardCost.ts'
import { dealDamage } from '../combat/damage.ts'
import { planCardPlay } from '../resolution/effectPlan.ts'
import { publishBoardEvent } from '../hooks.ts'
import { randomIndex } from '../random.ts'
import { drawCards } from './drawCards.ts'
import { recordBattleEvent } from '../history.ts'
import { TURN_STATS } from '../../../constants/battle/stats.ts'
import { tickStatus } from '../board/status.ts'
import type { BattleState, PlayerIndex, ResolutionStep } from '../types.ts'
import { returnExiles } from '../board/zones.ts'
import { playEntry } from '../resolution/play.ts'

const TURN_START_SEQUENCE = [
  TURN_STEP.FORCED, TURN_STEP.RETURN, TURN_STEP.POISON, TURN_STEP.START, TURN_STEP.DRAW, TURN_STEP.FORCED,
] as const

export function beginTurn(state: BattleState, owner: PlayerIndex) {
  if (state.turn >= BATTLE_RULES.TURN_LIMIT) {
    state.phase = BATTLE_PHASE.FINISHED
    state.result = { winner: null, reason: BATTLE_END_REASON.TURN_LIMIT }

    return
  }

  state.active = owner
  state.turn++
  recordBattleEvent(state, owner, { kind: BATTLE_EVENT.TURN })

  const player = state.players[owner]

  player.maxMana = Math.min(BATTLE_RULES.MANA_LIMIT, player.maxMana + BATTLE_RULES.MANA_GROWTH)
  player.mana = player.maxMana
  player.powerUsed = false
  for (const stat of TURN_STATS) player.stats[stat] = 0
  for (const unit of player.board) {
    if (unit) unit.attacked = false
  }

  state.actionSteps.unshift(...TURN_START_SEQUENCE.map(phase => ({ kind: RESOLUTION_STEP.TURN, owner, phase })))
}

function forcedPlay(state: BattleState, owner: PlayerIndex) {
  const player = state.players[owner]
  const slots = emptySlots(player)

  if (!slots.length || owner !== state.active) return

  for (const entry of player.hand) {
    const card = cardsById.get(entry.cardId)!

    if (!card.forcedPlayFromHand || effectiveCardCost(entry, card, state, owner) > player.mana) continue

    const placements = unitPlacementSlots(player, card, slots)
    const { plans } = planCardPlay(state, owner, card, entry.instanceId, true)

    if (!plans || !placements.length) continue

    const slot = placements[randomIndex(state, placements.length)]
    const choices = automaticSelection(state, plans)

    state.actionSteps.unshift({ kind: RESOLUTION_STEP.TURN, phase: TURN_STEP.FORCED, owner })
    playEntry(state, owner, entry, choices, slot)

    return
  }
}

type TurnStep = Extract<ResolutionStep, { kind: typeof RESOLUTION_STEP.TURN }>
type TurnHandler = (state: BattleState, owner: PlayerIndex) => void

const TURN_HANDLERS: Record<TurnStep['phase'], TurnHandler> = {
  [TURN_STEP.FORCED]: forcedPlay,
  [TURN_STEP.DRAW]: (state, owner) => drawCards(state, owner, BATTLE_RULES.DRAWS_PER_TURN),
  [TURN_STEP.RETURN]: returnExiles,
  [TURN_STEP.END](state, owner) {
    for (const side of state.players) {
      for (const unit of side.board) tickStatus(unit?.statuses, STATUS.COOLING)
    }
    beginTurn(state, opponent(owner))
  },
  [TURN_STEP.START](state, owner) {
    publishBoardEvent(state, owner, TRIGGER.TURN_START)
  },
  [TURN_STEP.POISON](state, owner) {
    const player = state.players[owner]

    for (const target of [player, ...player.board.filter(unit => unit !== null)]) {
      const statuses = target.statuses
      const poison = statuses?.[STATUS.POISON]

      if (!statuses || !poison) continue

      const id = BATTLE_FIELD.INSTANCE_ID in target ? target.instanceId : poison.applier === owner ? EFFECT_TARGET.FRIENDLY_HERO : HERO_TARGET

      dealDamage(state, poison.applier, poison.sourceId, id, poison.stacks, DAMAGE_KIND.POISON)
      poison.stacks -= MECHANICS.POISON_STACK_DECAY
      if (poison.stacks <= 0) delete statuses[STATUS.POISON]
    }
    state.actionSteps.unshift({ kind: RESOLUTION_STEP.DEATHS })
  },
}

export function turnStep(state: BattleState, step: TurnStep) {
  TURN_HANDLERS[step.phase](state, step.owner)
}
