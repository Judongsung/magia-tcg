import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { hash } from '../planGeneration.ts'
import { pilot, replay } from './replay.ts'
import { frozenEncoder } from './score.ts'

// Pass exactly the same FP32 inputs to both implementations of the output layers.
const [root, base, run] = process.argv.slice(2)
const { games, model } = await pilot(root, base)
const encode = frozenEncoder(model)
const output = join(run, 'features.jsonl')
writeFileSync(output, '')
for (const game of games.filter(g => g.split === TRAINING_SPLIT.VALIDATION)) {
  replay(game, (state, owner, candidates, label) => {
    const features = encode(state, owner, candidates)
    const moves = candidates.map(c => c.action)
    const hand = Object.fromEntries(state.players[owner].hand.map(card => [card.instanceId, card.cardId]))
    appendFileSync(output, JSON.stringify({ id: game.record.hash, step: label[3], order: hash(JSON.stringify(moves)),
      regions: features.regions.flatMap(x => [...x]), context: [...features.context], scores: features.scores,
      actions: features.actions.map(x => [...x]), moves, hand }) + '\n')
  })
}
