import { useCallback, useState } from 'react'
import { ADVENTURE_STEP, REST_AFTER_VICTORIES } from '../../constants/adventure.ts'
import type { AdventureEncounter } from '../../game/adventure/encounters.ts'
import type { AdventureRewards } from '../../game/adventure/rewards.ts'
import type { AdventureDeck } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { HoverPopup } from '../shared/overlays/HoverPopup.tsx'

export function AdventureProgress({ run, encounters, text }: {
  run: AdventureRewards
  encounters: readonly { stage: AdventureEncounter['stage']; deck: AdventureDeck }[]
  text: GameText
}) {
  const [hover, setHover] = useState<{ anchor: HTMLElement; description: string } | null>(null)
  const dismiss = useCallback(() => setHover(null), [])
  const wins = run.battlesWonThisAct
  const passedRest = wins > REST_AFTER_VICTORIES
    || (wins === REST_AFTER_VICTORIES && run.step.kind === ADVENTURE_STEP.BATTLE)
  const completed = wins + Number(passedRest)
  const labels = text.adventure
  const act = labels.routeAct.replace('{act}', String(run.act))
  const battleNodes = encounters.map(({ stage, deck }) => ({
    id: stage, name: labels[stage], opponent: text.decks[deck.id]?.heroName ?? text.heroes[deck.heroId].name,
  }))
  const route = [
    ...battleNodes.slice(0, REST_AFTER_VICTORIES),
    { id: ADVENTURE_STEP.REST, name: labels.rest, opponent: undefined },
    ...battleNodes.slice(REST_AFTER_VICTORIES),
  ]

  return <div className="adventure-progress">
    <span className="adventure-progress__act">{act}</span>
    <ol className="adventure-progress__nodes" aria-label={labels.routeProgress}>
      {route.map((node, index) => {
        const passed = index < completed
        const name = node.opponent !== undefined && !passed ? labels.routeUnknownOpponent : node.opponent ?? node.name
        const description = labels.routeNode.replace('{chapter}', String(index + 1)).replace('{name}', () => name)
        const label = passed ? labels.routeNodeCompleted.replace('{node}', () => description) : description

        return <li key={node.id} data-complete={passed} aria-label={label} tabIndex={0}
          onPointerEnter={event => {
            if (event.pointerType !== 'touch') setHover({ anchor: event.currentTarget, description })
          }} onPointerLeave={dismiss}
          onFocus={event => setHover({ anchor: event.currentTarget, description })} onBlur={dismiss} />
      })}
    </ol>
    {hover && <HoverPopup anchor={hover.anchor} className="adventure-progress__tooltip" onDismiss={dismiss}>
      {hover.description}
    </HoverPopup>}
  </div>
}
