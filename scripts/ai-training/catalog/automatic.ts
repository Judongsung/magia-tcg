import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import type { ActionRecord, MatchRecord } from '../../ai-simulation/matches/match.ts'
import { verified } from '../reinforcement/preference/dataset/format.ts'
import { transaction } from './database.ts'

export function automaticWriter(db: DatabaseSync) {
  const save = db.prepare('INSERT INTO automatic_steps VALUES (?,?,?,?,?) ON CONFLICT(match_id,step) DO NOTHING')
  const existing = db.prepare('SELECT owner,turn,action FROM automatic_steps WHERE match_id=? AND step=?')

  return (match: number, { step, turn, owner, action }: ActionRecord) => {
    if (save.run(match, step, turn, owner, action.type).changes) return 1
    const stored = existing.get(match, step)
    assert.ok(stored && stored.owner === owner && stored.turn === turn && stored.action === action.type,
      'Automatic step changed at match ' + match + ', step ' + step)

    return 0
  }
}

type Log = { match: MatchRecord; actions: ActionRecord[]; decisions: Pick<ActionRecord, 'step' | 'turn' | 'owner'>[] }

// v1 catalogs did not include forced actions or mulligans. This optional backfill
// requires the original files, but does not depend on the current rules or model.
export function restoreSteps(db: DatabaseSync) {
  const blocks = db.prepare(`SELECT b.*,d.folder FROM batches b JOIN datasets d ON d.id=b.dataset_id
    LEFT JOIN league_runs l ON l.dataset_id=d.id WHERE l.dataset_id IS NULL ORDER BY b.dataset_id,b.first_match`).all()
  const lookup = db.prepare(`SELECT m.id,m.state_hash FROM matches m JOIN fixtures f ON f.id=m.fixture_id
    WHERE f.dataset_id=? AND f.seed=? AND m.starter=? AND f.pair_no*2+1+m.starter=?`)
  const decisions = db.prepare('SELECT step,turn,owner FROM decisions WHERE match_id=? ORDER BY decision_no')
  const save = automaticWriter(db)

  return transaction(db, () => {
    let added = 0, games = 0
    for (const block of blocks) {
      const data = verified(String(block.folder), String(block.file), String(block.digest))
      const lines = data.toString().trimEnd().split('\n')
      assert.equal(lines.length, block.games)
      for (const [i, line] of lines.entries()) {
        const log: Log = JSON.parse(line)
        const { match, actions } = log
        assert.equal(match.matchId, Number(block.first_match) + i)
        const game = lookup.get(block.dataset_id, match.seed, match.startingPlayer, match.matchId)
        assert.ok(game && game.state_hash === match.stateHash && actions.length === match.actionCount)
        const rows = decisions.all(game.id)
        assert.equal(rows.length, log.decisions.length)
        let index = 0
        for (const [j, entry] of actions.entries()) {
          assert.ok(entry.matchId === match.matchId && entry.step === j + 1)
          if (log.decisions[index]?.step === entry.step) {
            const row = rows[index++]
            assert.ok(row.step === entry.step && row.turn === entry.turn && row.owner === entry.owner)
          } else {
            added += save(Number(game.id), entry)
          }
        }
        assert.equal(index, rows.length)
        games++
      }
    }

    return { games, added }
  })
}
