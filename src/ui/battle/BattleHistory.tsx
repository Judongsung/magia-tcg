import { useRef, type CSSProperties } from 'react'
import type { BattleLogEntry } from '../../game/battle/types.ts'
import { battleMessage } from '../../locales/battleText.ts'
import type { GameText } from '../../locales/types.ts'

const RECENT_ENTRY_COUNT = 3

function describe(entry: BattleLogEntry, text: GameText) {
  const labels = text.battle
  const side = entry.owner === 0 ? labels.player : labels.opponent
  const card = 'cardId' in entry ? text.cards[entry.cardId].name : ''

  if (entry.kind === 'result') {
    return entry.winner === null ? labels.tie : entry.winner === 0 ? labels.victory : labels.defeat
  }

  return battleMessage(text, 'history_' + entry.kind, {
    side, card,
    power: entry.kind === 'power' ? text.heroes[entry.heroId].power.name : '',
    target: entry.kind === 'attack' && entry.defenderId ? text.cards[entry.defenderId].name : labels.hero,
    amount: 'amount' in entry ? entry.amount : 0,
  })
}

function HistoryList({ entries, text }: { entries: BattleLogEntry[]; text: GameText }) {
  return <ol>{entries.map((entry, index) => <li key={index}>
    <small>{battleMessage(text, 'turnNumber', { turn: entry.turn })}</small>
    <span>{describe(entry, text)}</span>
  </li>)}</ol>
}

export function BattleHistory({ entries, text }: { entries: BattleLogEntry[]; text: GameText }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const labels = text.battle

  return <section className="arena-history" aria-label={labels.recentHistory}
    style={{ '--recent-rows': RECENT_ENTRY_COUNT } as CSSProperties}>
    <header><h2>{labels.recentHistory}</h2>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-label={labels.fullHistory}>{labels.viewAll}</button>
    </header>
    <HistoryList entries={entries.slice(-RECENT_ENTRY_COUNT).reverse()} text={text} />
    <dialog className="arena-dialog" ref={dialog} aria-label={labels.fullHistory}>
      <header><h2>{labels.fullHistory}</h2>
        <button type="button" className="arena-icon-button" aria-label={labels.close} onClick={() => dialog.current?.close()}>×</button>
      </header>
      <HistoryList entries={entries} text={text} />
    </dialog>
  </section>
}
