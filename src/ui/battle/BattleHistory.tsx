import { BATTLE_MESSAGE_KEY } from '../../constants/locales.ts'
import { BATTLE_FIELD } from '../../constants/battle.ts'
import { BATTLE_EVENT, LOG_SUBJECT } from '../../constants/battleEvents.ts'
import { KeywordText } from '../shared/KeywordText.tsx'
import { useCallback, useRef, useState, type CSSProperties } from 'react'
import { cardsById } from '../../data/cards/index.ts'
import { HoverPopup } from '../shared/HoverPopup.tsx'
import { CardFrame } from '../shared/CardFrame.tsx'
import { AssetImage } from '../shared/AssetImage.tsx'
import type { BattleLogEntry, BattleLogSubject } from '../../game/battle/types.ts'
import { battleMessage, battleResultText } from '../../locales/battleText.ts'
import type { GameText } from '../../locales/types.ts'

const HISTORY_PREFIX = 'history_'
const RECENT_ENTRY_COUNT = 3

function describe(entry: BattleLogEntry, text: GameText) {
  const labels = text.battle
  const side = entry.owner === 0 ? labels.player : labels.opponent
  const card = BATTLE_FIELD.CARD_ID in entry ? text.cards[entry.cardId].name : ''

  if (entry.kind === BATTLE_EVENT.RESULT) {
    return battleResultText(text, entry.winner)
  }

  return battleMessage(text, HISTORY_PREFIX + entry.kind, {
    side, card,
    power: entry.kind === BATTLE_EVENT.POWER ? text.heroes[entry.heroId].power.name : '',
    target: entry.kind === BATTLE_EVENT.ATTACK && entry.defenderId ? text.cards[entry.defenderId].name : labels.hero,
    amount: BATTLE_FIELD.AMOUNT in entry ? entry.amount : 0,
  })
}

function sourceOf(entry: BattleLogEntry): BattleLogSubject | undefined {
  if (entry.source) return entry.source
  if (entry.kind === BATTLE_EVENT.POWER) return { type: LOG_SUBJECT.POWER, owner: entry.owner, id: entry.heroId }
  if (entry.kind === BATTLE_EVENT.PLAY || entry.kind === BATTLE_EVENT.ATTACK || entry.kind === BATTLE_EVENT.SUMMON) {
    return { type: LOG_SUBJECT.CARD, owner: entry.owner, id: entry.cardId }
  }
}

function HistorySubject({ subject, text, detailed }: { subject: BattleLogSubject; text: GameText; detailed?: boolean }) {
  const side = subject.owner === 0 ? text.battle.player : text.battle.opponent

  if (subject.type === LOG_SUBJECT.CARD) {
    const card = cardsById.get(subject.id)!

    if (detailed) return <CardFrame card={card} text={text} />

    return <div className="arena-history-subject">
      <AssetImage assetPath={card.artUrl} />
      <span>{side} · {text.cards[subject.id].name}</span>
    </div>
  }

  const hero = text.heroes[subject.id]

  return <div>{side} · {subject.type === LOG_SUBJECT.POWER ? hero.power.name : hero.name}
    {subject.type === LOG_SUBJECT.POWER && <p><KeywordText {...hero.power} /></p>}
  </div>
}

function HistoryList({ entries, text, recent }: { entries: BattleLogEntry[]; text: GameText; recent?: boolean }) {
  const [hover, setHover] = useState<{ index: number; anchor: HTMLElement } | null>(null)
  const dismiss = useCallback(() => setHover(null), [])
  const start = recent ? Math.max(0, entries.length - RECENT_ENTRY_COUNT) : 0
  const entry = hover && hover.index >= start ? entries[hover.index] : undefined
  const source = entry && sourceOf(entry)

  return <>
    <ol>{entries.slice(start).reverse().map((item, offset) => {
      const index = entries.length - 1 - offset

      return <li key={index} tabIndex={0}
        onPointerEnter={event => { if (event.pointerType !== 'touch') setHover({ index, anchor: event.currentTarget }) }}
        onPointerLeave={dismiss} onFocus={event => setHover({ index, anchor: event.currentTarget })} onBlur={dismiss}>
        <small>{battleMessage(text, BATTLE_MESSAGE_KEY.TURN_NUMBER, { turn: item.turn })}</small>
        <span>{describe(item, text)}</span>
      </li>
    })}</ol>
    {hover && entry && <HoverPopup anchor={hover.anchor} className="card-hover-preview arena-history-tip" onDismiss={dismiss}>
      <strong>{describe(entry, text)}</strong>
      {source && <section><small>{text.battle.historySource}</small><HistorySubject subject={source} text={text} detailed /></section>}
      {entry.targets?.length ? <section><small>{text.battle.historyTarget}</small>
        {entry.targets.map((target, index) => <HistorySubject key={index} subject={target} text={text} />)}
      </section> : null}
    </HoverPopup>}
  </>
}

export function BattleHistory({ entries, text }: { entries: BattleLogEntry[]; text: GameText }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const labels = text.battle

  return <section className="arena-history" aria-label={labels.recentHistory}
    style={{ '--recent-rows': RECENT_ENTRY_COUNT } as CSSProperties}>
    <header><h2>{labels.recentHistory}</h2>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-label={labels.fullHistory}>{labels.viewAll}</button>
    </header>
    <HistoryList entries={entries} text={text} recent />
    <dialog className="arena-dialog" ref={dialog} aria-label={labels.fullHistory}>
      <header><h2>{labels.fullHistory}</h2>
        <button type="button" className="arena-icon-button" aria-label={labels.close} onClick={() => dialog.current?.close()}>×</button>
      </header>
      <HistoryList entries={entries} text={text} />
    </dialog>
  </section>
}
