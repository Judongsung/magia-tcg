import assert from 'node:assert/strict'
import { hash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Pool } from '../reinforcement/league/pool.ts'

export const POLICY_KIND = { NEURAL: 'neural', BEAM: 'beam' } as const
const SECTIONS = ['settings', 'weights'] as const
const NAMES = new Map([
  ['a65bae8844613fea45ce2d4bc9a1973e37b3be6896112c19eb16f1a27352811d', 'E12-C'],
])
type Player = Pool['entries'][number]
type Neural = Pick<Extract<Player, { policy: string }>, 'policy' | 'head'>

export function policyRegistry(db: DatabaseSync) {
  const find = db.prepare('SELECT id FROM policies WHERE fingerprint=?')
  const register = db.prepare('INSERT INTO policies(fingerprint,kind,model_hash,head_hash,search,previews) VALUES (?,?,?,?,?,?)')
  const parameter = db.prepare('INSERT INTO beam_parameters VALUES (?,?,?,?)')
  const player = db.prepare('INSERT INTO dataset_players(dataset_id,alias,policy_id,allocation,is_teacher) VALUES (?,?,?,?,?)')

  function identify(item: Player | Neural) {
    const params: [string, string, number][] = []
    if ('weights' in item) {
      assert.ok(item.search && Number.isSafeInteger(item.previews) && item.previews > 0)
      for (const section of SECTIONS) {
        const fields: Record<string, number> = item[section]
        assert.ok(fields && !Array.isArray(fields) && Object.keys(fields).length)
        for (const name of Object.keys(fields).sort()) {
          assert.ok(name && Number.isFinite(fields[name]), 'Invalid beam parameter')
          params.push([section, name, fields[name]])
        }
      }
    }
    const values = 'weights' in item
      ? [POLICY_KIND.BEAM, null, null, item.search, item.previews] as const
      : [POLICY_KIND.NEURAL, item.policy, item.head, null, null] as const
    const key = hash('sha256', JSON.stringify([values, params]))
    const existing = find.get(key)
    if (existing) return Number(existing.id)
    const id = Number(register.run(key, ...values).lastInsertRowid)
    for (const [section, name, value] of params) parameter.run(id, section, name, value)

    return id
  }

  function single(dataset: number, model: string) {
    const policy = identify({ policy: model, head: null })

    return Number(player.run(dataset, NAMES.get(model) ?? model, policy, null, 1).lastInsertRowid)
  }

  function league(dataset: number, players: Player[], teacher: string, policy: string) {
    const members = new Map<string, number>()
    const digest = /^[0-9a-f]{64}$/
    for (const p of players) {
      assert.ok(typeof p.id === 'string' && p.id && !p.id.includes('/') && !members.has(p.id), 'Invalid player alias')
      assert.ok(Number.isSafeInteger(p.weight) && p.weight > 0)
      if ('weights' in p) assert.ok(!('policy' in p || 'head' in p))
      else assert.ok(digest.test(p.policy) && (p.head === null || digest.test(p.head)), 'Invalid neural policy hash')
      const isTeacher = p.id === teacher
      if (isTeacher) assert.ok('policy' in p && p.policy === policy && p.head === null, 'Teacher mismatch')
      const id = player.run(dataset, p.id, identify(p), p.weight, Number(isTeacher)).lastInsertRowid
      members.set(p.id, Number(id))
    }
    assert.ok(members.has(teacher), 'Missing teacher')

    return (alias: string) => {
      const id = members.get(alias)
      assert.ok(id, 'Unknown league player: ' + alias)

      return id
    }
  }

  return { single, league }
}
