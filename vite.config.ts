import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { developOpponentDecks } from './scripts/development/opponentDecks.node.ts'
import { developCatalog } from './scripts/development/catalog.node.ts'
import { developAiSimulation } from './scripts/development/aiSimulation.node.ts'
import { developStartingDecks } from './scripts/development/startingDecks.node.ts'

const BUILD_TIME_ZONE = 'Asia/Seoul'
const BUILD_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUILD_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date())

// https://vite.dev/config/
export default defineConfig({
  base: './',
  build: { sourcemap: true },
  define: { 'import.meta.env.VITE_BUILD_DATE': JSON.stringify(BUILD_DATE) },
  plugins: [react(), developOpponentDecks(), developStartingDecks(), developCatalog(), developAiSimulation()],
})
