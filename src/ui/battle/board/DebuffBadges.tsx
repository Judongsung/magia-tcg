import { STATUS } from '../../../constants/battle/mechanics.ts'
import type { StatusStore } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'

export function DebuffBadges({ statuses, text }: { statuses?: StatusStore; text: GameText }) {
  const active = Object.entries(statuses ?? {}).filter(([id, status]) => id !== STATUS.TECHNOLOGY && status.stacks > 0)

  if (!active.length) return null

  return <span className="arena-debuffs">
    {active.map(([id, status]) => <span key={id}>
      {text.keywords[id].name}
      {(id === STATUS.POISON || status.stacks > 1) && <b> ×{status.stacks}</b>}
    </span>)}
  </span>
}
