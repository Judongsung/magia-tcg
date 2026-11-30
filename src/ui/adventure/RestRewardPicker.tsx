import { useState } from 'react'
import { ADVENTURE_HEALTH, ADVENTURE_REWARDS, ADVENTURE_STEP, OPENING_HAND_REWARD, REST_REWARD, REST_REWARDS } from '../../constants/adventure.ts'
import type { RestReward } from '../../game/adventure/rewards.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from '../shared/cards/CardFrame.tsx'

export function RestRewardPicker({ options, text, onConfirm }: {
  options: readonly RestReward[]; text: GameText; onConfirm: (reward: RestReward) => void
}) {
  const [selected, setSelected] = useState<RestReward | null>(null)
  const labels = text.adventure
  const removal = ADVENTURE_REWARDS[ADVENTURE_STEP.REMOVE]
  const unique = ADVENTURE_REWARDS[ADVENTURE_STEP.UNIQUE]
  const descriptions: Record<RestReward, string> = {
    [REST_REWARD.HEALTH]: labels.restRewards.health.text.replaceAll('{amount}', String(ADVENTURE_HEALTH.BONUS)),
    [REST_REWARD.OPENING_HAND]: labels.restRewards.openingHand.text.replace('{count}', String(OPENING_HAND_REWARD)),
    [REST_REWARD.CARDS]: labels.restRewards.cards.text,
    [REST_REWARD.FOREIGN]: labels.restRewards.foreign.text,
    [REST_REWARD.REMOVE]: labels.restRewards.remove.text.replace('{offer}', String(removal.OFFER))
      .replace('{picks}', String(removal.MAX_PICKS)),
    [REST_REWARD.UNIQUE]: labels.restRewards.unique.text.replace('{offer}', String(unique.OFFER))
      .replace('{picks}', String(unique.MAX_PICKS)),
  }

  return <>
    <div className="adventure-rest-rewards">
      {REST_REWARDS.map(reward => {
        const available = options.includes(reward)
        const description = !available && reward === REST_REWARD.UNIQUE
          ? labels.uniqueUnavailable.replace('{count}', String(unique.OFFER))
          : descriptions[reward]

        return <CardFrame key={reward} text={text} copy={{ name: labels.restRewards[reward].name, text: description }}
          selected={selected === reward} disabled={!available} onPick={() => setSelected(selected === reward ? null : reward)} />
      })}
    </div>
    <button type="button" className="menu-button adventure-action" disabled={selected === null}
      onClick={() => { if (selected !== null) onConfirm(selected) }}>
      {labels.confirm}
    </button>
  </>
}
