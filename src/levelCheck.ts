import { levels, shuffle, type Level, type Word } from './model'

export const sampleSize = 8
export const passingScore = 6

export function chooseLevelWords(words: Word[], seed: number) {
  return levels.flatMap((level, i) => {
    const pool = words.filter(word => word.level === level && !word.estimated
      && /^[a-z-]+$/i.test(word.word)
      && word.senses.some(sense => ['noun', 'verb', 'adjective', 'adverb'].includes(sense.pos)))
    const bandSize = 20
    return Array.from({ length: sampleSize }, (_, band) =>
      shuffle(pool.slice(band * bandSize, (band + 1) * bandSize), seed + Math.imul(31, i * sampleSize + band))[0])
      .filter((word): word is Word => Boolean(word))
  })
}

export function summarizeLevelWords(words: Word[], answers: boolean[]) {
  const scores = levels.map(level => {
    const index = words.flatMap((word, i) => word.level === level ? [i] : [])
    return { level, total: index.length, known: index.filter(i => answers[i]).length }
  })
  const firstGap = scores.findIndex(score => score.known < passingScore)
  const recommended: Level = firstGap === -1 ? 'C2' : levels[firstGap]
  return { scores, recommended }
}
