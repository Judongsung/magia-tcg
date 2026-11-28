import { opponent } from './players.ts'
import { RESOLUTION_STEP, TURN_STEP } from '../../constants/battleEvents.ts'
import { HERO_TARGET, BATTLE_RULES, BATTLE_FIELD } from '../../constants/battle.ts'
import { STATUS, DAMAGE_KIND } from '../../constants/battleMechanics.ts'
import { EFFECT_TARGET, TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { automaticSelection } from './autoChoice.ts'
import { emptySlots } from './board.ts'
import { effectiveCardCost } from './cardCost.ts'
import { dealDamage } from './damage.ts'
import { playSelections } from './effectPlan.ts'
import { queueTrigger } from './events.ts'
import { randomIndex } from './random.ts'
import { beginTurn, drawCards } from './setup.ts'
import { tickStatus } from './status.ts'
import type { BattleState, PlayerIndex, ResolutionStep } from './types.ts'
import { returnExiles } from './zones.ts'
import { playEntry } from './play.ts'

function forcedPlay(state: BattleState, owner: PlayerIndex) {
  const player = state.players[owner]
  const slots = emptySlots(player)

  if (!slots.length || owner !== state.active) return

  for (const entry of player.hand) {
    const card = cardsById.get(entry.cardId)!

    if (!card.forcedPlayFromHand || effectiveCardCost(entry, card, state, owner) > player.mana) continue

    const plans = playSelections(state, owner, card, entry.instanceId)

    if (!plans.length) continue

    const slot = slots[randomIndex(state, slots.length)]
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
    const player = state.players[owner]

    for (const unit of player.board) {
      if (unit) queueTrigger(state, owner, unit, TRIGGER.TURN_START)
    }
  },
  [TURN_STEP.POISON](state, owner) {
    const player = state.players[owner]

    for (const target of [player, ...player.board.filter(unit => unit !== null)]) {
      const poison = target.statuses?.[STATUS.POISON]

      if (!poison) continue

      const id = BATTLE_FIELD.INSTANCE_ID in target ? target.instanceId : poison.applier === owner ? EFFECT_TARGET.FRIENDLY_HERO : HERO_TARGET

      dealDamage(state, poison.applier, poison.sourceId, id, poison.stacks, DAMAGE_KIND.POISON)
      tickStatus(target.statuses, STATUS.POISON)
    }
    state.actionSteps.unshift({ kind: RESOLUTION_STEP.DEATHS })
  },
}

export function turnStep(state: BattleState, step: TurnStep) {
  TURN_HANDLERS[step.phase](state, step.owner)
}
