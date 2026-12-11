import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function readJsonFiles<T>(directory: string, pattern: string): Record<string, T> {
  const files: Record<string, T> = {}

  for (const filename of globSync(pattern, { cwd: directory })) {
    const path = './' + filename.replaceAll('\\', '/')
    const contents = readFileSync(join(directory, filename), 'utf8')

    try {
      files[path] = JSON.parse(contents)
    } catch (cause) {
      throw new Error(`Invalid JSON in ${join(directory, filename)}`, { cause })
    }
  }

  return files
}
