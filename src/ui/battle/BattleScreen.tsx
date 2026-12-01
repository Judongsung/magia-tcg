import { CARD_TAG } from '../../constants/cards/definition.ts'
import { BATTLE_MESSAGE_KEY } from '../../constants/battle/messages.ts'
import { BATTLE_RULES } from '../../constants/battle/rules.ts'
import { DECK_FIELD } from '../../constants/decks.ts'
import { BATTLE_SELECTION } from '../../constants/battle/input.ts'
import { LOG_SUBJECT } from '../../constants/battle/events.ts'
import { EFFECT_TARGET } from '../../constants/cards/effects.ts'
import { KeywordText } from '../shared/KeywordText.tsx'
import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { cardsById } from '../../data/cards/index.ts'
import { createBattle } from '../../game/battle/index.ts'
import { actionAt, actionGroupSize, battleActionGroups, nextBattleChoices } from '../../game/battle/actions.ts'
import { effectiveCardCost } from '../../game/battle/cardCost.ts'
import type { BattleAction, BattleCard, BattleResult, BattleState, EffectSelections, PlayerIndex } from '../../game/battle/types.ts'
import { battleMessage, battleResultText, progressText } from '../../locales/battleText.ts'
import { cardProgress } from '../../game/battle/cardProgress.ts'
import { CardProgressContext } from '../shared/cards/cardProgressContext.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import { CardFrame } from '../shared/cards/CardFrame.tsx'
import { CardChoiceButton } from '../shared/cards/CardChoiceButton.tsx'
import { EffectChoiceDialog } from './input/EffectChoiceDialog.tsx'
import { HeroPowerDetails } from '../decks/HeroPowerDetails.tsx'
import { CardHoverPopup, CardHoverPreview } from '../shared/cards/CardHoverPreview.tsx'
import type { CardHoverTarget } from '../shared/cards/cardHoverTarget.ts'
import { BattleHistory } from './panels/BattleHistory.tsx'
import { BattleResultDialog } from './panels/BattleResultDialog.tsx'
import { MulliganPanel } from './panels/MulliganPanel.tsx'
import { chooseMulligan } from '../../game/ai/mulligan.ts'
import { useOpponentTurn } from './playback/useOpponentTurn.ts'
import { BATTLE_ACTION, BATTLE_PHASE, HERO_TARGET, BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { trainingActionGroups } from '../../game/tutorial/training.ts'
import type { TutorialStep } from '../../data/tutorial/chapters.ts'
import { nextEffectChoices, optionLabel, type EffectOption } from './input/effectChoices.ts'
import { useBattleDrag } from './input/useBattleDrag.ts'
import { resolveBattleAction, type BattleResolution } from './playback/battleResolution.ts'
import { BATTLE_MOTION_MS } from '../../constants/battle/input.ts'
import { useBattlePresentation } from './playback/useBattlePresentation.ts'
import { CardFace, UnidentifiedFace, FieldRow, HeroBanner, FieldResources } from './board/BattlePieces.tsx'
import { ZoneButtons, ZoneDialog, type ZoneSelection } from './panels/BattleZones.tsx'
import './battle-screen.css'

type Selection = { kind: typeof BATTLE_SELECTION.HAND | typeof BATTLE_SELECTION.ATTACK; id: number; slot?: number }
  | { kind: typeof BATTLE_SELECTION.POWER; placement?: BattleResolution }

type BattleHoverTarget = (CardHoverTarget & { concealedCost?: never }) | { anchor: HTMLElement; concealedCost: number }

export function BattleScreen({ decks, createInitial, text, onBack, training, subtitle, headerContent, resultNotice, onResult, onFinish }: {
  decks: BattleDecks; createInitial?: () => BattleState; text: GameText; onBack: () => void
  subtitle?: string
  headerContent?: ReactNode
  onResult?: (result: BattleResult) => void
  resultNotice?: string
  onFinish?: (result: BattleResult) => void
  training?: { step: TutorialStep; title: string; guide: ReactNode; onResolved: (state: BattleState) => void; onRestart: () => void }
}) {
  const startBattle = createInitial ?? (() => createBattle(decks, { deferOpponentChoices: true }))
  const { state, busy, opponentPlay, motion, present, reset: resetBattle, selectCard } = useBattlePresentation(startBattle, next => {
    if (!next.result) training?.onResolved(next)
  })
  const [selection, setSelection] = useState<Selection | null>(null)
  const [picked, setPicked] = useState<EffectSelections>({})
  const [zone, setZone] = useState<ZoneSelection | null>(null)
  const [hover, setHover] = useState<BattleHoverTarget | null>(null)
  const dismissHover = useCallback(() => setHover(null), [])
  const step = training?.step
  const groupsByAction = useMemo(() => {
    const groups = busy ? [] : step ? trainingActionGroups(state, step) : battleActionGroups(state, 0)

    return new Map([...groups].flatMap(group => group.actions.map(action => [action, group] as const)))
  }, [state, step, busy])
  const actions = [...groupsByAction.keys()]
  const powerPlacement = selection?.kind === BATTLE_SELECTION.POWER ? selection.placement : undefined
  const placementActions = powerPlacement ? [...battleActionGroups(powerPlacement.next, 0)].flatMap(group => group.actions) : actions
  const pendingSummon = powerPlacement?.next.pendingSummon ?? state.pendingSummon
  const [me, enemy] = state.players
  const labels = text.battle
  const unidentified = { id: CARD_TAG.UNIDENTIFIED, ...text.keywords[CARD_TAG.UNIDENTIFIED] }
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
  const decision = nextEffectChoices(choiceGroup, choiceAction, picked, state)
  const directOption = (value: number | string | undefined) => decision.options.find(option => option.direct && option.value === value)
  const menuOptions = decision.options.filter(option => !option.direct)
  const activeCard = selection?.kind === BATTLE_SELECTION.HAND ? me.hand.find(entry => entry.instanceId === selection.id)?.cardId
    : state.pendingChoice && BATTLE_FIELD.SOURCE in state.pendingChoice.step ? state.pendingChoice.step.source.cardId : undefined
  const ability = activeCard ? text.cards[activeCard] ?? text.heroes[activeCard]?.power : text.heroes[me.heroId].power
  const end = actions.find(action => action.type === BATTLE_ACTION.END_TURN)
  const turnText = state.active === 0 ? labels.yourTurn : labels.theirTurn
  const result = state.result
  const resultTitle = result ? battleResultText(text, result.winner) : undefined
  let instruction = resultTitle ?? turnText
  let resultAction = labels.close
  let continueFromResult: (() => void) | undefined

  if (result && onFinish) {
    resultAction = result.winner === 0 ? text.adventure.claimReward : text.title.back
    continueFromResult = () => onFinish(result)
  } else if (result?.winner === 0 && training) {
    resultAction = text.freeBattle.done
    continueFromResult = () => training.onResolved(state)
  }

  if (isPlacement && pendingSummon?.controller !== 1) instruction = labels.chooseSlot
  else if (selection?.kind === BATTLE_SELECTION.ATTACK) instruction = labels.attackTarget
  else if (decision.options.some(option => option.direct)) instruction = labels.chooseTarget

  function select(next: Selection | null) {
    setPicked({})
    setSelection(next)
  }

  function pickEffect(option: EffectOption) {
    const next = { ...picked, [option.key]: option.value }
    const remaining = nextEffectChoices(choiceGroup, choiceAction, next, state)

    if (remaining.complete && !remaining.options.length) act(remaining.complete)
    else setPicked(next)
  }

  function commit(resolution: BattleResolution) {
    const result = resolution.next.result

    if (result) onResult?.(result)

    present(resolution)
    select(null)
    dismissHover()
  }

  useOpponentTurn(state, busy || Boolean(training), commit)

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
    if (training && action.type === BATTLE_ACTION.END_TURN) {
      // The original exercise ends at the button press, before the opponent draws.
      training.onResolved(state)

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

  function onHover(owner: PlayerIndex, entry?: BattleCard, anchor?: HTMLElement, activeTags?: string[]) {
    setHover(entry && anchor ? { card: cardsById.get(entry.cardId)!, anchor, activeTags, owner } : null)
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

  function reset() {
    resetBattle()
    training?.onRestart()
    setZone(null)
    select(null)
    dismissHover()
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
      // A field drop opens mode selection. A targeted power requires its highlighted target.
      if (menuOptions.length || (selection.kind === BATTLE_SELECTION.HAND && !slot)) return
    }

    select(null)
  }

  const drag = useBattleDrag(beginDrag, dropOn, () => select(null))
  const autoWin = import.meta.env.DEV && !training && !state.result && (
    <button className="arena-icon-button" type="button" disabled={busy || Boolean(state.pendingSummon || state.pendingChoice)}
      onClick={() => act({ type: BATTLE_ACTION.SURRENDER }, 1)}>{labels.autoWin}</button>
  )
  const confirmAction = decision.complete
  const canCancel = selection !== null && !state.pendingChoice
  const selectionControls = (confirmAction || canCancel) && <div className="arena-divider__actions">
    {confirmAction && <button type="button" onClick={() => act(confirmAction)}>
      {selection?.kind === BATTLE_SELECTION.HAND ? labels.useCard : confirmAction.type === BATTLE_ACTION.POWER ? labels.usePower : text.freeBattle.done}
    </button>}
    {canCancel && <button type="button" onClick={() => select(null)}>{labels.cancel}</button>}
  </div>

  const hand = (owner: PlayerIndex) => {
    const player = state.players[owner]
    const hidden = owner === 1 && !me.opponentHandRevealed

    return <section className={'arena-hand ' + (owner === 0 ? 'arena-hand--mine' : 'arena-hand--enemy')}
      aria-label={owner === 0 ? labels.myHand : labels.enemyHand}>
      <h2>{owner === 0 ? labels.myHand : labels.enemyHand} <b>{player.hand.length}</b></h2>
      <div className="arena-hand__cards" data-hidden={hidden}
        style={{ '--hand-intervals': Math.max(1, player.hand.length - 1) } as CSSProperties}>{player.hand.map(entry => {
        if (hidden) return <span key={entry.instanceId} className="arena-cardback" aria-hidden="true"><i /></span>

        const card = cardsById.get(entry.cardId)!
        const options = owner === 0 ? actions.filter(a => BATTLE_FIELD.INSTANCE_ID in a && a.instanceId === entry.instanceId) : []
        const effect = directOption(entry.instanceId)

        return <button key={entry.instanceId} type="button" aria-label={text.cards[entry.cardId].name}
          data-hand={entry.instanceId} data-instance={entry.instanceId} data-target={Boolean(effect)}
          data-drag-source={options.length && !effect ? BATTLE_SELECTION.HAND : undefined}
          aria-disabled={!options.length && !effect} data-selected={selection?.kind === BATTLE_SELECTION.HAND && selection.id === entry.instanceId}
          onPointerEnter={event => { if (event.pointerType !== 'touch') onHover(owner, entry, event.currentTarget) }}
          onPointerLeave={dismissHover} onClick={() => { if (effect) pickEffect(effect); else if (options.length) selectHand(entry.instanceId) }}>
          <CardFace entry={entry} text={text} cost={effectiveCardCost(entry, card, state, owner)} />
        </button>
      })}</div>
    </section>
  }

  const progress = useCallback((card: CardDefinition, owner: PlayerIndex) =>
    cardProgress(card, state, owner).map(counter => progressText(text, card.id, counter)), [state, text])

  return <CardProgressContext value={progress}><main className="arena" {...drag.bindings} data-dragging={drag.dragging}
    style={{ '--battle-motion-duration': BATTLE_MOTION_MS + 'ms' } as CSSProperties}>
    <header className="arena-top"><div className="arena-title"><i className="arena-emblem" aria-hidden="true">✦</i>
      <h1>{training ? text.title.tutorial : DECK_FIELD.MODE in decks[0] ? text.title.roguelike : text.title.freeBattle}</h1>
      {(training || subtitle) && <span>{training?.title ?? subtitle}</span>}</div>
      {headerContent && <div className="arena-top__content">{headerContent}</div>}
      <nav>{state.phase !== BATTLE_PHASE.MULLIGAN && autoWin}
        <button type="button" onClick={reset}>↻ <span>{training ? text.tutorial.restart : labels.resetSample}</span></button>
        <button type="button" onClick={onBack}>{training ? text.tutorial.leave : labels.leaveBoard} ↗</button></nav>
    </header>
    {training?.guide}
    <div className="arena-layout" inert={busy}>
      <div className="arena-band arena-band--enemy">
        <HeroBanner deck={decks[1]} player={enemy} side={1} text={text} hit={motion?.heroes.has(1)}
          target={enemyHero ? labels.chooseTarget : heroAttack ? labels.attackTarget : undefined}
          onTarget={() => { if (enemyHero) pickEffect(enemyHero); else if (heroAttack) act(heroAttack) }} />
        {hand(1)}
      </div>
      <div className="arena-field" style={{ '--mana-slot-count': BATTLE_RULES.MANA_LIMIT } as CSSProperties}>
        <FieldRow owner={1} revealedUnits={motion?.revealed} board={enemy.board} text={text} hitUnits={motion?.units} attacker={motion?.attacker}
          enabled={i => Boolean(directOption(enemy.board[i]?.instanceId) || slotActions(1, i).length)}
          onSlot={i => pickSlot(1, i)} onHover={onHover.bind(null, 1)}
          onHoverUnidentified={(concealedCost, anchor) => setHover({ concealedCost, anchor })} />
        <FieldResources player={enemy} manaLabel={labels.enemyMana} text={text} onHover={onHover.bind(null, 1)} />
        <div className="arena-divider" role="status"><i />
          <span>{instruction}</span><i />
          {!drag.dragging && !busy && menuOptions.length === 0 && selectionControls}
        </div>
        <FieldRow owner={0} board={me.board} text={text} hitUnits={motion?.units} attacker={motion?.attacker}
          canDrag={i => !choiceAction && slotActions(0, i).some(action => action.type === BATTLE_ACTION.ATTACK)}
          enabled={i => Boolean(directOption(me.board[i]?.instanceId) || slotActions(0, i).length)}
          selected={selection?.kind === BATTLE_SELECTION.ATTACK ? selection.id : undefined} onSlot={i => pickSlot(0, i)} onHover={onHover.bind(null, 0)} />
        <FieldResources player={me} manaLabel={labels.myMana} text={text} onHover={onHover.bind(null, 0)} />
      </div>
      <div className="arena-player-row">
        <div className="arena-band">
          <HeroBanner deck={decks[0]} player={me} side={0} text={text} canPower={Boolean(powers.length)} hit={motion?.heroes.has(0)}
            target={allyHero ? labels.chooseTarget : undefined} onTarget={() => { if (allyHero) pickEffect(allyHero) }}
            onPower={selectPower} />
          {hand(0)}
        </div>
        <BattleHistory decks={decks} entries={state.history} text={text} />
      </div>
      <aside className="arena-rail">
        <ZoneButtons owner={1} player={enemy} text={text} open={setZone} />
        <button className="arena-end" type="button" disabled={!end} onClick={() => { if (end) act(end) }}>
          {battleMessage(text, state.active === 0 ? BATTLE_MESSAGE_KEY.END_TURN : BATTLE_MESSAGE_KEY.OPPONENT_TURN_NUMBER, { turn: state.turn })} <span aria-hidden="true">›</span>
        </button>
        <ZoneButtons owner={0} player={me} text={text} open={setZone} />
      </aside>
    </div>
    {state.phase === BATTLE_PHASE.MULLIGAN && <MulliganPanel hand={me.hand} headerAction={autoWin}
      actions={actions.filter(action => action.type === BATTLE_ACTION.MULLIGAN)}
      text={text} onConfirm={action => {
        const confirmed = resolveBattleAction(state, 0, action)
        const opponent = resolveBattleAction(confirmed.next, 1, chooseMulligan(confirmed.next.players[1]))

        commit({ ...opponent, checkpoints: [...confirmed.checkpoints, ...opponent.checkpoints] })
      }} />}
    {!drag.dragging && !busy && menuOptions.length > 0 && <EffectChoiceDialog title={ability?.name ?? labels.chooseMode}
      modal={!decision.options.some(option => option.direct)} onCancel={canCancel ? () => select(null) : undefined}
      actions={selectionControls}>
      {menuOptions.map(option => {
        const key = option.key + ':' + option.value

        if (option.cardId) {
          return <CardChoiceButton key={key} card={cardsById.get(option.cardId)!} text={text} onPick={() => pickEffect(option)} />
        }

        const label = optionLabel(option, text, ability)

        return <button className="arena-effect-option" key={key} type="button" onClick={() => pickEffect(option)}>
          <strong><KeywordText {...label} /></strong>
          {label.description && <span><KeywordText {...label.description} /></span>}
        </button>
      })}
    </EffectChoiceDialog>}
    {opponentPlay && <aside className="arena-opponent-play" role="status">
      <strong>{opponentPlay.type === LOG_SUBJECT.POWER ? labels.opponentUsedPower : labels.opponentPlayed}</strong>
      {opponentPlay.type === LOG_SUBJECT.POWER
        ? <HeroPowerDetails heroId={opponentPlay.id} text={text} />
        : opponentPlay.concealedCost !== undefined ? <UnidentifiedFace cost={opponentPlay.concealedCost} text={text} />
        : <CardFrame card={cardsById.get(opponentPlay.id)!} text={text} />}
    </aside>}
    {zone && <ZoneDialog selection={zone} player={state.players[zone.owner]} text={text} close={() => setZone(null)} />}
    {hover && !busy && !drag.dragging && (hover.concealedCost === undefined
      ? <CardHoverPreview {...hover} text={text} onDismiss={dismissHover} />
      : <CardHoverPopup anchor={hover.anchor} onDismiss={dismissHover} keywords={[unidentified]}>
        <CardFrame concealedCost={hover.concealedCost} text={text} copy={{
          name: unidentified.name,
          text: unidentified.name,
          textParts: [{ keywordId: unidentified.id, name: unidentified.name }],
        }} />
      </CardHoverPopup>)}
    {resultTitle && <BattleResultDialog title={resultTitle} actionLabel={resultAction} onContinue={continueFromResult} notice={resultNotice} />}
  </main></CardProgressContext>
}
