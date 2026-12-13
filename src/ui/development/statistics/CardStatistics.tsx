import { useMemo, useState } from 'react'
import { DialogCloseButton } from '../../shared/overlays/DialogCloseButton.tsx'
import { officialCards } from '../../../catalog/cards/index.ts'
import { DECK_CARD_TAGS } from '../../../constants/cards/definition.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardDetails } from '../../collection/CardDetails.tsx'
import '../../collection/card-catalog.css'
import { FilterTabs } from '../../shared/FilterTabs.tsx'
import { CardList } from '../../shared/cards/list/CardList.tsx'
import { cardOrder } from '../../shared/cards/list/cardOrder.ts'
import { cardStatistics, LAST_MANA_BUCKET, STAT_TYPES } from './cardStatistics.ts'
import './statistics.css'

const SCOPE = { BUILDABLE: 'buildable', OFFICIAL: 'official' } as const
type Scope = typeof SCOPE[keyof typeof SCOPE]
type CardType = CardDefinition['type']

export default function CardStatistics({ text, onBack }: { text: GameText; onBack: () => void }) {
  const labels = text.development.cardStats
  const [scope, setScope] = useState<Scope>(SCOPE.BUILDABLE)
  const [tag, setTag] = useState<string | null>(null)
  const [faction, setFaction] = useState<string | null>(null)
  const [type, setType] = useState<CardType | null>(null)
  const [mana, setMana] = useState<number | null>(null)
  const [cardId, setCardId] = useState<string | null>(null)
  const stats = useMemo(() => cardStatistics(officialCards, scope === SCOPE.OFFICIAL, tag, faction, type, mana),
    [scope, tag, faction, type, mana])
  const rows = useMemo(() => stats.matching.toSorted(cardOrder(text.cards))
    .map(item => ({ item, name: text.cards[item.id].name })), [stats, text])
  const selected = rows.find(row => row.item.id === cardId)?.item ?? rows[0]?.item
  const peak = Math.max(1, ...stats.costs)
  const countLabel = (count: number) => labels.count.replace('{count}', String(count))
  const factionName = (side: string | null) => side ? text.catalog.factions[side] : text.catalog.all
  const typeName = (kind: CardType | null) => kind ? text.cardFrame.types[kind] : text.catalog.all
  const costLabel = (cost: number) => cost === LAST_MANA_BUCKET ? cost + '+' : String(cost)
  const selectionName = [factionName(faction), type && typeName(type)].filter(Boolean).join(' · ')

  function selectCell(side: string | null, kind: CardType | null) {
    setFaction(side)
    setType(kind)
    setMana(null)
    setCardId(null)
  }

  return <div className="card-stats">
    <header className="card-stats__header">
      <h2 id="heading-development">{labels.title}</h2>
      <DialogCloseButton label={text.title.previous} onClick={onBack} />
    </header>
    <div className="card-stats__filters">
      <FilterTabs label={labels.scope} options={Object.values(SCOPE).map(id => ({ id, name: labels[id] }))}
        selected={scope} onSelect={id => { setScope(id); selectCell(null, null) }} />
      <label>{text.workshop.tags} <select value={tag ?? ''} onChange={event => { setTag(event.target.value || null); setMana(null) }}>
        <option value="">{text.catalog.all}</option>
        {Object.values(DECK_CARD_TAGS).map(id => <option key={id} value={id}>{text.keywords[id].name}</option>)}
      </select></label>
    </div>
    <div className="card-stats__summary">
      <div className="card-stats__table">
        <table>
          <caption>{labels.matrix}</caption>
          <thead><tr><th scope="col">{text.catalog.faction}</th>
            {STAT_TYPES.map(kind => <th key={kind} scope="col">{typeName(kind)}</th>)}
            <th scope="col">{labels.total}</th>
          </tr></thead>
          <tbody>{stats.matrix.map(row => <tr key={row.faction ?? ''}>
            <th scope="row">{factionName(row.faction)}</th>
            {[...STAT_TYPES, null].map((kind, index) => {
              const count = kind ? row.counts[index] : row.total
              return <td key={kind ?? ''}><button type="button"
                aria-label={`${factionName(row.faction)} · ${typeName(kind)} · ${countLabel(count)}`}
                aria-pressed={row.faction === faction && kind === type} onClick={() => selectCell(row.faction, kind)}>
                {count}
              </button></td>
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <section>
        <h3>{labels.mana} <small>{selectionName}</small></h3>
        <div className="card-stats__chart">
          {stats.costs.map((count, cost) => <button key={cost} type="button" aria-pressed={mana === cost}
            aria-label={text.catalog.mana.replace('{cost}', costLabel(cost)) + ' · ' + countLabel(count)}
            onClick={() => { setMana(mana === cost ? null : cost); setCardId(null) }}>
            <span>{count}</span>
            <span className="card-stats__track"><i style={{ height: (count / peak * 100) + '%' }} /></span>
            <strong>{costLabel(cost)}</strong>
          </button>)}
        </div>
      </section>
    </div>
    <h3>{labels.cards} <small>{[selectionName, mana !== null && text.catalog.mana.replace('{cost}', costLabel(mana)), countLabel(rows.length)].filter(Boolean).join(' · ')}</small></h3>
    {selected ? <div className="card-stats__cards">
      <div className="card-stats__list">
        <CardList rows={rows} label={labels.cards} text={text} selectedId={selected.id} onSelect={setCardId} />
      </div>
      <CardDetails key={selected.id} card={selected} text={text} />
    </div> : <p role="status">{text.catalog.noMatches}</p>}
  </div>
}
