import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseSync, Visitor } from 'vite'

export function importsOf(file) {
  const { program, errors } = parseSync(file, readFileSync(file, 'utf8'))
  assert.deepEqual(errors, [], file)
  const imports = []

  function record(node, typeOnly, names = []) {
    if (!node.source) return
    const source = node.source.value
    assert.equal(typeof source, 'string', file + ' has a nonliteral module reference')
    imports.push({ source, typeOnly, names })
  }

  new Visitor({
    ImportDeclaration(node) {
      const values = node.specifiers.filter(item => item.importKind !== 'type')
      record(node, node.importKind === 'type' || (node.specifiers.length > 0 && !values.length),
        values.map(item => item.imported?.name ?? '*'))
    },
    ExportNamedDeclaration(node) {
      const values = node.specifiers.filter(item => item.exportKind !== 'type')
      record(node, node.exportKind === 'type' || (node.specifiers.length > 0 && !values.length),
        values.map(item => item.local.name))
    },
    ExportAllDeclaration: node => record(node, node.exportKind === 'type'),
    ImportExpression: node => record(node, false),
    TSImportType: node => record(node, true),
  }).visit(program)

  return imports
}
