import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import type { BattleState } from '../../../game/battle/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { BATTLE_ACTION } from '../../../constants/battle/rules.ts'
import { ZoneButtons, type ZoneSelection } from './BattleZones.tsx'
import type { BattleInput } from '../input/useBattleInput.ts'

export function BattleRail({ state, text, input, setZone }: {
  state: BattleState
  text: GameText
  input: Pick<BattleInput, 'actions' | 'act'>
  setZone: (zone: ZoneSelection) => void
}) {
  const { actions, act } = input
  const end = actions.find(action => action.type === BATTLE_ACTION.END_TURN)
  const [me, enemy] = state.players

  return <aside className="arena-rail">
    <ZoneButtons owner={1} player={enemy} text={text} open={setZone} />
    <button className="arena-end" type="button" disabled={!end} onClick={() => { if (end) act(end) }}>
      {battleMessage(text, state.active === 0 ? BATTLE_MESSAGE_KEY.END_TURN : BATTLE_MESSAGE_KEY.OPPONENT_TURN_NUMBER, { turn: state.turn })} <span aria-hidden="true">›</span>
    </button>
    <ZoneButtons owner={0} player={me} text={text} open={setZone} />
  </aside>
}
