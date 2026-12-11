import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'
import manifest from '../../package.json' with { type: 'json' }

test('공식 데이터 디렉터리에는 JSON 파일만 둔다', () => {
  const root = resolve(import.meta.dirname, '../../src/data')
  const files = readdirSync(root, { recursive: true, withFileTypes: true })

  assert.deepEqual(files.filter(entry => !entry.isDirectory() && !entry.name.endsWith('.json'))
    .map(entry => relative(root, resolve(entry.parentPath, entry.name))), [])
})

test('Node와 Vite 카탈로그 로더는 동일한 경로와 JSON 정의를 제공한다', async () => {
  const server = await createServer({
    configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  })

  try {
    for (const [alias, paths] of Object.entries(manifest.imports)) {
      if (!paths.default.startsWith('./src/catalog/')) continue
      const node = await import(alias)
      const browser = await server.ssrLoadModule(paths.default.slice(1))

      for (const [name, definitions] of Object.entries(node)) {
        assert.ok(Object.keys(definitions).length, alias)
        assert.deepEqual(browser[name], definitions, alias + '/' + name)
      }
    }
  } finally {
    await server.close()
  }
})
