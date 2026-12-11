import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { parseSync, Visitor } from 'vite'

const directory = resolve(import.meta.dirname, '../../src/constants')
const root = pathToFileURL(directory).href + '/'
const files = globSync('**/*.{ts,tsx,js,mjs}', { cwd: directory })

test('상수 모듈의 import와 재수출은 상수 디렉터리 안에서만 이루어진다', () => {
  for (const file of files) {
    const url = pathToFileURL(resolve(directory, file))
    const { program, errors } = parseSync(file, readFileSync(url, 'utf8'))
    assert.deepEqual(errors, [], file)

    function checkSource({ source }) {
      if (!source) return
      const specifier = source.value

      assert.ok(typeof specifier === 'string' && specifier.startsWith('.') && new URL(specifier, url).href.startsWith(root),
        file + ' imports ' + (specifier ?? '<computed>'))
    }

    new Visitor({
      ImportDeclaration: checkSource, ExportNamedDeclaration: checkSource, ExportAllDeclaration: checkSource,
      ImportExpression: checkSource, TSImportType: checkSource,
    }).visit(program)
  }
})

test('상수 모듈은 함수를 공개하지 않는다', async () => {
  for (const file of files) {
    const values = await import(pathToFileURL(resolve(directory, file)).href)

    for (const [name, value] of Object.entries(values)) {
      assert.notEqual(typeof value, 'function', file + ' exports ' + name)
    }
  }
})
