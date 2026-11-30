export const SAMPLE_SCENE = {
  BATTLE: 'battle',
  OPENING: 'opening',
  FORBIDDEN_TOME: 'forbidden-tome',
} as const

export type SampleScene = (typeof SAMPLE_SCENE)[keyof typeof SAMPLE_SCENE]
