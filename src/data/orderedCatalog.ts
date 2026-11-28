import type { CatalogFile } from './catalogFile.ts'

const CATALOG_SORT_LOCALE = 'en'

export function orderedCatalog<T extends { id: string }>(files: Record<string, CatalogFile<T>>) {
  return Object.entries(files).sort(([pathA, a], [pathB, b]) => {
    const orderA = a.catalogOrder ?? Infinity
    const orderB = b.catalogOrder ?? Infinity

    if (orderA !== orderB) return orderA - orderB

    return pathA.localeCompare(pathB, CATALOG_SORT_LOCALE)
  }).map(([path, { catalogOrder: _order, ...definition }]) => {
    if (!definition.id || path !== `./${definition.id}.json`) {
      throw new Error(`Catalog ID must match the file path: ${path}`)
    }

    return definition
  })
}
