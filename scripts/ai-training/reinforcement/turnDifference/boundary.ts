import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import type { BattleState } from '../../../../src/game/battle/types.ts'

// Installed only in the isolated Node collector, before any battle imports. Never
// write to the game source or attach a training listener to a serialized state.
const TURN_MODULE = new URL('../../../../src/game/battle/turn/turnEffects.ts', import.meta.url).href
const BEFORE_SWITCH = '  state.active = owner\n  state.turn++'
type Observer = (state: BattleState) => void
let observer: Observer | undefined

export function installTurnBoundary() {
  const hook = registerHooks({
    load(url, context, next) {
      const loaded = next(url, context)
      if (url !== TURN_MODULE) return loaded

      assert.equal(loaded.format, 'module-typescript')
      const raw = loaded.source
      assert.ok(raw !== undefined && raw !== null)
      const code = typeof raw === 'string' ? raw : new TextDecoder().decode(raw)
      const source = code.replaceAll('\r\n', '\n')
      assert.equal(source.split(BEFORE_SWITCH).length, 2, 'Recheck beginTurn before replaying this engine revision')
      const observe = "import { beforeSwitch } from " + JSON.stringify(import.meta.url) + "\n"
      const patched = source.replace(BEFORE_SWITCH, '  beforeSwitch(state)\n' + BEFORE_SWITCH)

      hook.deregister()
      return { ...loaded, source: observe + patched }
    },
  })
}

export function beforeSwitch(state: BattleState) {
  observer?.(state)
}

// Observe only the actual transition, never the planning previews of a teacher.
export function observeTransition<T>(capture: Observer, apply: () => T): T {
  assert.equal(observer, undefined, 'Nested turn observation')
  observer = capture
  try {
    return apply()
  } finally {
    observer = undefined
  }
}
