import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import type { BattlePlayer, BattleProject } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { useContext } from 'react'
import type { CardHoverHandler } from './cardHover.ts'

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
