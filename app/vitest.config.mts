import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  // Les tests qui montent une base complète (rejeu, ingestion, reprise) prennent 4 à 6 s quand tous les fichiers
  // tournent ensemble sur une machine chargée, comme dans le build Docker : 5 s par défaut ne suffit pas.
  test: { include: ['src/**/*.test.ts'], environment: 'node', testTimeout: 30_000, hookTimeout: 30_000 },
})
