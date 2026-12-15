import { CARD_TAG } from '../../../constants/cards/definition.ts'
import { DialogCloseButton } from '../../shared/overlays/DialogCloseButton.tsx'
import { UnidentifiedFace } from '../board/CardFace.tsx'
import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_FIELD } from '../../../constants/battle/rules.ts'
import { BATTLE_EVENT, LOG_SUBJECT } from '../../../constants/battle/events.ts'
import { useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { officialCardsById } from '../../../catalog/cards/index.ts'
import { HoverPopup } from '../../shared/overlays/HoverPopup.tsx'
import { useBackdropDismiss } from '../../shared/overlays/useBackdropDismiss.ts'
import { CardFrame } from '../../shared/cards/CardFrame.tsx'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { bindHoverScroll } from '../../shared/overlays/bindHoverScroll.ts'
import { DeckPortraitFace } from '../../decks/portrait/DeckPortrait.tsx'
import type { BattleLogEntry, BattleLogSubject } from '../../../game/battle/types.ts'
import type { BattleDecks } from '../../../game/decks/definition.ts'
import { battleMessage, battleResultText } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'

const HISTORY_PREFIX = 'history_'
const RECENT_ENTRY_COUNT = 3
const HISTORY_PREVIEW_EDGE_GAP = 8
const MIN_EXPANDED_PREVIEW_WIDTH = 384

interface HistoryPreviewBounds {
  left: number
  right: number
}

function expandedPreviewBounds(anchor: HTMLElement): HistoryPreviewBounds | undefined {
  const board = anchor.closest('.arena-layout')

  if (!board) return

  const boardBounds = board.getBoundingClientRect()
  const logBounds = anchor.closest('.arena-history-dialog')?.getBoundingClientRect()
  const left = boardBounds.left + HISTORY_PREVIEW_EDGE_GAP
  const right = (logBounds?.left ?? boardBounds.right) - HISTORY_PREVIEW_EDGE_GAP

  if (right - left >= MIN_EXPANDED_PREVIEW_WIDTH) return { left, right }
}

function describe(entry: BattleLogEntry, text: GameText) {
  const labels = text.battle
  const side = entry.owner === 0 ? labels.player : labels.opponent
  const hidden = entry.owner === 1 && entry.concealedCost !== undefined
  const card = hidden ? text.keywords[CARD_TAG.UNIDENTIFIED].name : BATTLE_FIELD.CARD_ID in entry ? text.cards[entry.cardId].name : ''

  if (entry.kind === BATTLE_EVENT.CREATE_IN_DECK) {
    const name = entry.targets?.length === 1 ? text.cards[entry.targets[0].id].name : labels.genericCard

    return battleMessage(text, HISTORY_PREFIX + entry.kind, { side, card: name, amount: entry.amount })
  }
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
    return { type: LOG_SUBJECT.CARD, owner: entry.owner, id: entry.cardId, concealedCost: entry.concealedCost }
  }
}

function HistorySubject({ subject, decks, text }: { subject: BattleLogSubject; decks: BattleDecks; text: GameText }) {
  const side = subject.owner === 0 ? text.battle.player : text.battle.opponent
  const battle = useContext(BattleCardViewContext)
  const hideHealth = battle?.hiddenHealthOwner === subject.owner

  return <div className="arena-history-tip__subject">
    {subject.owner === 1 && subject.concealedCost !== undefined
      ? <UnidentifiedFace cost={subject.concealedCost} text={text} />
      : subject.type === LOG_SUBJECT.CARD
      ? <CardFrame card={(battle?.cards ?? officialCardsById).get(subject.id)!} text={text} hideHealth={hideHealth} />
      : <DeckPortraitFace deck={decks[subject.owner]} text={text} />}
    <small>{side}</small>
  </div>
}

function HistoryPreview({ anchor, bounds, decks, entry, text, onDismiss }: {
  anchor: HTMLElement; decks: BattleDecks; entry: BattleLogEntry; text: GameText; onDismiss: () => void
  bounds?: HistoryPreviewBounds
}) {
  const source = sourceOf(entry)
  const targets = entry.targets ?? []
  const [target] = targets
  const multipleTargets = targets.length > 1
  const scrollRegion = useRef<HTMLDivElement>(null)
  const style = {
    '--history-tip-target-count': targets.length,
    ...(bounds && {
      '--history-tip-room': `${bounds.right - bounds.left}px`,
      left: `clamp(calc(${bounds.left}px + var(--history-tip-width) / 2), 50%, calc(${bounds.right}px - var(--history-tip-width) / 2))`,
    }),
  } as CSSProperties

  useEffect(() => {
    const content = scrollRegion.current

    if (content) return bindHoverScroll(anchor, content)
  }, [anchor, multipleTargets])

  return <HoverPopup anchor={anchor} className="card-hover-preview arena-history-tip" onDismiss={onDismiss} centered style={style}>
    <strong>{describe(entry, text)}</strong>
    {(source || target) && <div className="arena-history-tip__subjects" ref={multipleTargets ? undefined : scrollRegion}>
      {source && <section aria-label={text.battle.historySource}>
        <HistorySubject subject={source} decks={decks} text={text} />
      </section>}
      {source && target && <span className="arena-history-tip__arrow" aria-hidden="true">→</span>}
      {target && <section aria-label={text.battle.historyTarget}>
        {multipleTargets
          ? <div className="arena-history-tip__target-grid" ref={scrollRegion}>
            {targets.map((subject, index) => <HistorySubject key={index} subject={subject} decks={decks} text={text} />)}
          </div>
          : <HistorySubject subject={target} decks={decks} text={text} />}
      </section>}
    </div>}
  </HoverPopup>
}

function HistoryList({ entries, decks, text, recent }: {
  entries: BattleLogEntry[]; decks: BattleDecks; text: GameText; recent?: boolean
}) {
  const [hover, setHover] = useState<{ index: number; anchor: HTMLElement; bounds?: HistoryPreviewBounds } | null>(null)
  const dismiss = useCallback(() => setHover(null), [])
  const start = recent ? Math.max(0, entries.length - RECENT_ENTRY_COUNT) : 0
  const entry = hover && hover.index >= start ? entries[hover.index] : undefined

  function openPreview(anchor: HTMLElement, index: number, item: BattleLogEntry) {
    const bounds = (item.targets?.length ?? 0) > 1 ? expandedPreviewBounds(anchor) : undefined

    setHover({ anchor, index, bounds })
  }

  return <>
    <ol>{entries.slice(start).reverse().map((item, offset) => {
      const index = entries.length - 1 - offset

      return <li key={index} tabIndex={0}
        onPointerEnter={event => { if (event.pointerType !== 'touch') openPreview(event.currentTarget, index, item) }}
        onPointerLeave={dismiss} onFocus={event => openPreview(event.currentTarget, index, item)} onBlur={dismiss}>
        <small>{battleMessage(text, BATTLE_MESSAGE_KEY.TURN_NUMBER, { turn: item.turn })}</small>
        <span>{describe(item, text)}</span>
      </li>
    })}</ol>
    {hover && entry && <HistoryPreview anchor={hover.anchor} bounds={hover.bounds} decks={decks} entry={entry} text={text} onDismiss={dismiss} />}
  </>
}

export function BattleHistory({ decks, entries, text, dialog }: {
  decks: BattleDecks; entries: BattleLogEntry[]; text: GameText; dialog: RefObject<HTMLDialogElement | null>
}) {
  const backdrop = useBackdropDismiss()
  const labels = text.battle

  function openHistory() {
    backdrop.reset()
    dialog.current?.showModal()
  }

  return <section className="arena-history" aria-label={labels.recentHistory}
    style={{ '--recent-rows': RECENT_ENTRY_COUNT } as CSSProperties}>
    <header><h2>{labels.recentHistory}</h2>
      <button type="button" onClick={openHistory} aria-label={labels.fullHistory}>{labels.viewAll}</button>
    </header>
    <HistoryList entries={entries} decks={decks} text={text} recent />
    <dialog className="arena-dialog arena-history-dialog" ref={dialog} aria-label={labels.fullHistory} onClose={backdrop.reset} {...backdrop.bindings}>
      <header><h2>{labels.fullHistory}</h2>
        <DialogCloseButton label={labels.close} />
      </header>
      <HistoryList entries={entries} decks={decks} text={text} />
    </dialog>
  </section>
}
