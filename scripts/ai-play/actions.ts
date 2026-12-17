import { BATTLE_ACTION as ACTION, BATTLE_FIELD, HERO_TARGET, PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { battleActionGroups, describedBattleChoices, type BattleActionGroup } from '../../src/game/battle/actions.ts'
import { targetSelection } from '../../src/game/battle/resolution/multipleTargets.ts'
import type { BattleAction, BattleState, EffectSelections, PlayerIndex } from '../../src/game/battle/types.ts'
import { boardRef, describe, HAND, PLAYER, targetRef } from './view.ts'

const CMD = {
  PLAY: 'play', ATTACK: 'attack', PLACE: 'place', POWER: 'power', END: 'end', MULLIGAN: 'mulligan',
  CHOOSE: 'choose', DONE: 'done', CANCEL: 'cancel',
} as const

export interface Draft {
  command: string
  picked: EffectSelections
}

type Move = { group: BattleActionGroup; action: BattleAction }
type Decision = { action: BattleAction; draft?: never } | { draft: Draft | null; action?: never }

function moves(state: BattleState, viewer: PlayerIndex) {
  const map = new Map<string, Move>()
  for (const group of battleActionGroups(state, viewer)) {
    for (const action of group.actions) {
      if (action.type === ACTION.SURRENDER) continue
      let command: string
      if (action.type === ACTION.MULLIGAN) {
        const refs = action.replace.map(id => targetRef(state, id, viewer))
        command = [CMD.MULLIGAN, ...refs].join(' ')
      } else if (action.type === ACTION.ATTACK) {
        const from = boardRef(state, action.attackerId, viewer)!.slice(1)
        const to = action.target === HERO_TARGET ? HERO_TARGET : boardRef(state, action.target, viewer)!.slice(1)
        command = [CMD.ATTACK, from, to].join(' ')
      } else if (action.type === ACTION.PLACE_SUMMON) command = CMD.PLACE + ' ' + (action.slot + 1)
      else if (action.type === ACTION.POWER) command = CMD.POWER
      else if (action.type === ACTION.END_TURN) command = CMD.END
      else if (action.type === ACTION.SELECT_EFFECT) command = CMD.CHOOSE
      else {
        const slot = BATTLE_FIELD.SLOT in action ? ' ' + (action.slot + 1) : ''
        command = CMD.PLAY + ' ' + targetRef(state, action.instanceId, viewer) + slot
      }
      map.set(command.toLowerCase(), { group, action })
    }
  }

  return map
}

function selectedMove(map: Map<string, Move>, command: string) {
  const move = map.get(command)
  if (!move) throw new Error('Illegal move. Use state for legal commands.')

  return move
}

function optionsFor(state: BattleState, move: Move, picked: EffectSelections, viewer: PlayerIndex) {
  const { options, complete } = describedBattleChoices(move.group, move.action, picked)
  const multiple = options[0]?.[2]?.multiple
  const choices = multiple
    ? multiple.groups.flat().map(value => ({ key: multiple.key, value, cardId: undefined }))
    : options.map(([key, value, display]) => ({ key, value, cardId: display?.cardId }))
  const entries = choices.map(choice => {
    const ref = targetRef(state, choice.value, viewer)
    let label = choice.cardId
    for (const owner of PLAYER_INDICES) {
      const p = state.players[owner]
      const entry = p.graveyard.find(c => c.instanceId === choice.value) ?? p.exile.find(c => c.instanceId === choice.value)
      if (entry) label = describe(state, owner, entry, viewer)
    }

    return { ...choice, ref, label: [ref, label].filter(Boolean).join(' ') || 'card' }
  })

  return { complete, multiple, entries }
}

function choicePrompt(state: BattleState, map: Map<string, Move>, draft: Draft, viewer: PlayerIndex) {
  const move = selectedMove(map, draft.command)
  const { entries, multiple, complete } = optionsFor(state, move, draft.picked, viewer)
  const range = multiple ? multiple.min + '..' + multiple.max : '1'
  const skip = complete || multiple?.min === 0 ? ' or done' : ''
  const options = entries.map(({ label }, i) => (i + 1) + '=' + label)

  return 'choose ' + range + skip + ' | ' + options.join(' ')
}

export function legalCommands(state: BattleState, draft?: Draft | null, viewer: PlayerIndex = PLAYER) {
  const map = moves(state, viewer)
  if (draft || map.has(CMD.CHOOSE)) return choicePrompt(state, map, draft ?? { command: CMD.CHOOSE, picked: {} }, viewer)
  if (map.has(CMD.MULLIGAN)) return 'mulligan [H1 H2 ...] (no args keeps all)'

  const commands = new Map<string, string[]>()
  for (const key of map.keys()) {
    const split = key.lastIndexOf(' ')
    const grouped = key.split(' ').length === 3 || key.startsWith(CMD.PLACE + ' ')
    const prefix = grouped ? key.slice(0, split) : key
    const values = commands.get(prefix) ?? []
    if (grouped) values.push(key.slice(split + 1))
    commands.set(prefix, values)
  }
  const prompt = state.pendingSummon
    ? 'Place ' + state.pendingSummon.cardId + ' on ' + (state.pendingSummon.boardOwner === viewer ? 'A' : 'E') + ' | ' : ''

  return prompt + [...commands].map(([k, v]) => v.length ? k + ' ' + v.join('/') : k).join(' | ')
}

export function decide(state: BattleState, input: string, draft?: Draft | null, viewer: PlayerIndex = PLAYER): Decision {
  const map = moves(state, viewer)
  const [cmd, ...args] = input.trim().toLowerCase().split(/\s+/)
  if (cmd === CMD.CANCEL && draft) return { draft: null }
  if (cmd === CMD.MULLIGAN) args.sort((a, b) => Number(a.slice(HAND.length)) - Number(b.slice(HAND.length)))
  const choosing = cmd === CMD.CHOOSE
  if (draft && !choosing) throw new Error('Use choose or cancel.')
  const command = draft?.command ?? (choosing ? CMD.CHOOSE : [cmd, ...args].join(' '))
  const move = selectedMove(map, command)
  const picked = { ...draft?.picked }
  const { entries, multiple, complete } = optionsFor(state, move, picked, viewer)
  if (choosing) {
    const done = args.length === 1 && args[0] === CMD.DONE
    if (done && complete) return { action: complete }
    if (!args.length || (!multiple && args.length !== 1)) throw new Error('Invalid number of choices.')
    const chosen = (done ? [] : args).map(arg => {
      const item = /^\d+$/.test(arg) ? entries[Number(arg) - 1] : entries.find(e => e.ref?.toLowerCase() === arg)
      if (!item) throw new Error('Invalid choice.')

      return item
    })
    if (multiple) {
      const ids = new Set(chosen.map(item => Number(item.value)))
      const selection = targetSelection(multiple, ids)
      if (!selection.confirmed || ids.size !== chosen.length) throw new Error('Invalid selection or duplicate.')

      Object.assign(picked, selection.confirmed)
    } else {
      if (!chosen.length) throw new Error('A choice is required.')
      picked[chosen[0].key] = chosen[0].value
    }
  }

  const next = describedBattleChoices(move.group, move.action, picked)
  if (next.options.length) return { draft: { command, picked } }
  if (!next.complete) throw new Error('Incomplete action.')

  return { action: next.complete }
}
