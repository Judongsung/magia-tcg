import { battleCardView } from '../../locales/battleAbility.ts'
import { BattleCardViewContext } from '../shared/cards/battleCardViewContext.ts'
import { DECK_FIELD } from '../../constants/decks.ts'
import { BATTLE_SELECTION } from '../../constants/battle/input.ts'
import { useCallback, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { saveCompletedBattle, type BattleHistoryContext } from '../../data/battle/history.ts'
import { battleCards } from '../../game/battle/cards/cardCatalog.ts'
import { createBattle } from '../../game/battle/index.ts'
import type { BattleResult, BattleState, PlayerIndex } from '../../game/battle/types.ts'
import { battleResultText, progressText } from '../../locales/battleText.ts'
import { cardProgress } from '../../game/battle/cards/cardProgress.ts'
import { CardProgressContext } from '../shared/cards/cardProgressContext.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import { EffectChoiceDialog } from './input/EffectChoiceDialog.tsx'
import { BattleHistory } from './panels/BattleHistory.tsx'
import { BattleLeaveDialog } from './panels/BattleLeaveDialog.tsx'
import { BattleResultDialog } from './panels/BattleResultDialog.tsx'
import { MulliganPanel } from './panels/MulliganPanel.tsx'
import { chooseMulligan } from '../../game/ai/mulligan.ts'
import { useOpponentTurn } from './playback/useOpponentTurn.ts'
import { BATTLE_ACTION, BATTLE_PHASE } from '../../constants/battle/rules.ts'
import type { TutorialStep } from '../../data/tutorial/chapters.ts'
import { useBattleInput } from './input/useBattleInput.ts'
import { resolveBattleAction } from './playback/battleResolution.ts'
import { BATTLE_MOTION_MS } from '../../constants/battle/input.ts'
import { useBattlePresentation } from './playback/useBattlePresentation.ts'
import { HeroBanner } from './board/HeroBanner.tsx'
import { ZoneDialog, type ZoneSelection } from './panels/BattleZones.tsx'
import { BattleHand } from './board/BattleHand.tsx'
import { BattleHover } from './board/BattleHover.tsx'
import { useBattleHover } from './board/useBattleHover.ts'
import { BattleField } from './board/BattleField.tsx'
import { BattleHeader } from './panels/BattleHeader.tsx'
import { BattleRail } from './panels/BattleRail.tsx'
import { OpponentPlayPreview } from './playback/OpponentPlayPreview.tsx'
import './battle-screen.css'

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
  const { hover, dismissHover, onHover, onHoverUnidentified } = useBattleHover(state)
  const input = useBattleInput({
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
  const { actions, selection, pendingSummon, isPlacement, decision, menuOptions, heroAttack, powers,
    allyHero, enemyHero, drag, commit, act, selectPower, pickEffect, cancelSelection } = input
  const [me, enemy] = state.players
  const cards = battleCards(state)
  const labels = text.battle

  useOpponentTurn(state, decks[1].difficulty, busy || confirmingLeave || Boolean(training), commit)

  const viewCard = useCallback((card: CardDefinition, owner: PlayerIndex) => battleCardView(state, owner, card, text), [state, text])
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

  const hand = (owner: PlayerIndex) => <BattleHand owner={owner} state={state} text={text} input={input}
    onHover={onHover} dismissHover={dismissHover} />

  const progress = useCallback((card: CardDefinition, owner: PlayerIndex) =>
    cardProgress(card, state, owner).map(counter => progressText(text, card.id, counter)), [state, text])

  return <BattleCardViewContext value={{ cards, viewCard, hiddenHealthOwner }}><CardProgressContext value={progress}><main className="arena" {...drag.bindings} data-dragging={drag.dragging}
    style={{ '--battle-motion-duration': BATTLE_MOTION_MS + 'ms' } as CSSProperties}>
    <BattleHeader text={text} heading={heading ?? (training ? text.title.tutorial : DECK_FIELD.MODE in decks[0] ? text.title.roguelike : text.title.freeBattle)}
      subtitle={training?.title ?? subtitle} headerContent={headerContent} training={Boolean(training)}
      autoWin={state.phase !== BATTLE_PHASE.MULLIGAN && autoWin} resultAction={resultAction} continueFromResult={continueFromResult}
      showNavigation={!(result && onFinish)} reset={reset} requestLeave={requestLeave} />
    {historySaveFailed && <p role="alert">{labels.historySaveError}</p>}
    {training?.guide}
    <div className="arena-layout" inert={busy}>
      <div className="arena-band arena-band--enemy">
        <HeroBanner state={state} deck={decks[1]} player={enemy} side={1} text={text} hit={motion?.heroes.has(1)} hideHealth={hiddenHealthOwner === 1}
          target={enemyHero ? labels.chooseTarget : heroAttack ? labels.attackTarget : undefined}
          onTarget={() => { if (enemyHero) pickEffect(enemyHero); else if (heroAttack) act(heroAttack) }} />
        {hand(1)}
      </div>
      <BattleField state={state} text={text} motion={motion} input={input} instruction={instruction}
        onHover={onHover} onHoverUnidentified={onHoverUnidentified}>
        {!drag.dragging && !busy && menuOptions.length === 0 && selectionControls}
      </BattleField>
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
      <BattleRail state={state} text={text} input={input} setZone={setZone} />
    </div>
    {state.phase === BATTLE_PHASE.MULLIGAN && <MulliganPanel hand={me.hand} headerAction={autoWin}
      actions={actions.filter(action => action.type === BATTLE_ACTION.MULLIGAN)}
      text={text} onConfirm={action => {
        const confirmed = resolveBattleAction(state, 0, action)
        const opponent = resolveBattleAction(confirmed.next, 1, chooseMulligan(confirmed.next.players[1], cards))

        commit({ ...opponent, checkpoints: [...confirmed.checkpoints, ...opponent.checkpoints] })
      }} />}
    {!drag.dragging && !busy && menuOptions.length > 0 && <EffectChoiceDialog state={state} text={text} input={input}
      onCancel={canCancel ? cancelSelection : undefined} actions={selectionControls} />}
    {opponentPlay && <OpponentPlayPreview opponentPlay={opponentPlay} state={state} text={text} />}
    {zone && <ZoneDialog selection={zone} player={state.players[zone.owner]} text={text} close={() => setZone(null)} />}
    {confirmingLeave && <BattleLeaveDialog labels={labels} onLeave={onBack} onCancel={() => setConfirmingLeave(false)} />}
    {hover && !busy && !drag.dragging && <BattleHover hover={hover} state={state} text={text} dismissHover={dismissHover} />}
    {resultTitle && <BattleResultDialog title={resultTitle} actionLabel={resultAction} onContinue={continueFromResult}
      labels={labels} onViewHistory={() => historyDialog.current?.showModal()}
      notice={[resultNotice, historySaveFailed && labels.historySaveError].filter(Boolean).join(' ')} />}
  </main></CardProgressContext></BattleCardViewContext>
}
