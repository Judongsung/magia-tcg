import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { importsOf } from './imports.mjs'

const directory = resolve(import.meta.dirname, '../../src/constants')
const root = pathToFileURL(directory).href + '/'
const files = globSync('**/*.{ts,tsx,js,mjs}', { cwd: directory })

test('상수 모듈의 import와 재수출은 상수 디렉터리 안에서만 이루어진다', () => {
  for (const file of files) {
    const url = pathToFileURL(resolve(directory, file))
    for (const { source } of importsOf(resolve(directory, file))) {
      assert.ok(source.startsWith('.') && new URL(source, url).href.startsWith(root), file + ' imports ' + source)
    }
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
