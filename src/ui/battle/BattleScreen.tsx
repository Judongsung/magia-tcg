import { battleCardView, battlePowerText, expectedUnitStats } from '../../locales/battleAbility.ts'
import { findHero } from '../../data/heroes/index.ts'
import { BattleCardViewContext } from '../shared/cards/battleCardViewContext.ts'
import { CARD_TAG } from '../../constants/cards/definition.ts'
import { BATTLE_MESSAGE_KEY } from '../../constants/battle/messages.ts'
import { BATTLE_RULES } from '../../constants/battle/rules.ts'
import { DECK_FIELD } from '../../constants/decks.ts'
import { BATTLE_SELECTION } from '../../constants/battle/input.ts'
import { LOG_SUBJECT } from '../../constants/battle/events.ts'
import { KeywordText } from '../shared/KeywordText.tsx'
import { useCallback, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { saveCompletedBattle, type BattleHistoryContext } from '../../data/battle/history.ts'
import { battleCards } from '../../game/battle/cards/cardCatalog.ts'
import { createBattle } from '../../game/battle/index.ts'
import { effectiveCardCost } from '../../game/battle/cards/cardCost.ts'
import { hasReadyConditionalPlayEffect } from '../../game/battle/resolution/effectPlan.ts'
import type { BattleCard, BattleResult, BattleState, PlayerIndex } from '../../game/battle/types.ts'
import { battleMessage, battleResultText, progressText } from '../../locales/battleText.ts'
import { cardProgress } from '../../game/battle/cards/cardProgress.ts'
import { CardProgressContext } from '../shared/cards/cardProgressContext.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import { CardFrame } from '../shared/cards/CardFrame.tsx'
import { CardChoiceButton } from '../shared/cards/CardChoiceButton.tsx'
import { EffectChoiceDialog } from './input/EffectChoiceDialog.tsx'
import { HeroPowerDetails } from '../decks/portrait/HeroPowerDetails.tsx'
import { CardHoverPopup, CardHoverPreview } from '../shared/cards/hover/CardHoverPreview.tsx'
import type { CardHoverTarget } from '../shared/cards/hover/cardHoverTarget.ts'
import { BattleHistory } from './panels/BattleHistory.tsx'
import { BattleLeaveDialog } from './panels/BattleLeaveDialog.tsx'
import { BattleResultDialog } from './panels/BattleResultDialog.tsx'
import { MulliganPanel } from './panels/MulliganPanel.tsx'
import { chooseMulligan } from '../../game/ai/mulligan.ts'
import { useOpponentTurn } from './playback/useOpponentTurn.ts'
import { BATTLE_ACTION, BATTLE_PHASE, BATTLE_FIELD } from '../../constants/battle/rules.ts'
import type { TutorialStep } from '../../data/tutorial/chapters.ts'
import { optionLabel, optionPrompt } from './input/effectChoices.ts'
import { useBattleInput } from './input/useBattleInput.ts'
import { resolveBattleAction } from './playback/battleResolution.ts'
import { BATTLE_MOTION_MS } from '../../constants/battle/input.ts'
import { useBattlePresentation } from './playback/useBattlePresentation.ts'
import { CardFace, UnidentifiedFace } from './board/CardFace.tsx'
import { FieldRow } from './board/FieldRow.tsx'
import { FieldResources } from './board/FieldResources.tsx'
import { HeroBanner } from './board/HeroBanner.tsx'
import { ZoneButtons, ZoneDialog, type ZoneSelection } from './panels/BattleZones.tsx'
import './battle-screen.css'

type BattleHoverTarget = (CardHoverTarget & { owner: PlayerIndex; concealedCost?: never; handInstanceId?: number }) | { anchor: HTMLElement; concealedCost: number }

export function BattleScreen({ decks, createInitial, customCards, text, onBack, training, heading, subtitle, headerContent, historyContext, resultNotice, onResult, onFinish, hiddenHealthOwner }: {
  decks: BattleDecks; createInitial?: () => BattleState; text: GameText; onBack: () => void
  customCards?: readonly CardDefinition[]
  heading?: string
  subtitle?: string
  headerContent?: ReactNode
  historyContext?: BattleHistoryContext
  onResult?: (result: BattleResult) => void
  resultNotice?: string
  onFinish?: (result: BattleResult) => void
  hiddenHealthOwner?: PlayerIndex
  training?: { step: TutorialStep; title: string; guide: ReactNode; onResolved: (state: BattleState) => void; onRestart: () => void }
}) {
  const startBattle = createInitial ?? (() => createBattle(decks, { customCards, deferOpponentChoices: true }))
  const { state, busy, opponentPlay, motion, present, reset: resetBattle, selectCard } = useBattlePresentation(startBattle, next => {
    if (!next.result) training?.onResolved(next)
  })
  const [zone, setZone] = useState<ZoneSelection | null>(null)
  const [confirmingLeave, setConfirmingLeave] = useState(false)
  const historyDialog = useRef<HTMLDialogElement>(null)
  const historySaved = useRef(false)
  const [historySaveFailed, setHistorySaveFailed] = useState(false)
  const [hover, setHover] = useState<BattleHoverTarget | null>(null)
  const hoveredHandCard = hover?.concealedCost === undefined && hover?.handInstanceId !== undefined
    ? state.players[hover.owner].hand.find(entry => entry.instanceId === hover.handInstanceId) : undefined
  const dismissHover = useCallback(() => setHover(null), [])
  const { actions, selection, pendingSummon, isPlacement, choiceAction, decision, directOption, menuOptions, activeCard,
    heroAttack, powers, allyHero, enemyHero, drag, commit, act, selectHand, selectPower, pickSlot, slotActions, pickEffect,
    cancelSelection } = useBattleInput({
    state, busy, step: training?.step, onTrainingTurnEnd: training?.onResolved, selectCard, dismissHover,
    onCommit(resolution) {
      const next = resolution.next

      if (next.result) {
        onResult?.(next.result)
        if (historyContext && !historySaved.current) {
          try {
            saveCompletedBattle(next, historyContext)
            historySaved.current = true
          } catch (error) {
            console.error('Could not save completed battle history', error)
            setHistorySaveFailed(true)
          }
        }
      }

      present(resolution)
    },
  })
  const [me, enemy] = state.players
  const cards = battleCards(state)
  const labels = text.battle
  const unidentified = { id: CARD_TAG.UNIDENTIFIED, ...text.keywords[CARD_TAG.UNIDENTIFIED] }

  useOpponentTurn(state, decks[1].difficulty, busy || confirmingLeave || Boolean(training), commit)

  const viewCard = useCallback((card: CardDefinition, owner: PlayerIndex) => battleCardView(state, owner, card, text), [state, text])
  const step = state.pendingChoice?.step
  const abilityOwner = step && BATTLE_FIELD.SOURCE in step ? step.owner : 0
  const selectedCard = activeCard ? cards.get(activeCard) : undefined
  const selectedHero = selectedCard ? undefined : findHero(activeCard ?? state.players[abilityOwner].heroId)
  const ability = selectedCard ? viewCard(selectedCard, abilityOwner).copy
    : selectedHero && battlePowerText(state, abilityOwner, selectedHero, text)
  const prompt = optionPrompt(menuOptions[0], ability)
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

  function onHover(owner: PlayerIndex, entry?: BattleCard, anchor?: HTMLElement, activeTags?: string[], currentCost?: number) {
    if (!entry || !anchor) {
      setHover(null)

      return
    }

    const card = cards.get(entry.cardId)!
    const unit = state.players[owner].board.find(unit => unit?.instanceId === entry.instanceId)

    setHover({ card, anchor, activeTags, owner, stats: unit ?? undefined, currentCost,
      handInstanceId: currentCost !== undefined ? entry.instanceId : undefined })
  }

  function reset() {
    historySaved.current = false
    setHistorySaveFailed(false)
    resetBattle()
    training?.onRestart()
    setZone(null)
    cancelSelection()
    dismissHover()
  }

  function requestLeave() {
    if (result) {
      onBack()

      return
    }

    dismissHover()
    setConfirmingLeave(true)
  }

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
    {canCancel && <button type="button" onClick={cancelSelection}>{labels.cancel}</button>}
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

        const card = cards.get(entry.cardId)!
        const cost = effectiveCardCost(entry, card, state, owner)
        const options = owner === 0 ? actions.filter(a => BATTLE_FIELD.INSTANCE_ID in a && a.instanceId === entry.instanceId) : []
        const effect = directOption(entry.instanceId)
        const conditionReady = Boolean(options.length && !effect && hasReadyConditionalPlayEffect(state, owner, card, entry.instanceId))

        return <button key={entry.instanceId} type="button" aria-label={text.cards[entry.cardId].name}
          aria-description={conditionReady ? labels.conditionalEffectReady : undefined}
          data-hand={entry.instanceId} data-instance={entry.instanceId} data-target={Boolean(effect)}
          data-drag-source={options.length && !effect ? BATTLE_SELECTION.HAND : undefined}
          data-condition-ready={conditionReady || undefined}
          aria-disabled={!options.length && !effect} data-selected={selection?.kind === BATTLE_SELECTION.HAND && selection.id === entry.instanceId}
          onPointerEnter={event => { if (event.pointerType !== 'touch') onHover(owner, entry, event.currentTarget, undefined, cost) }}
          onPointerLeave={dismissHover} onClick={() => { if (effect) pickEffect(effect); else if (options.length) selectHand(entry.instanceId) }}>
          <CardFace entry={entry} text={text} expected={expectedUnitStats(state, owner, card, entry)} cost={cost}
            hideHealth={hiddenHealthOwner === owner} />
        </button>
      })}</div>
    </section>
  }

  const progress = useCallback((card: CardDefinition, owner: PlayerIndex) =>
    cardProgress(card, state, owner).map(counter => progressText(text, card.id, counter)), [state, text])

  return <BattleCardViewContext value={{ cards, viewCard, hiddenHealthOwner }}><CardProgressContext value={progress}><main className="arena" {...drag.bindings} data-dragging={drag.dragging}
    style={{ '--battle-motion-duration': BATTLE_MOTION_MS + 'ms' } as CSSProperties}>
    <header className="arena-top"><div className="arena-title"><i className="arena-emblem" aria-hidden="true">✦</i>
      <h1>{heading ?? (training ? text.title.tutorial : DECK_FIELD.MODE in decks[0] ? text.title.roguelike : text.title.freeBattle)}</h1>
      {(training || subtitle) && <span>{training?.title ?? subtitle}</span>}</div>
      {headerContent && <div className="arena-top__content">{headerContent}</div>}
      <nav>{state.phase !== BATTLE_PHASE.MULLIGAN && autoWin}
        {continueFromResult && <button type="button" onClick={continueFromResult}>{resultAction}</button>}
        {!(result && onFinish) && <>
          <button type="button" onClick={reset}>↻ <span>{training ? text.tutorial.restart : labels.resetSample}</span></button>
          <button type="button" onClick={requestLeave}>{training ? text.tutorial.leave : labels.leaveBoard} ↗</button>
        </>}</nav>
    </header>
    {historySaveFailed && <p role="alert">{labels.historySaveError}</p>}
    {training?.guide}
    <div className="arena-layout" inert={busy}>
      <div className="arena-band arena-band--enemy">
        <HeroBanner state={state} deck={decks[1]} player={enemy} side={1} text={text} hit={motion?.heroes.has(1)} hideHealth={hiddenHealthOwner === 1}
          target={enemyHero ? labels.chooseTarget : heroAttack ? labels.attackTarget : undefined}
          onTarget={() => { if (enemyHero) pickEffect(enemyHero); else if (heroAttack) act(heroAttack) }} />
        {hand(1)}
      </div>
      <div className="arena-field" style={{ '--mana-slot-count': BATTLE_RULES.MANA_LIMIT } as CSSProperties}>
        <FieldRow owner={1} revealedUnits={motion?.revealed} board={enemy.board} text={text} hitUnits={motion?.units} attacker={motion?.attacker}
          hideHealth={hiddenHealthOwner === 1}
          enabled={i => Boolean(directOption(enemy.board[i]?.instanceId) || slotActions(1, i).length)}
          onSlot={i => pickSlot(1, i)} onHover={onHover.bind(null, 1)}
          onHoverUnidentified={(concealedCost, anchor) => setHover({ concealedCost, anchor })} />
        <FieldResources player={enemy} manaLabel={labels.enemyMana} text={text} onHover={onHover.bind(null, 1)} />
        <div className="arena-divider" role="status"><i />
          <span>{instruction}</span><i />
          {!drag.dragging && !busy && menuOptions.length === 0 && selectionControls}
        </div>
        <FieldRow owner={0} board={me.board} text={text} hitUnits={motion?.units} attacker={motion?.attacker} hideHealth={hiddenHealthOwner === 0}
          canDrag={i => !choiceAction && slotActions(0, i).some(action => action.type === BATTLE_ACTION.ATTACK)}
          enabled={i => Boolean(directOption(me.board[i]?.instanceId) || slotActions(0, i).length)}
          selected={selection?.kind === BATTLE_SELECTION.ATTACK ? selection.id : undefined} onSlot={i => pickSlot(0, i)} onHover={onHover.bind(null, 0)} />
        <FieldResources player={me} manaLabel={labels.myMana} text={text} onHover={onHover.bind(null, 0)} />
      </div>
      <div className="arena-player-row">
        <div className="arena-band">
          <HeroBanner state={state} deck={decks[0]} player={me} side={0} text={text} canPower={Boolean(powers.length)} hit={motion?.heroes.has(0)}
            hideHealth={hiddenHealthOwner === 0}
            target={allyHero ? labels.chooseTarget : undefined} onTarget={() => { if (allyHero) pickEffect(allyHero) }}
            onPower={selectPower} />
          {hand(0)}
        </div>
        <BattleHistory decks={decks} entries={state.history} text={text} dialog={historyDialog} />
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
        const opponent = resolveBattleAction(confirmed.next, 1, chooseMulligan(confirmed.next.players[1], cards))

        commit({ ...opponent, checkpoints: [...confirmed.checkpoints, ...opponent.checkpoints] })
      }} />}
    {!drag.dragging && !busy && menuOptions.length > 0 && <EffectChoiceDialog title={ability?.name ?? labels.chooseMode}
      prompt={prompt && <KeywordText {...prompt} />}
      modal={!decision.options.some(option => option.direct)} onCancel={canCancel ? cancelSelection : undefined}
      actions={selectionControls}>
      {menuOptions.map(option => {
        const key = option.key + ':' + option.value

        if (option.cardId) {
          return <CardChoiceButton key={key} card={cards.get(option.cardId)!} text={text} onPick={() => pickEffect(option)} />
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
        ? <HeroPowerDetails heroId={opponentPlay.id} text={text} copy={battlePowerText(state, 1, findHero(opponentPlay.id)!, text)} />
        : opponentPlay.concealedCost !== undefined ? <UnidentifiedFace cost={opponentPlay.concealedCost} text={text} />
        : <CardFrame owner={1} card={cards.get(opponentPlay.id)!} text={text} />}
    </aside>}
    {zone && <ZoneDialog selection={zone} player={state.players[zone.owner]} text={text} close={() => setZone(null)} />}
    {confirmingLeave && <BattleLeaveDialog labels={labels} onLeave={onBack} onCancel={() => setConfirmingLeave(false)} />}
    {hover && !busy && !drag.dragging && (hover.concealedCost === undefined
      ? <CardHoverPreview {...hover} text={text} onDismiss={dismissHover}
        stats={hoveredHandCard ? expectedUnitStats(state, hover.owner, hover.card, hoveredHandCard) : hover.stats} />
      : <CardHoverPopup anchor={hover.anchor} onDismiss={dismissHover} keywords={[unidentified]}>
        <CardFrame concealedCost={hover.concealedCost} text={text} copy={{
          name: unidentified.name,
          text: unidentified.name,
          textParts: [{ keywordId: unidentified.id, name: unidentified.name }],
        }} />
      </CardHoverPopup>)}
    {resultTitle && <BattleResultDialog title={resultTitle} actionLabel={resultAction} onContinue={continueFromResult}
      labels={labels} onViewHistory={() => historyDialog.current?.showModal()}
      notice={[resultNotice, historySaveFailed && labels.historySaveError].filter(Boolean).join(' ')} />}
  </main></CardProgressContext></BattleCardViewContext>
}
