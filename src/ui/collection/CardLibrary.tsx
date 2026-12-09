import { CARD_TYPES, CARD_VARIANT } from '../../constants/cards/definition.ts'
import { FACTION } from '../../constants/factions.ts'
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/cards/CardFrame.tsx'
import { CardCountBadge } from '../shared/cards/list/CardCountBadge.tsx'
import { FilterTabs } from '../shared/FilterTabs.tsx'
import type { CardHoverTarget } from '../shared/cards/hover/cardHoverTarget.ts'
import { CardHoverPreview } from '../shared/cards/hover/CardHoverPreview.tsx'
import { cardOrder } from '../shared/cards/list/cardOrder.ts'
import { cardTagNames } from '../shared/cards/cardTagNames.ts'
import './card-catalog.css'

const FILTER_CARD_TYPES = [CARD_TYPES.PROJECT, CARD_TYPES.SPELL, CARD_TYPES.EQUIPMENT, CARD_TYPES.UNIT] as const
const WORKSHOP_TAB = 'workshop'

type CardLibraryProps = {
  cards: readonly CardDefinition[]
  text: GameText
  workshopCardIds?: ReadonlySet<string>
  workshopLoadFailed?: boolean
  showGeneratedFilter?: boolean
} & (
  | { onPick: (card: CardDefinition) => void; cardCounts?: ReadonlyMap<string, number>; renderDetails?: never }
  | { renderDetails: (card: CardDefinition) => ReactNode; onPick?: never; cardCounts?: never }
)

function normalizeSearch(value: string) {
  return value.normalize().trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

function cardSearchText(card: CardDefinition, text: GameText) {
  const copy = text.cards[card.id]
  const fields = [copy.name, copy.text, copy.project?.name, ...cardTagNames(card.tags, text)]

  for (const effect of Object.values(copy.effects ?? {})) {
    fields.push(effect.text)
    for (const option of Object.values(effect.options ?? {})) fields.push(option.name, option.text)
  }

  return fields.filter((field): field is string => Boolean(field)).map(normalizeSearch).join('\n')
}

export function CardLibrary({ cards, text, onPick, cardCounts, renderDetails, workshopCardIds, workshopLoadFailed,
  showGeneratedFilter = Boolean(renderDetails) }: CardLibraryProps) {
  const [selectedTab, setSelectedTab] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selectedTypes, setSelectedTypes] = useState(() => new Set<CardDefinition['type']>(FILTER_CARD_TYPES))
  const [showGenerated, setShowGenerated] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hovered, setHovered] = useState<CardHoverTarget | null>(null)
  const dismiss = useCallback(() => setHovered(null), [])
  const index = useMemo(() => cards.toSorted(cardOrder(text.cards, document.documentElement.lang))
    .map(card => ({ card, searchText: cardSearchText(card, text) })), [cards, text])
  const search = normalizeSearch(query)
  const entries = useMemo(() => index
    .filter(({ card, searchText }) => {
      if (!selectedTypes.has(card.type) || !searchText.includes(search)) return false
      if (card.faction === FACTION.NPC) return selectedTab === FACTION.NPC
      if (!showGenerated && card.collectible === false) return false
      if (selectedTab === WORKSHOP_TAB) return workshopCardIds?.has(card.id)

      return selectedTab === null || card.faction === selectedTab
    })
    .map(({ card }) => card), [index, selectedTypes, selectedTab, search, showGenerated, workshopCardIds])
  const factions = useMemo(() => new Set(cards.map(card => card.faction)), [cards])
  const selected = entries.find(card => card.id === selectedId) ?? entries[0]
  const tabs = [
    { id: null, name: text.catalog.all },
    ...Object.entries(text.catalog.factions).filter(([id]) => factions.has(id)).map(([id, name]) => ({ id, name })),
    ...(workshopCardIds ? [{ id: WORKSHOP_TAB, name: text.title.workshop }] : []),
  ]

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [search, selectedTypes, selectedTab, showGenerated])

  function changeTypeFilter(type: CardDefinition['type'], checked: boolean) {
    dismiss()
    setSelectedTypes(previous => {
      const next = new Set(previous)

      if (checked) next.add(type)
      else next.delete(type)

      return next
    })
  }

  return (
    <div className="card-library">
      <div className="catalog-filters">
        <input type="search" value={query} aria-label={text.catalog.search} placeholder={text.catalog.search}
          onChange={event => { dismiss(); setQuery(event.target.value) }} />
        <div className="catalog-type-filters" role="group" aria-label={text.catalog.cardTypes}>
          {FILTER_CARD_TYPES.map(type => (
            <label key={type}>
              <input type="checkbox" checked={selectedTypes.has(type)}
                onChange={event => changeTypeFilter(type, event.currentTarget.checked)} />
              {type === CARD_TYPES.EQUIPMENT ? text.catalog.equipmentFilter : text.cardFrame.types[type]}
            </label>
          ))}
        </div>
        {showGeneratedFilter && selectedTab !== FACTION.NPC && <label><input type="checkbox" checked={showGenerated}
          onChange={event => { dismiss(); setShowGenerated(event.currentTarget.checked) }} />{text.catalog.showGenerated}</label>}
      </div>
      <FilterTabs label={text.catalog.faction} options={tabs} selected={selectedTab} onSelect={id => { dismiss(); setSelectedTab(id) }} />
      <div className={renderDetails ? 'catalog-body' : 'catalog-body catalog-body--list'}>
        <div className="catalog-scroll" ref={scroll}>
          {workshopLoadFailed && <p role="status">{text.workshop.readError}</p>}
          {entries.length === 0 && <p role="status">{text.catalog.noMatches}</p>}
          <div className="catalog-grid">
            {entries.map(card => {
              const name = text.cards[card.id].name
              const count = cardCounts?.get(card.id)
              const label = count === undefined ? name : `${name}, ${text.freeBattle.cardCount.replace('{count}', String(count))}`

              return (
                <div className="catalog-item" key={card.id}>
                  <CardFrame card={card} text={text} variant={CARD_VARIANT.COMPACT} />
                  <button className="catalog-select" type="button" aria-label={label}
                    aria-pressed={renderDetails ? card.id === selected?.id : undefined}
                    onPointerEnter={event => {
                      if (event.pointerType !== 'touch') setHovered({ card, anchor: event.currentTarget })
                    }} onPointerLeave={dismiss}
                    onClick={() => {
                      dismiss()
                      if (onPick) onPick(card)
                      else setSelectedId(card.id)
                    }}>
                    {count !== undefined && <CardCountBadge count={count} />}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
        {selected && renderDetails?.(selected)}
      </div>
      {hovered && <CardHoverPreview findCard={id => cards.find(card => card.id === id)} {...hovered} text={text} onDismiss={dismiss} />}
    </div>
  )
}
