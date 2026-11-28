import { cardsById } from '../../data/cards/index.ts'
import { heroes } from '../../data/heroes/index.ts'
import type { BattleCard, BattlePlayer, BattleUnit, PlayerIndex } from '../../game/battle/types.ts'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import { battleMessage } from '../../locales/battleText.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { deckName } from '../decks/deckName.ts'

export function HeroBanner({ deck, player, side, text, target, onAttack, onPower, canPower }: {
  deck: DeckDefinition; player: BattlePlayer; side: PlayerIndex; text: GameText
  target?: boolean; onAttack?: () => void; onPower?: () => void; canPower?: boolean
}) {
  const copy = text.heroes[player.heroId]
  const name = text.decks[deck.id]?.heroName ?? copy.name
  const power = heroes.find(hero => hero.id === player.heroId)!.power

  return <section className="arena-hero" data-side={side} aria-label={name}>
    <DeckHeroArt deck={deck} />
    <div className="arena-hero__identity"><small>{deckName(deck, text)}</small><strong>{name}</strong></div>
    <span className="arena-hero__hp" aria-label={text.cardFrame.health + ' ' + player.health}>♥ {player.health}</span>
    {side === 0 && <button type="button" className="arena-power" disabled={!canPower} onClick={onPower}
      title={copy.power.name + ' · ' + copy.power.text} aria-label={text.battle.power + ' · ' + copy.power.name}>
      <span aria-hidden="true">✧</span> {copy.power.name} <b>{power.cost}</b>
    </button>}
    {target && <button type="button" className="arena-hit" onClick={onAttack} aria-label={name + ' · ' + text.battle.attackTarget} />}
  </section>
}

export function CardFace({ entry, text, battlefield, cost }: {
  entry: BattleCard; text: GameText; battlefield?: BattleUnit; cost?: number
}) {
  const card = cardsById.get(entry.cardId)!
  const name = text.cards[card.id].name

  return <span className="arena-face">
    {card.artUrl && <img src={import.meta.env.BASE_URL + card.artUrl} alt=""
      style={{ objectPosition: `${(card.artCrop?.x ?? .5) * 100}% ${(card.artCrop?.y ?? .5) * 100}%` }} />}
    {cost !== undefined && <b className="arena-cost" aria-label={text.cardFrame.cost + ' ' + cost}>{cost}</b>}
    <span className="arena-face__foot"><strong>{name}</strong>
      {card.type === 'unit' && <span className="arena-stats">
        <span aria-label={text.cardFrame.attack + ' ' + (battlefield?.attack ?? card.attack)}>⚔ {battlefield?.attack ?? card.attack}</span>
        <span aria-label={text.cardFrame.health + ' ' + (battlefield?.health ?? card.health)}>♥ {battlefield?.health ?? card.health}</span>
      </span>}
    </span>
  </span>
}

export function FieldRow({ board, owner, text, enabled, selected, onSlot, onHover }: {
  board: BattlePlayer['board']; owner: PlayerIndex; text: GameText
  enabled: (index: number) => boolean; selected?: number; onSlot: (index: number) => void
  onHover: (entry?: BattleCard, anchor?: HTMLElement) => void
}) {
  const side = owner === 0 ? text.battle.myField : text.battle.enemyField

  return <section className="arena-row" data-side={owner} aria-label={side}>
    {board.map((unit, index) => {
      const position = owner === 0 ? index + 1 : board.length - index
      const label = battleMessage(text, 'slot', { side, slot: position })
      const available = enabled(index)

      return <button type="button" key={index} className="arena-slot" aria-disabled={!available}
        data-occupied={Boolean(unit)} data-selected={unit !== null && selected === unit.instanceId}
        data-available={available} onClick={() => { if (available) onSlot(index) }}
        onPointerEnter={event => { if (unit && event.pointerType !== 'touch') onHover(unit, event.currentTarget) }}
        onPointerLeave={() => onHover()} aria-label={unit ? label + ' · ' + text.cards[unit.cardId].name : label}>
        <span className="arena-slot__index">{position}</span>
        {unit ? <CardFace entry={unit} battlefield={unit} text={text} /> : <span className="arena-slot__mark" aria-hidden="true" />}
      </button>
    })}
  </section>
}
