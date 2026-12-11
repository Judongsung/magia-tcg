import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import { resolve, posix } from 'node:path'
import test from 'node:test'
import manifest from '../../package.json' with { type: 'json' }
import { importsOf } from './imports.mjs'

const root = resolve(import.meta.dirname, '../..')
const modules = new Map(globSync('src/**/*.{ts,tsx,js,jsx,mjs}', { cwd: root })
  .map(path => [path.replaceAll('\\', '/'), importsOf(resolve(root, path))]))
const battle = 'src/game/battle/'
const battleCatalog = battle + 'cards/cardCatalog.ts'
const discovery = battle + 'effects/cards/discoverCard.ts'
const officialCatalog = 'src/catalog/cards/index.ts'
const registry = 'src/game/cards/registry.ts'

function resolveModule(file, source, environment) {
  if (source.startsWith('#')) {
    const loader = manifest.imports[source]?.[environment]
    assert.ok(loader, file + ' has no ' + environment + ' loader for ' + source)
    return posix.normalize(loader)
  }
  if (!source.startsWith('/') && !source.startsWith('.')) return
  const target = source.startsWith('/') ? posix.normalize(source).slice(1) : posix.join(posix.dirname(file), source)
  if (posix.extname(target)) return target

  return ['.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js', '/index.mjs']
    .map(suffix => target + suffix).find(candidate => modules.has(candidate)) ?? target
}

function moduleGraph(environment) {
  const graph = new Map()

  for (const [file, imports] of modules) {
    const edges = []
    for (const entry of imports) {
      const target = resolveModule(file, entry.source, environment)
      if (!target) continue
      if (manifest.imports[entry.source]) assert.ok(modules.has(target), 'Missing loader ' + target)
      edges.push({ ...entry, target })
    }
    graph.set(file, edges)
  }

  return graph
}

// Inspect each reachable edge once. Keep the path so a violation identifies its entry point.
function traverse(graph, roots, follow) {
  const visited = new Set()
  const path = []
  function visit(file) {
    if (visited.has(file)) return
    visited.add(file)
    path.push(file)
    for (const edge of graph.get(file) ?? []) {
      if (follow(file, edge, path)) visit(edge.target)
    }
    path.pop()
  }
  for (const root of roots) visit(root)
}

for (const [label, environment] of [['Node', 'node'], ['Vite', 'default']]) {
  const graph = moduleGraph(environment)
  const otherLoader = environment === 'node' ? '.vite.ts' : '.node.ts'
  const roots = [...graph.keys()].filter(file => !file.endsWith(otherLoader))
  const gameModules = roots.filter(file => file.startsWith('src/game/'))
  const battleModules = gameModules.filter(file => file.startsWith(battle))

  test(label + '에서 소스 모듈의 값 참조는 순환하지 않는다', () => {
    traverse(graph, roots, (_, edge, path) => {
      if (edge.typeOnly) return false
      assert.ok(!path.includes(edge.target), [...path, edge.target].join(' → '))
      return true
    })
  })

  test(label + '에서 게임은 UI에 의존하지 않고 전투 엔진은 저장소에 의존하지 않는다', () => {
    traverse(graph, gameModules, (_, edge, path) => {
      assert.ok(!edge.target.startsWith('src/ui/'), [...path, edge.target].join(' → '))
      return true
    })
    traverse(graph, battleModules, (_, edge, path) => {
      if (edge.typeOnly) return false
      assert.ok(!edge.target.startsWith('src/storage/'), [...path, edge.target].join(' → '))
      return true
    })
  })

  test(label + '에서 전투 카드 조회는 전투 카탈로그를 사용한다', () => {
    traverse(graph, battleModules, (file, edge, path) => {
      if (edge.typeOnly) return false
      if (edge.target === battleCatalog && file !== battle + 'setup/setup.ts') {
        assert.deepEqual(edge.names, ['battleCards'], '전투 초기화 이후에는 battleCards(state)를 사용한다: ' + file)
      }
      if (file === battleCatalog && [registry, officialCatalog].includes(edge.target)) return false
      if (file === discovery && edge.target === officialCatalog) {
        assert.deepEqual(edge.names, ['officialCards'], '발견 후보군에는 공식 카드 목록만 사용한다')
        return false
      }
      assert.ok(edge.target !== registry && !edge.target.startsWith('src/catalog/cards/')
        && !edge.target.startsWith('src/data/cards/'), [...path, edge.target].join(' → '))
      return true
    })
  })
}
