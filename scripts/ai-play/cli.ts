import { createInterface } from 'node:readline'
import { playSession } from './session.ts'
import { CASE, caseSession } from './cases/session.ts'

const QUIT = 'quit'
const args = process.argv.slice(2)
const cases = args[0] === CASE
if (cases && !args[1]) throw new Error('Expected case <directory> [command]')
const run = cases ? await caseSession(args.splice(0, 2)[1]) : playSession()

if (args.length) {
  console.log(await run(args.join(' ')))
} else {
  const lines = createInterface({ input: process.stdin, terminal: false })
  console.log(cases ? 'AI Cases · next | progress | quit' : 'AI Play · help | resume | quit')
  for await (const line of lines) {
    if (!line.trim()) continue
    if (line.trim() === QUIT) break
    try {
      console.log(await run(line))
    } catch (error) {
      console.error(error instanceof Error ? error.message : error)
    }
  }
  if (process.stdin.isTTY) process.stdin.unref()
}
