import { STATUS } from '../../constants/battleMechanics.ts'
import { EFFECT_TARGET, TRIGGER } from '../../constants/effects.ts'
import { cardsById } from '../../data/cards/index.ts'
import { automaticSelection } from './autoChoice.ts'
import { emptySlots } from './board.ts'
import { effectiveCardCost } from './cardCost.ts'
import { dealDamage } from './damage.ts'
import { playSelections } from './effectPlan.ts'
import { queueTrigger } from './events.ts'
import { randomIndex } from './random.ts'
import { beginTurn, drawCards, opponent } from './setup.ts'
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

    state.actionSteps.unshift({ kind: 'turn', phase: 'forced', owner })
    playEntry(state, owner, entry, choices, slot)
    return
  }
}

export function turnStep(state: BattleState, step: Extract<ResolutionStep, { kind: 'turn' }>) {
  const { owner, phase } = step
  const player = state.players[owner]

  if (phase === 'forced') forcedPlay(state, owner)
  if (phase === 'draw') drawCards(state, owner, 1)
  if (phase === 'return') returnExiles(state, owner)
  if (phase === 'end') {
    for (const side of state.players) {
      for (const unit of side.board) tickStatus(unit?.statuses, STATUS.COOLING)
    }
    beginTurn(state, opponent(owner))
  }
  if (phase === 'start') {
    for (const unit of player.board) {
      if (unit) queueTrigger(state, owner, unit, TRIGGER.TURN_START)
    }
  }
  if (phase === 'poison') {
    for (const target of [player, ...player.board.filter(unit => unit !== null)]) {
      const poison = target.statuses?.[STATUS.POISON]

      if (!poison) continue

      const id = 'instanceId' in target ? target.instanceId : poison.applier === owner ? EFFECT_TARGET.FRIENDLY_HERO : 'hero'

      dealDamage(state, poison.applier, poison.sourceId, id, poison.stacks, 'poison')
      tickStatus(target.statuses, STATUS.POISON)
    }
    state.actionSteps.unshift({ kind: 'deaths' })
  }
}
