import { useMemo, useState } from 'react'
import { BATTLE_SELECTION } from '../../../constants/battle/input.ts'
import { BATTLE_ACTION, BATTLE_FIELD, HERO_TARGET } from '../../../constants/battle/rules.ts'
import { EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { actionAt, actionGroupSize, battleActionGroups, nextBattleChoices } from '../../../game/battle/actions.ts'
import type { BattleAction, BattleState, EffectSelections, PlayerIndex } from '../../../game/battle/types.ts'
import { trainingActionGroups } from '../../../game/tutorial/training.ts'
import type { TutorialStep } from '../../../game/tutorial/chapters.ts'
import { resolveBattleAction, type BattleResolution } from '../playback/battleResolution.ts'
import { nextEffectChoices, type EffectOption } from './effectChoices.ts'
import { useBattleDrag } from './useBattleDrag.ts'
import { useMultiSelection } from './useMultiSelection.ts'

export type BattleInput = ReturnType<typeof useBattleInput>

type Selection = { kind: typeof BATTLE_SELECTION.HAND | typeof BATTLE_SELECTION.ATTACK; id: number; slot?: number }
  | { kind: typeof BATTLE_SELECTION.POWER; placement?: BattleResolution }

export function useBattleInput({ state, busy, step, onTrainingTurnEnd, onCommit, selectCard, dismissHover }: {
  state: BattleState
  busy: boolean
  step?: TutorialStep
  onTrainingTurnEnd?: (state: BattleState) => void
  onCommit: (resolution: BattleResolution) => void
  selectCard: () => void
  dismissHover: () => void
}) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const [picked, setPicked] = useState<EffectSelections>({})
  const { selected: targets, toggle: toggleTarget, clear: clearTargets } = useMultiSelection()
  const groupsByAction = useMemo(() => {
    const groups = busy ? [] : step ? trainingActionGroups(state, step) : battleActionGroups(state, 0)

    return new Map([...groups].flatMap(group => group.actions.map(action => [action, group] as const)))
  }, [state, step, busy])
  const actions = [...groupsByAction.keys()]
  const powerPlacement = selection?.kind === BATTLE_SELECTION.POWER ? selection.placement : undefined
  const placementActions = powerPlacement ? [...battleActionGroups(powerPlacement.next, 0)].flatMap(group => group.actions) : actions
  const pendingSummon = powerPlacement?.next.pendingSummon ?? state.pendingSummon
  const selectedActions = actions.filter(a => {
    if (selection?.kind === BATTLE_SELECTION.HAND) return BATTLE_FIELD.INSTANCE_ID in a && a.instanceId === selection.id
    if (selection?.kind === BATTLE_SELECTION.ATTACK) return a.type === BATTLE_ACTION.ATTACK && a.attackerId === selection.id

    return selection?.kind === BATTLE_SELECTION.POWER && a.type === BATTLE_ACTION.POWER
  })
  const isPlacement = Boolean(pendingSummon) || (selection?.kind === BATTLE_SELECTION.HAND && selection.slot === undefined && selectedActions.some(a => a.type === BATTLE_ACTION.SUMMON))
  let choiceAction: BattleAction | undefined

  if (!powerPlacement) {
    choiceAction = state.pendingChoice ? actions[0] : selectedActions.find(action => action.type !== BATTLE_ACTION.ATTACK &&
      (action.type !== BATTLE_ACTION.SUMMON || (selection?.kind === BATTLE_SELECTION.HAND && selection.slot === action.slot)))
  }

  const choiceGroup = choiceAction && groupsByAction.get(choiceAction)
  const decision = nextEffectChoices(choiceGroup, choiceAction, picked, state, targets)
  const directOption = (value: number | string | undefined) => decision.options.find(option => option.direct && option.value === value)
  const menuOptions = decision.options.filter(option => !option.direct)
  const activeCard = selection?.kind === BATTLE_SELECTION.HAND ? state.players[0].hand.find(entry => entry.instanceId === selection.id)?.cardId
    : state.pendingChoice && BATTLE_FIELD.SOURCE in state.pendingChoice.step ? state.pendingChoice.step.source.cardId : undefined

  function select(next: Selection | null) {
    setPicked({})
    clearTargets()
    setSelection(next)
  }

  function pickEffect(option: EffectOption) {
    if (option.unavailable) return
    if ((decision.multiple || decision.discard) && typeof option.value === 'number') {
      toggleTarget(option.value, !decision.multiple)
      dismissHover()

      return
    }

    advance({ [option.key]: option.value })
  }

  function advance(choices: EffectSelections) {
    const next = { ...picked, ...choices }
    const remaining = nextEffectChoices(choiceGroup, choiceAction, next, state)

    clearTargets()
    if (remaining.complete && !remaining.options.length) act(remaining.complete)
    else setPicked(next)
  }

  function commit(resolution: BattleResolution) {
    onCommit(resolution)
    select(null)
    dismissHover()
  }

  function preparePower(action: Extract<BattleAction, { type: typeof BATTLE_ACTION.POWER }>, confirmed: boolean) {
    const resolution = resolveBattleAction(state, 0, action)

    if (resolution.next.pendingSummon?.controller === 0) {
      // Use the engine's placement options, but spend mana only when the player picks a slot.
      select({ kind: BATTLE_SELECTION.POWER, placement: resolution })
    } else if (confirmed) {
      commit(resolution)
    } else {
      select({ kind: BATTLE_SELECTION.POWER })
    }
  }

  function act(action: BattleAction, owner: PlayerIndex = 0) {
    if (busy) return
    if (onTrainingTurnEnd && action.type === BATTLE_ACTION.END_TURN) {
      // The original exercise ends at the button press, before the opponent draws.
      onTrainingTurnEnd(state)

      return
    }
    if (action.type === BATTLE_ACTION.POWER) {
      preparePower(action, true)

      return
    }

    const prep = action.type === BATTLE_ACTION.PLACE_SUMMON ? powerPlacement : undefined
    const resolution = resolveBattleAction(prep?.next ?? state, owner, action)

    commit({ ...resolution, checkpoints: [...prep?.checkpoints ?? [], ...resolution.checkpoints] })
  }

  function selectHand(id: number) {
    selectCard()
    select({ kind: BATTLE_SELECTION.HAND, id })
  }

  function slotActions(owner: PlayerIndex, slot: number) {
    const unit = state.players[owner].board[slot]

    if (pendingSummon?.boardOwner === owner) return placementActions.filter(a => a.type === BATTLE_ACTION.PLACE_SUMMON && a.slot === slot)
    if (isPlacement && owner === 0) return selectedActions.filter(a => a.type === BATTLE_ACTION.SUMMON && a.slot === slot)
    if (owner === 1) return selectedActions.filter(a => a.type === BATTLE_ACTION.ATTACK && a.target === unit?.instanceId)
    if (selection?.kind === BATTLE_SELECTION.HAND || selection?.kind === BATTLE_SELECTION.POWER || state.pendingChoice || state.pendingSummon) return []

    return actions.filter(a => a.type === BATTLE_ACTION.ATTACK && a.attackerId === unit?.instanceId)
  }

  function pickSlot(owner: PlayerIndex, slot: number) {
    const effect = directOption(state.players[owner].board[slot]?.instanceId)
    const options = slotActions(owner, slot)
    const first = options[0]

    if (effect) {
      pickEffect(effect)

      return
    }
    if (!first) return
    dismissHover()
    if (first.type === BATTLE_ACTION.ATTACK && owner === 0) select({ kind: BATTLE_SELECTION.ATTACK, id: first.attackerId })
    else if (first.type === BATTLE_ACTION.SUMMON && selection?.kind === BATTLE_SELECTION.HAND &&
      nextBattleChoices(groupsByAction.get(first)!, first, {}).options.length) {
      select({ ...selection, slot })
    } else act(first)
  }

  const heroAttack = selectedActions.find(action => action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET)
  const powers = actions.filter(action => action.type === BATTLE_ACTION.POWER)
  const allyHero = directOption(EFFECT_TARGET.FRIENDLY_HERO)
  const enemyHero = directOption(HERO_TARGET)

  function selectPower() {
    const group = groupsByAction.get(powers[0])
    const only = group && actionGroupSize(group) === 1n ? actionAt(group, 0n) : undefined

    dismissHover()
    if (only?.type === BATTLE_ACTION.POWER && !only.choices) preparePower(only, false)
    else select({ kind: BATTLE_SELECTION.POWER })
  }

  function beginDrag(source: HTMLElement) {
    if (source.dataset.dragSource === BATTLE_SELECTION.POWER) {
      if (selection?.kind !== BATTLE_SELECTION.POWER) selectPower()

      return
    }

    const id = Number(source.dataset.instance)

    dismissHover()
    if (source.dataset.dragSource === BATTLE_SELECTION.HAND) selectHand(id)
    else select({ kind: BATTLE_SELECTION.ATTACK, id })
  }

  function dropOn(target: Element | null) {
    const slot = target?.closest<HTMLElement>('[data-slot]')
    const hero = target?.closest<HTMLElement>('[data-hero]')
    const card = target?.closest<HTMLElement>('[data-hand]')

    if (slot) {
      const owner = Number(slot.dataset.owner) as PlayerIndex
      const index = Number(slot.dataset.slot)
      const effect = directOption(state.players[owner].board[index]?.instanceId)
      const destination = isPlacement || (selection?.kind === BATTLE_SELECTION.ATTACK && owner === 1)

      if (effect || (destination && slotActions(owner, index).length)) {
        pickSlot(owner, index)

        return
      }
    }

    const option = hero ? (hero.dataset.hero === '0' ? allyHero : enemyHero)
      : card ? directOption(Number(card.dataset.hand)) : undefined

    if (option) {
      pickEffect(option)

      return
    }
    if (heroAttack && hero?.dataset.hero === '1') {
      act(heroAttack)

      return
    }
    if (target?.closest('.arena-field') && !isPlacement && (selection?.kind === BATTLE_SELECTION.HAND || selection?.kind === BATTLE_SELECTION.POWER)) {
      if (decision.complete && !decision.options.length) {
        act(decision.complete)

        return
      }
      // Dropping a spell on a slot can start a hand selection without targeting that slot.
      const choosingFromHand = state.players[0].hand.some(entry => directOption(entry.instanceId))

      if (menuOptions.length || (selection.kind === BATTLE_SELECTION.HAND && (!slot || choosingFromHand))) return
    }

    select(null)
  }

  const drag = useBattleDrag(beginDrag, dropOn, () => select(null))

  return { actions, selection, pendingSummon, isPlacement, choiceAction, decision, directOption, menuOptions, activeCard,
    heroAttack, powers, allyHero, enemyHero, drag, commit, act, selectHand, selectPower, pickSlot, slotActions, pickEffect,
    targets, confirmSelection: () => { if (decision.confirmed) advance(decision.confirmed) },
    cancelSelection: () => select(null) }
}
