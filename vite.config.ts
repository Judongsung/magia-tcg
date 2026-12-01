import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { developOpponentDecks } from './scripts/development/opponentDecks.node.ts'
import { developCatalog } from './scripts/development/catalog.node.ts'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  build: { sourcemap: 'inline' },
  plugins: [react(), developOpponentDecks(), developCatalog()],
})
