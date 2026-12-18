import { screen } from './screen.ts'

const [directory] = process.argv.slice(2)
if (!directory) throw new Error('Expected a collection directory')
await screen(directory)
