import { LINK_KEYWORD, type KeywordMarkId } from '../../../constants/keywordMarks.ts'
import { KeywordMark } from '../../shared/KeywordMark.tsx'
import { boardPosition } from '../../../game/battle/board/positions.ts'
import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_SELECTION } from '../../../constants/battle/input.ts'
import { hasActiveTaunt } from '../../../game/battle/board/concealment.ts'
import { CARD_TAG } from '../../../constants/cards/definition.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import type { BattlePlayer, PlayerIndex } from '../../../game/battle/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { type CSSProperties } from 'react'
import { CardFace, UnidentifiedFace } from './CardFace.tsx'
import type { CardHoverHandler } from './cardHover.ts'

const FIELD_KEYWORDS = [
  COMBAT_TAGS.TAUNT, COMBAT_TAGS.SHIELD, COMBAT_TAGS.STEALTH, COMBAT_TAGS.IMMUNE, LINK_KEYWORD,
] as const satisfies readonly KeywordMarkId[]

function FieldMarks({ marks }: { marks: KeywordMarkId[] }) {
  if (!marks.length) return null

  return <span className="arena-slot__marks" aria-hidden="true">
    {marks.map(mark => <KeywordMark key={mark} id={mark} />)}
  </span>
}

export function FieldRow({ board, owner, text, enabled, selected, targets, attacker, hitUnits, revealedUnits, canDrag, onSlot, onHover, onHoverUnidentified, hideHealth }: {
  board: BattlePlayer['board']; owner: PlayerIndex; text: GameText
  enabled: (index: number) => boolean; selected?: number; onSlot: (index: number) => void
  revealedUnits?: ReadonlySet<number>
  targets?: ReadonlySet<number>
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

      const keywords = FIELD_KEYWORDS.filter(tag => activeTags.includes(tag))
      const marks: KeywordMarkId[] = unrevealed ? [CARD_TAG.UNIDENTIFIED, ...keywords] : keywords

      return <button type="button" key={index} className={'arena-slot' + (wholeBoard ? ' arena-slot--whole-board' : '')} aria-disabled={!available}
        data-slot={index} data-owner={owner} data-instance={unit?.instanceId}
        data-keywords={keywords.join(' ') || undefined}
        aria-description={marks.map(tag => text.keywords[tag].name).join(' · ') || undefined}
        data-drag-source={unit && canDrag?.(index) ? BATTLE_SELECTION.ATTACK : undefined}
        data-attacking={unit && unit.instanceId === attacker ? true : undefined}
        data-hit={unit && hitUnits?.has(unit.instanceId) ? true : undefined}
        data-occupied={Boolean(unit)} data-selected={unit !== null && (selected === unit.instanceId || Boolean(targets?.has(unit.instanceId)))}
        aria-pressed={unit && targets?.size ? targets.has(unit.instanceId) : undefined}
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
