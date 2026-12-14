import { STAT_MODIFIER_KIND as KIND } from '../../../constants/battle/values.ts'
import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { statModifierGroups } from './statModifierGroups.ts'
import './stat-modifier-notes.css'

function signed(value: number) {
  return <span data-positive={value > 0}>{value > 0 ? '+' : ''}{value}</span>
}

export function StatModifierNotes({ groups, text }: {
  groups: ReturnType<typeof statModifierGroups>
  text: GameText
}) {
  const labels = text.battle
  const durations = {
    [KIND.PERMANENT]: labels.modifierPermanent,
    [KIND.EQUIPMENT]: labels.modifierEquipped,
    [KIND.AURA]: labels.modifierAura,
    [KIND.POSITION]: labels.modifierPosition,
    [KIND.BATTLE]: labels.modifierBattle,
    [KIND.COPY]: labels.modifierAura,
  }

  return <div className="stat-modifier-notes">
    <dt>{labels.modifierHeading}</dt>
    {groups.map(({ cardId, lines }, index) => <dd key={cardId ?? index}>
      <strong>{cardId ? text.heroes[cardId]?.power.name ?? text.cards[cardId]?.name ?? labels.modifierOther : labels.modifierOther}</strong>
      {lines.map(({ kind, attack, health, remainingTurns, count }, line) => <div key={line}>
        <span>
          {kind === KIND.COPY ? <>{text.cardFrame.attack} = {attack}</>
            : attack && health ? <>{signed(attack)}/{signed(health)}</>
              : attack ? <>{text.cardFrame.attack} {signed(attack)}</> : <>{text.cardFrame.health} {signed(health)}</>}
          {count > 1 && <b> ×{count}</b>}
        </span>
        <small>{kind === KIND.TEMPORARY
          ? battleMessage(text, BATTLE_MESSAGE_KEY.MODIFIER_TURNS, { count: remainingTurns! })
          : durations[kind]}</small>
      </div>)}
    </dd>)}
  </div>
}
