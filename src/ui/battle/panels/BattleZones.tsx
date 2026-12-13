import { CARD_ZONE } from '../../../constants/cards/effects.ts'
import { DialogCloseButton } from '../../shared/overlays/DialogCloseButton.tsx'
import { useEffect, useRef } from 'react'
import type { BattlePlayer, PlayerIndex } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { DeckCardList } from '../../decks/sidebar/DeckCardList.tsx'
import { useBackdropDismiss } from '../../shared/overlays/useBackdropDismiss.ts'

const VISIBLE_ZONES = [CARD_ZONE.DECK, CARD_ZONE.GRAVEYARD, CARD_ZONE.EXILE] as const
export type ZoneSelection = { owner: PlayerIndex; zone: typeof VISIBLE_ZONES[number] }

export function ZoneButtons({ player, owner, text, open }: {
  player: BattlePlayer; owner: PlayerIndex; text: GameText; open: (zone: ZoneSelection) => void
}) {
  const side = owner === 0 ? text.battle.player : text.battle.opponent

  return <section className="arena-zones" data-side={owner} aria-label={side}>
    <h3><i className="arena-dot" />{side}</h3>
    {VISIBLE_ZONES.map(zone => <button key={zone} type="button" onClick={() => open({ owner, zone })}
      aria-label={side + ' · ' + text.battle[zone] + ' · ' + player[zone].length}>
      <i className={'pile-icon pile-icon--' + zone} aria-hidden="true" />
      <span>{text.battle[zone]}</span><b>{player[zone].length}</b>
    </button>)}
  </section>
}

export function ZoneDialog({ player, selection, text, close }: {
  player: BattlePlayer; selection: ZoneSelection; text: GameText; close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const { bindings } = useBackdropDismiss()
  const { owner, zone } = selection
  const hidden = owner === 1 && zone === CARD_ZONE.DECK
  const counts = new Map<string, number>()

  if (!hidden) {
    for (const card of player[zone]) counts.set(card.cardId, (counts.get(card.cardId) ?? 0) + 1)
  }

  useEffect(() => { ref.current?.showModal() }, [])

  return <dialog className="arena-dialog" ref={ref} onClose={close} aria-labelledby="arena-zone-title" {...bindings}>
    <header><div><small>{owner === 0 ? text.battle.player : text.battle.opponent}</small>
      <h2 id="arena-zone-title">{text.battle[zone]} <span>{player[zone].length}</span></h2></div>
      <DialogCloseButton label={text.battle.close} />
    </header>
    {hidden ? <p>{text.battle.hiddenDeck}</p> : counts.size
      ? <DeckCardList entries={Array.from(counts, ([cardId, count]) => ({ cardId, count }))} text={text} owner={owner} />
      : <p>{text.battle.emptyZone}</p>}
  </dialog>
}
