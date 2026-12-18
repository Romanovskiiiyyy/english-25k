import { levels, placementWordsPerLevel, shuffle, type Level, type Word } from './model'

export const passingScore = 10
const partsOfSpeech = new Set(['noun', 'verb', 'adjective', 'adverb'])
const latin: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', є: 'ye', ж: 'zh',
  з: 'z', и: 'y', і: 'i', ї: 'yi', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'yu', я: 'ya',
}

function comparable(text: string) {
  return text.toLowerCase()
    .replace(/ch(?=r)|kh|ck|qu/g, 'k')
    .replace(/ph/g, 'f').replace(/c(?=[iey])/g, 's').replace(/c/g, 'k')
    .replace(/(.)\1+/g, '$1')
}

function sharedPrefix(a: string, b: string) {
  let length = 0
  while (length < a.length && length < b.length && a[length] === b[length]) length++
  return length
}

export function hasGuessableTranslation(word: Word) {
  const english = comparable(word.word)
  if (english.length < 4) return false
  const consonants = (text: string) => text.replace(/[aeiouy]/g, '')
  const englishRoot = consonants(english)
  return word.senses.some(sense => sense.translations.some(term =>
    (term.toLowerCase().match(/[а-щьюяєіїґ]{4,}/g) ?? []).some(token => {
      const ukrainian = comparable(Array.from(token, char => latin[char] ?? char).join(''))
      const ukrainianRoot = consonants(ukrainian)
      return sharedPrefix(english, ukrainian) >= Math.max(4, Math.ceil(0.65 * Math.min(english.length, ukrainian.length)))
        || sharedPrefix(englishRoot, ukrainianRoot) >= Math.max(4, Math.ceil(0.75 * Math.min(englishRoot.length, ukrainianRoot.length)))
    })))
}

export function chooseLevelWords(words: Word[], seed: number, previousIds: readonly string[] = []) {
  const previous = new Set(previousIds)
  const eligible = words.filter(word => !word.estimated && /^[a-z]+$/i.test(word.word)
    && word.senses.length > 0 && partsOfSpeech.has(word.senses[0].pos)
    && !hasGuessableTranslation(word))
    .sort((a, b) => a.rank - b.rank)
  return levels.flatMap((level, levelIndex) => {
    const pool = eligible.filter(word => word.level === level)
    if (pool.length < placementWordsPerLevel) return []
    // Sample from the full frequency range of the learner profile.
    const selected = Array.from({ length: placementWordsPerLevel }, (_, band) => {
      const start = Math.floor(band * pool.length / placementWordsPerLevel)
      const end = Math.floor((band + 1) * pool.length / placementWordsPerLevel)
      const group = pool.slice(start, end)
      const fresh = group.filter(word => !previous.has(word.id))
      return shuffle(fresh.length ? fresh : group, seed ^ Math.imul(0x9e3779b1, 1 + band + levelIndex * placementWordsPerLevel))[0]
    })
    return shuffle(selected, seed ^ Math.imul(0x85ebca6b, levelIndex + 1))
  })
}

export function summarizeLevelWords(words: Word[], answers: boolean[]) {
  const scores = levels.map(level => {
    const index = words.flatMap((word, i) => word.level === level ? [i] : [])
    return { level, total: index.length, known: index.filter(i => answers[i]).length }
  })
  const firstGap = scores.findIndex(score => score.known < passingScore)
  const recommended: Level | null = firstGap === -1 ? null : levels[firstGap]
  return { scores, recommended }
}
