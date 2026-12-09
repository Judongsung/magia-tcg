import { LINK_KEYWORD, type KeywordMarkId } from '../../../constants/keywordMarks.ts'
import { KeywordMark } from '../../shared/KeywordMark.tsx'
import { battlePowerText } from '../../../locales/battleAbility.ts'
import { boardPosition } from '../../../game/battle/board/positions.ts'
import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_SELECTION } from '../../../constants/battle/input.ts'
import { hasActiveTaunt } from '../../../game/battle/board/concealment.ts'
import { UNIDENTIFIED_ART_PATH } from '../../../constants/assets.ts'
import { CARD_TAG, CARD_TYPES, HIDDEN_CARD_STAT } from '../../../constants/cards/definition.ts'
import { KeywordText } from '../../shared/KeywordText.tsx'
import { AssetImage } from '../../shared/artwork/AssetImage.tsx'
import { artImageStyle } from '../../shared/artwork/artImageStyle.ts'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { findHero } from '../../../data/heroes/index.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import type { BattleCard, BattlePlayer, BattleProject, BattleState, BattleUnit, PlayerIndex, StatusStore } from '../../../game/battle/types.ts'
import type { BattleDeck } from '../../../game/decks/definition.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { DeckHeroArt } from '../../decks/portrait/DeckHeroArt.tsx'
import { deckName } from '../../decks/deckName.ts'
import { useContext, type CSSProperties } from 'react'

type CardHoverHandler = (entry?: BattleCard, anchor?: HTMLElement, activeTags?: string[]) => void

const FIELD_KEYWORDS = [
  COMBAT_TAGS.TAUNT, COMBAT_TAGS.SHIELD, COMBAT_TAGS.STEALTH, COMBAT_TAGS.IMMUNE, LINK_KEYWORD,
] as const satisfies readonly KeywordMarkId[]

function FieldMarks({ marks }: { marks: KeywordMarkId[] }) {
  if (!marks.length) return null

  return <span className="arena-slot__marks" aria-hidden="true">
    {marks.map(mark => <KeywordMark key={mark} id={mark} />)}
  </span>
}

export function HeroBanner({ deck, player, side, state, text, target, hit, onTarget, onPower, canPower, hideHealth }: {
  state: BattleState; deck: BattleDeck; player: BattlePlayer; side: PlayerIndex; text: GameText
  target?: string; hit?: boolean; onTarget?: () => void; onPower?: () => void; canPower?: boolean; hideHealth?: boolean
}) {
  const copy = text.heroes[player.heroId]
  const name = text.decks[deck.id]?.heroName ?? copy.name
  const hero = findHero(player.heroId)!
  const power = hero.power
  const description = battlePowerText(state, side, hero, text)
  const hasPower = power.effects.length > 0 || Boolean(power.passive)
  const health = hideHealth ? HIDDEN_CARD_STAT : player.health

  return <section className="arena-hero" data-side={side} data-hero={side} data-hit={hit || undefined} aria-label={name}>
    <div className="arena-hero__art"><DeckHeroArt deck={deck} /></div>
    <div className="arena-hero__identity">
      <small>{deckName(deck, text)}</small>
      <DebuffBadges statuses={player.statuses} text={text} />
      <strong>{name}</strong>
    </div>
    <span className="arena-hero__hp" aria-label={text.cardFrame.health + ' ' + health}>♥ {health}</span>
    {hasPower && <div className="arena-power">
      <button type="button" className="arena-power-orb" aria-disabled={!canPower} onClick={canPower ? onPower : undefined}
        data-drag-source={canPower ? BATTLE_SELECTION.POWER : undefined}
        aria-label={text.battle.power + ' · ' + copy.power.name} aria-describedby={'arena-power-' + side}>
        <span className="arena-power-crown" aria-hidden="true" />{power.effects.length > 0 && <b>{power.cost}</b>}
      </button>
      <span id={'arena-power-' + side} className="arena-power__tip" role="tooltip">
        <strong>{copy.power.name}{power.effects.length > 0 && ` · ${text.cardFrame.cost} ${power.cost}`}</strong><KeywordText {...description} />
      </span>
    </div>}
    {target && <button type="button" className="arena-hit" onClick={onTarget} aria-label={name + ' · ' + target} />}
  </section>
}

function ProjectStatus({ project, text, onHover }: { project: BattleProject; text: GameText; onHover: CardHoverHandler }) {
  const goal = useContext(BattleCardViewContext)!.cards.get(project.cardId)!.project!.goal
  const copy = text.cards[project.cardId]

  return <section className="arena-project" aria-label={copy.name}
    onPointerEnter={event => { if (event.pointerType !== 'touch') onHover(project, event.currentTarget) }}
    onPointerLeave={() => onHover()}>
    <strong>{copy.name}</strong>
    <span>{project.progress} / {goal}{project.completed && <> · {text.battle.projectComplete}</>}</span>
    <progress value={project.progress} max={goal} aria-label={copy.project?.name ?? copy.name} />
  </section>
}

export function FieldResources({ player, manaLabel, text, onHover }: {
  player: BattlePlayer; manaLabel: string; text: GameText; onHover: CardHoverHandler
}) {
  return <div className="arena-resources">
    {player.project && <ProjectStatus project={player.project} text={text} onHover={onHover} />}
    <section className="arena-mana" aria-label={manaLabel}>
      <small>{manaLabel}</small>
      <strong>{player.mana}<em> / {player.maxMana}</em></strong>
      <div aria-hidden="true">{Array.from({ length: player.maxMana }, (_, i) => <i key={i} data-full={i < player.mana} />)}</div>
    </section>
  </div>
}

function DebuffBadges({ statuses, text }: { statuses?: StatusStore; text: GameText }) {
  const active = Object.entries(statuses ?? {}).filter(([id, status]) => id !== STATUS.TECHNOLOGY && status.stacks > 0)

  if (!active.length) return null

  return <span className="arena-debuffs">
    {active.map(([id, status]) => <span key={id}>
      {text.keywords[id].name}
      {(id === STATUS.POISON || status.stacks > 1) && <b> ×{status.stacks}</b>}
    </span>)}
  </span>
}

function UnitStats({ attack, health, text }: { attack: number | typeof HIDDEN_CARD_STAT; health: number | typeof HIDDEN_CARD_STAT; text: GameText }) {
  return <span className="arena-stats">
    <span aria-label={text.cardFrame.attack + ' ' + attack}>⚔ {attack}</span>
    <span aria-label={text.cardFrame.health + ' ' + health}>♥ {health}</span>
  </span>
}

export function UnidentifiedFace({ cost, text }: { cost?: number; text: GameText }) {
  return <span className="arena-face arena-face--unidentified">
    <AssetImage assetPath={UNIDENTIFIED_ART_PATH} draggable={false} />
    {cost !== undefined && <b className="arena-cost" aria-label={text.cardFrame.cost + ' ' + cost}>{cost}</b>}
    <span className="arena-face__foot">
      <strong>{text.keywords[CARD_TAG.UNIDENTIFIED].name}</strong>
      <UnitStats attack={HIDDEN_CARD_STAT} health={HIDDEN_CARD_STAT} text={text} />
    </span>
  </span>
}

export function CardFace({ entry, text, battlefield, cost, expected, hideHealth }: {
  entry: BattleCard; text: GameText; battlefield?: BattleUnit; cost?: number; expected?: { attack?: number; health?: number }; hideHealth?: boolean
}) {
  const card = useContext(BattleCardViewContext)!.cards.get(entry.cardId)!
  const name = text.cards[card.id].name
  const artStyle = battlefield?.occupiesWholeBoard ? artImageStyle(card.artCrop)
    : { objectPosition: `${(card.artCrop?.x ?? .5) * 100}% ${(card.artCrop?.y ?? .5) * 100}%` }
  const healthHidden = hideHealth || (battlefield?.tags ?? card.tags).includes(COMBAT_TAGS.INSCRUTABLE)
  const health = healthHidden ? HIDDEN_CARD_STAT : battlefield?.health ?? expected?.health ?? card.health!

  return <span className="arena-face">
    <AssetImage draggable={false} assetPath={card.artUrl} style={artStyle} />
    {cost !== undefined && <b className="arena-cost" aria-label={text.cardFrame.cost + ' ' + cost}>{cost}</b>}
    <span className="arena-face__foot">
      {battlefield && <DebuffBadges statuses={battlefield.statuses} text={text} />}
      <strong>{name}</strong>
      {card.type === CARD_TYPES.UNIT && <UnitStats attack={battlefield?.attack ?? expected?.attack ?? card.attack!} health={health} text={text} />}
    </span>
  </span>
}

export function FieldRow({ board, owner, text, enabled, selected, attacker, hitUnits, revealedUnits, canDrag, onSlot, onHover, onHoverUnidentified, hideHealth }: {
  board: BattlePlayer['board']; owner: PlayerIndex; text: GameText
  enabled: (index: number) => boolean; selected?: number; onSlot: (index: number) => void
  revealedUnits?: ReadonlySet<number>
  attacker?: number; hitUnits?: ReadonlySet<number>; canDrag?: (index: number) => boolean
  onHover: CardHoverHandler
  onHoverUnidentified?: (cost: number, anchor: HTMLElement) => void
  hideHealth?: boolean
}) {
  const side = owner === 0 ? text.battle.myField : text.battle.enemyField
  const combatTags = Object.values(COMBAT_TAGS)
  const wholeBoard = board.some(unit => unit?.occupiesWholeBoard)

  return <section className="arena-row" data-side={owner} aria-label={side} style={{ '--board-columns': board.length } as CSSProperties}>
    {board.map((unit, index) => {
      if (wholeBoard && !unit) return null

      const position = boardPosition(owner, index, board.length)
      const label = wholeBoard ? side : battleMessage(text, BATTLE_MESSAGE_KEY.SLOT, { side, slot: position })
      const available = enabled(index)
      const unrevealed = unit?.concealedCost !== undefined && !revealedUnits?.has(unit.instanceId)
      const concealedCost = owner === 1 && unrevealed ? unit.concealedCost : undefined
      const hidden = concealedCost !== undefined
      const name = hidden ? text.keywords[CARD_TAG.UNIDENTIFIED].name : unit && text.cards[unit.cardId].name
      const activeTags: string[] = unit && !hidden ? combatTags.filter(tag =>
        tag === COMBAT_TAGS.TAUNT ? hasActiveTaunt(unit) : unit.tags.includes(tag)) : []

      if (!hidden && unit?.links?.length) activeTags.push(LINK_KEYWORD)

      const keywords = FIELD_KEYWORDS.filter(tag => activeTags.includes(tag) && (tag !== COMBAT_TAGS.SHIELD || !unrevealed))
      const marks: KeywordMarkId[] = unrevealed ? [CARD_TAG.UNIDENTIFIED, ...keywords] : keywords

      return <button type="button" key={index} className={'arena-slot' + (wholeBoard ? ' arena-slot--whole-board' : '')} aria-disabled={!available}
        data-slot={index} data-owner={owner} data-instance={unit?.instanceId}
        data-keywords={keywords.join(' ') || undefined}
        aria-description={marks.map(tag => text.keywords[tag].name).join(' · ') || undefined}
        data-drag-source={unit && canDrag?.(index) ? BATTLE_SELECTION.ATTACK : undefined}
        data-attacking={unit && unit.instanceId === attacker ? true : undefined}
        data-hit={unit && hitUnits?.has(unit.instanceId) ? true : undefined}
        data-occupied={Boolean(unit)} data-selected={unit !== null && selected === unit.instanceId}
        data-available={available} onClick={() => { if (available) onSlot(index) }}
        onPointerEnter={event => {
          if (!unit || event.pointerType === 'touch') return
          if (hidden) {
            onHoverUnidentified?.(concealedCost, event.currentTarget)

            return
          }

          onHover(unit, event.currentTarget, [...activeTags, ...Object.keys(unit.statuses ?? {})])
        }}
        onPointerLeave={() => onHover()} aria-label={name ? label + ' · ' + name : label}>
        <span className="arena-slot__header">
          {wholeBoard ? <span className="arena-slot__positions" aria-hidden="true">{board.map((_, slot) =>
            <span className="arena-slot__index" key={slot}>{boardPosition(owner, slot, board.length)}</span>)}</span>
            : <span className="arena-slot__index">{position}</span>}
          <FieldMarks marks={marks} />
        </span>
        {hidden ? <UnidentifiedFace text={text} /> : unit ? <CardFace entry={unit} battlefield={unit} text={text} hideHealth={hideHealth} />
          : <span className="arena-slot__mark" aria-hidden="true" />}
      </button>
    })}
  </section>
}
