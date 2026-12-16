import react from '@vitejs/plugin-react'
import { defineConfig, normalizePath, type Plugin } from 'vite'
import { developOpponentDecks } from './scripts/development/opponentDecks.node.ts'
import { developCatalog } from './scripts/development/catalog.node.ts'
import { developAiSimulation } from './scripts/development/aiSimulation.node.ts'
import { developStartingDecks } from './scripts/development/startingDecks.node.ts'
import { developHumanBattles } from './scripts/development/humanBattles.node.ts'

const BUILD_TIME_ZONE = 'Asia/Seoul'
const OFFLINE_AI_PATHS = [
  '/scripts/ai-training/', '/src/game/ai/learning/', '/src/constants/ai/learning.ts',
  '/temp/ai-training/', '/temp/ai-training-runs/', '/temp/ai-models/', '/temp/ai-policy/', '/temp/ai-model-comparisons/',
]

const EXCLUDE_AI_TRAINING: Plugin = {
  name: 'exclude-ai-training',
  apply: 'build',
  enforce: 'pre',
  load(id) {
    const path = normalizePath(id)

    if (OFFLINE_AI_PATHS.some(segment => path.includes(segment))) {
      this.error('Offline AI training files cannot be bundled: ' + id)
    }
  },
}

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
  plugins: [react(), EXCLUDE_AI_TRAINING, developOpponentDecks(), developStartingDecks(), developCatalog(), developAiSimulation(),
    developHumanBattles()],
})
