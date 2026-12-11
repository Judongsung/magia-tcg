import { readJsonFiles } from '../catalog/readJsonFiles.node.ts'

export const localeFiles = readJsonFiles<unknown>(import.meta.dirname, '{*/*.json,*/cards/*.json}')
