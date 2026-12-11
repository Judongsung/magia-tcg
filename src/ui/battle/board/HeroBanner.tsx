import { battlePowerText } from '../../../locales/battleAbility.ts'
import { BATTLE_SELECTION } from '../../../constants/battle/input.ts'
import { HIDDEN_CARD_STAT } from '../../../constants/cards/definition.ts'
import { KeywordText } from '../../shared/KeywordText.tsx'
import { findHero } from '../../../game/heroes/registry.ts'
import type { BattlePlayer, BattleState, PlayerIndex } from '../../../game/battle/types.ts'
import type { BattleDeck } from '../../../game/decks/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { DeckHeroArt } from '../../decks/portrait/DeckHeroArt.tsx'
import { deckName } from '../../decks/deckName.ts'
import { DebuffBadges } from './DebuffBadges.tsx'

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
