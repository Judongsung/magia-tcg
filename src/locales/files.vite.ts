export const localeFiles = import.meta.glob<unknown>(['./*/*.json', './*/cards/*.json'], {
  eager: true,
  import: 'default',
})
