import { readJsonFiles } from '../data/readJsonFiles.node.ts'

export const localeFiles = readJsonFiles<unknown>(import.meta.dirname, '{*/*.json,*/cards/*.json}')
