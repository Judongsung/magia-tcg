import { useCallback, useMemo, useState } from 'react'
import { cardsById } from '../../data/cards/index.ts'
import { applyBattleAction, legalBattleActions } from '../../game/battle/index.ts'
import { effectiveCardCost } from '../../game/battle/cardCost.ts'
import type { BattleAction, BattleCard, BattleState, EffectSelections, PlayerIndex } from '../../game/battle/types.ts'
import { battleMessage } from '../../locales/battleText.ts'
import type { AbilityText, GameText } from '../../locales/types.ts'
import type { BattleDecks } from '../../game/decks/definition.ts'
import { CardHoverPreview } from '../shared/CardHoverPreview.tsx'
import type { CardHoverTarget } from '../shared/cardHoverTarget.ts'
import { BattleHistory } from './BattleHistory.tsx'
import { CardFace, FieldRow, HeroBanner, ManaDisplay } from './BattlePieces.tsx'
import { ZoneButtons, ZoneDialog, type ZoneSelection } from './BattleZones.tsx'
import './battle-screen.css'

type Selection = { kind: 'hand' | 'attack'; id: number; slot?: number }
  | { kind: 'power'; placement?: BattleState }

function describeChoices(choices: EffectSelections, state: BattleState, text: GameText, ability?: AbilityText) {
  return Object.entries(choices).map(([key, value]) => {
    if (typeof value === 'number') {
      const fuel = key.split('/').at(-1)!
      if (text.cards[fuel]) return text.cards[fuel].name + ' ×' + value

      for (const [owner, player] of state.players.entries()) {
        const slot = player.board.findIndex(unit => unit?.instanceId === value)
        const unit = player.board[slot]
        if (unit) return text.cards[unit.cardId].name + ' · ' + battleMessage(text, 'slot', {
          side: owner === 0 ? text.battle.myField : text.battle.enemyField, slot: owner === 0 ? slot + 1 : player.board.length - slot,
        })
        const entry = [...player.hand, ...player.graveyard, ...player.exile, ...player.board.flatMap(u => u?.equipment ?? [])].find(card => card.instanceId === value)
        if (entry) return text.cards[entry.cardId].name
      }
    }
    if (value === 'hero' || value === 'friendlyHero') return text.heroes[state.players[value === 'hero' ? 1 : 0].heroId].name
    if (value === 'stop') return text.freeBattle.done
    const option = Object.values(ability?.effects ?? {}).find(effect => effect.options?.[value])?.options?.[value]

    return option?.name ?? text.cards[value]?.name ?? String(value)
  }).join(' · ')
}

export function BattleScreen({ decks, createInitial, text, onBack }: {
  decks: BattleDecks; createInitial: () => BattleState; text: GameText; onBack: () => void
}) {
  const [state, setState] = useState(createInitial)
  const [selection, select] = useState<Selection | null>(null)
  const [zone, setZone] = useState<ZoneSelection | null>(null)
  const [hover, setHover] = useState<CardHoverTarget | null>(null)
  const dismissHover = useCallback(() => setHover(null), [])
  const actions = useMemo(() => legalBattleActions(state, 0), [state])
  const powerPlacement = selection?.kind === 'power' ? selection.placement : undefined
  const placementActions = useMemo(() => powerPlacement ? legalBattleActions(powerPlacement, 0) : actions, [powerPlacement, actions])
  const pendingSummon = powerPlacement?.pendingSummon ?? state.pendingSummon
  const [me, enemy] = state.players
  const labels = text.battle
  const selectedActions = actions.filter(a => {
    if (selection?.kind === 'hand') return 'instanceId' in a && a.instanceId === selection.id
    if (selection?.kind === 'attack') return a.type === 'attack' && a.attackerId === selection.id

    return selection?.kind === 'power' && a.type === 'hero-power'
  })
  const isPlacement = Boolean(pendingSummon) || (selection?.kind === 'hand' && selection.slot === undefined && selectedActions.some(a => a.type === 'summon'))
  const choices = powerPlacement ? [] : state.pendingChoice ? actions : selectedActions.filter(a => a.type !== 'attack' &&
    (a.type !== 'summon' || (selection?.kind === 'hand' && selection.slot === a.slot)))
  const activeCard = selection?.kind === 'hand' ? me.hand.find(entry => entry.instanceId === selection.id)?.cardId
    : state.pendingChoice && 'source' in state.pendingChoice.step ? state.pendingChoice.step.source.cardId : undefined
  const ability = activeCard ? text.cards[activeCard] : text.heroes[me.heroId].power
  const activeActions = useMemo(() => state.active === 0 ? actions : legalBattleActions(state, state.active), [actions, state])
  const end = activeActions.find(action => action.type === 'end-turn')
  const turn = state.result ? labels[state.result.winner === null ? 'tie' : state.result.winner === 0 ? 'victory' : 'defeat']
    : state.active === 0 ? labels.yourTurn : labels.theirTurn

  function commit(next: BattleState) {
    setState(next)
    select(null)
    dismissHover()
  }

  function preparePower(action: Extract<BattleAction, { type: 'hero-power' }>, confirmed: boolean) {
    const next = applyBattleAction(state, 0, action)

    if (next.pendingSummon?.controller === 0) {
      // Use the engine's placement options, but spend mana only when the player picks a slot.
      select({ kind: 'power', placement: next })
    } else if (confirmed) {
      commit(next)
    } else {
      select({ kind: 'power' })
    }
  }

  function act(action: BattleAction, owner: PlayerIndex = 0) {
    if (action.type === 'hero-power') {
      preparePower(action, true)
      return
    }

    const base = action.type === 'place-summon' && powerPlacement ? powerPlacement : state

    commit(applyBattleAction(base, owner, action))
  }

  function choose(next: Selection, options: BattleAction[]) {
    const [only] = options

    dismissHover()
    if (next.kind === 'power') {
      if (options.length === 1 && only.type === 'hero-power' && !only.choices) preparePower(only, false)
      else select(next)
    } else if (options.length === 1 && only.type !== 'summon' && only.type !== 'attack') act(only)
    else select(next)
  }

  function onHover(entry?: BattleCard, anchor?: HTMLElement) {
    setHover(entry && anchor ? { card: cardsById.get(entry.cardId)!, anchor } : null)
  }

  function slotActions(owner: PlayerIndex, slot: number) {
    const unit = state.players[owner].board[slot]

    if (pendingSummon?.boardOwner === owner) return placementActions.filter(a => a.type === 'place-summon' && a.slot === slot)
    if (isPlacement && owner === 0) return selectedActions.filter(a => a.type === 'summon' && a.slot === slot)
    if (owner === 1) return selectedActions.filter(a => a.type === 'attack' && a.target === unit?.instanceId)
    if (selection?.kind === 'hand' || selection?.kind === 'power' || state.pendingChoice || state.pendingSummon) return []

    return actions.filter(a => a.type === 'attack' && a.attackerId === unit?.instanceId)
  }

  function pickSlot(owner: PlayerIndex, slot: number) {
    const options = slotActions(owner, slot)
    const first = options[0]

    if (!first) return
    dismissHover()
    if (first.type === 'attack' && owner === 0) select({ kind: 'attack', id: first.attackerId })
    else if (options.length === 1) act(first)
    else if (selection?.kind === 'hand') select({ ...selection, slot })
  }

  function reset() {
    setState(createInitial())
    setZone(null)
    select(null)
    dismissHover()
  }

  const heroAttack = selectedActions.find(action => action.type === 'attack' && action.target === 'hero')
  const powers = actions.filter(action => action.type === 'hero-power')
  const hand = (owner: PlayerIndex) => {
    const player = state.players[owner]
    const hidden = owner === 1 && !me.opponentHandRevealed

    return <section className={'arena-hand ' + (owner === 0 ? 'arena-hand--mine' : 'arena-hand--enemy')}
      aria-label={owner === 0 ? labels.myHand : labels.enemyHand}>
      <h2>{owner === 0 ? labels.myHand : labels.enemyHand} <b>{player.hand.length}</b></h2>
      <div className="arena-hand__cards">{player.hand.map(entry => {
        if (hidden) return <span key={entry.instanceId} className="arena-cardback" aria-hidden="true"><i /></span>

        const card = cardsById.get(entry.cardId)!
        const options = owner === 0 ? actions.filter(a => 'instanceId' in a && a.instanceId === entry.instanceId) : []

        return <button key={entry.instanceId} type="button" aria-label={text.cards[entry.cardId].name}
          aria-disabled={!options.length} data-selected={selection?.kind === 'hand' && selection.id === entry.instanceId}
          onPointerEnter={event => { if (event.pointerType !== 'touch') onHover(entry, event.currentTarget) }}
          onPointerLeave={dismissHover} onClick={() => { if (options.length) choose({ kind: 'hand', id: entry.instanceId }, options) }}>
          <CardFace entry={entry} text={text} cost={effectiveCardCost(entry, card, state, owner)} />
        </button>
      })}</div>
    </section>
  }

  return <main className="arena">
    <header className="arena-top"><div className="arena-title"><i className="arena-emblem" aria-hidden="true">✦</i>
      <h1>{text.title.freeBattle}</h1><span>{labels.preview}</span></div>
      <nav><button type="button" onClick={reset}>↻ <span>{labels.resetSample}</span></button>
        <button type="button" onClick={onBack}>{labels.leaveBoard} ↗</button></nav>
    </header>
    <div className="arena-layout">
      <div className="arena-band arena-band--enemy">
        <HeroBanner deck={decks[1]} player={enemy} side={1} text={text} target={Boolean(heroAttack)} onAttack={() => { if (heroAttack) act(heroAttack) }} />
        {hand(1)}
      </div>
      <div className="arena-field">
        <FieldRow owner={1} board={enemy.board} text={text} enabled={i => Boolean(slotActions(1, i).length)}
          onSlot={i => pickSlot(1, i)} onHover={onHover} />
        <ManaDisplay player={enemy} label={labels.enemyMana} />
        <div className="arena-divider" role="status"><i /><b>{battleMessage(text, 'turnNumber', { turn: state.turn })}</b>
          <span>{isPlacement ? labels.chooseSlot : selection?.kind === 'attack' ? labels.attackTarget : turn}</span><i />
          {selection && choices.length === 0 && <button type="button" className="arena-cancel" onClick={() => select(null)}>{labels.cancel}</button>}
        </div>
        <FieldRow owner={0} board={me.board} text={text} enabled={i => Boolean(slotActions(0, i).length)}
          selected={selection?.kind === 'attack' ? selection.id : undefined} onSlot={i => pickSlot(0, i)} onHover={onHover} />
        <ManaDisplay player={me} label={labels.myMana} />
      </div>
      <div className="arena-band arena-band--mine">
        <HeroBanner deck={decks[0]} player={me} side={0} text={text} canPower={Boolean(powers.length)}
          onPower={() => choose({ kind: 'power' }, powers)} />{hand(0)}
      </div>
      <aside className="arena-rail">
        <ZoneButtons owner={1} player={enemy} text={text} open={setZone} />
        <button className="arena-end" type="button" disabled={!end} onClick={() => { if (end) act(end, state.active) }}>
          {state.active === 0 ? labels.endTurn : labels.passOpponent} <span aria-hidden="true">›</span>
        </button>
        <ZoneButtons owner={0} player={me} text={text} open={setZone} />
      </aside>
      <BattleHistory entries={state.history} text={text} />
    </div>
    {choices.length > 0 && <div className="arena-choice" aria-label={labels.chooseMode}>
      <strong>{activeCard ? text.cards[activeCard]?.name : ability?.name}</strong>
      {choices.map((action, i) => <button type="button" key={i} onClick={() => act(action)}>
        {describeChoices('choices' in action ? action.choices ?? {} : {}, state, text, ability) || (action.type === 'hero-power' ? labels.usePower : labels.chooseTarget)}
      </button>)}
      {!state.pendingChoice && <button type="button" className="arena-cancel" onClick={() => select(null)}>{labels.cancel}</button>}
    </div>}
    {zone && <ZoneDialog selection={zone} player={state.players[zone.owner]} text={text} close={() => setZone(null)} />}
    {hover && <CardHoverPreview {...hover} text={text} onDismiss={dismissHover} />}
  </main>
}
