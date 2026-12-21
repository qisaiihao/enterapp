import { colorPalettes } from '@/utils/colorPalettes.js'
import { PAPER_SWATCHES } from '@/functions/boardManager/layout.mjs'

export const swatches = PAPER_SWATCHES.map(([name, index]) =>
  colorPalettes.find(palette => palette.name === name).colors[index]
)

export function paperColors(value) {
  return typeof value === 'number' ? swatches[value] : value
}

export function paperStyle(value) {
  const { backgroundColor, textColor } = paperColors(value)
  return { backgroundColor, color: textColor }
}
