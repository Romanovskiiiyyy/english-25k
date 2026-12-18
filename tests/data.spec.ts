import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { isDue, isMastered, levels, reviewSchedule, reviewWord, status, type Word } from '../src/model'

test('25,000 unique entries, ordered frequency, Ukrainian translations, IPA and all levels', () => {
  const words: Word[] = JSON.parse(readFileSync('public/data/words.json', 'utf8'))
  expect(words).toHaveLength(25_000)
  expect(new Set(words.map(word => word.id)).size).toBe(words.length)
  expect(new Set(words.map(word => word.word.toLowerCase())).size).toBe(words.length)
  expect(new Set(words.map(word => word.level))).toEqual(new Set(levels))
  expect(words.some(word => word.estimated)).toBe(true)
  expect(words.some(word => !word.estimated)).toBe(true)
  expect(words.every((word, i) => word.rank === i + 1 && word.frequency <= (words[i - 1]?.frequency ?? Infinity)
    && word.ipa && word.senses.length && word.senses.every(s => s.translations.length
      && s.translations.every(t => /[а-щьюяєіїґ]/i.test(t))))).toBe(true)
})

test('CEFR-J adds common translations and keeps retired cards outside the active catalog', () => {
  const words: Word[] = JSON.parse(readFileSync('public/data/words.json', 'utf8'))
  const archive: Word[] = JSON.parse(readFileSync('public/data/retired-words.json', 'utf8'))
  const report = JSON.parse(readFileSync('public/data/quality.json', 'utf8'))
  const byId = new Map(words.map(word => [word.id, word]))
  for (const [headword, level, term] of [
    ['beside', 'A1', 'поруч із'], ['communicate', 'A2', 'спілкуватися'],
    ['awful', 'A2', 'жахливий'], ['accomplish', 'B1', 'виконувати'],
    ['last', 'A2', 'останній'], ['minutes', 'A1', 'хвилини'],
    ['two', 'A1', 'два'],
  ]) {
    const word = byId.get('en:' + headword)!
    expect(word.level).toBe(level)
    expect(word.estimated).toBe(false)
    expect(word.senses[0].translations[0]).toBe(term)
    expect(word.senses[0].translations.length).toBeGreaterThan(1)
  }
  expect(report.cefrJ.missingHeadwordGroups).toBe(0)
  expect(archive.length).toBeGreaterThan(0)
  expect(archive.every(word => word.retired && levels.includes(word.level) && !byId.has(word.id))).toBe(true)
})


test('five scheduled successful repetitions are required and the lock applies to both directions', () => {
  const start = new Date('2026-12-01T12:00:00Z')
  const id = 'en:apple'
  const day = 24 * 60 * 60 * 1000
  let now = start.getTime()
  let review = reviewWord(undefined, id, 'en-uk', 'good', start)!
  expect(reviewSchedule(review)).toEqual({ due: now + day, streak: 0, primed: true })
  for (const [index, days] of [1, 3, 7, 14, 30].entries()) {
    const due = now + days * day
    expect(reviewSchedule(review)?.due).toBe(due)
    expect(isMastered(review)).toBe(false)
    expect(isDue(review, due - 1)).toBe(false)
    expect(reviewWord(review, id, 'uk-en', 'good', new Date(due - 1))).toBeUndefined()
    expect(isDue(review, due)).toBe(true)
    review = reviewWord(review, id, 'uk-en', 'good', new Date(due))!
    expect(reviewSchedule(review)?.streak).toBe(index + 1)
    now = due
  }
  expect(isMastered(review)).toBe(true)
  expect(reviewSchedule(review)!.due - now).toBeGreaterThan(30 * day)

  const due = reviewSchedule(review)!.due
  const again = reviewWord(review, id, 'en-uk', 'again', new Date(due))!
  expect(reviewSchedule(again)).toEqual({ due: due + 10 * 60 * 1000, streak: 0, primed: false })
  expect(status(again, due)).toBe('unknown')
  const relearned = reviewWord(again, id, 'en-uk', 'good', new Date(reviewSchedule(again)!.due))!
  expect(reviewSchedule(relearned)?.streak).toBe(0)
})

test('old records use their most recent scheduled date and begin the new count at zero', () => {
  const start = new Date('2026-12-01T12:00:00Z')
  const old = reviewWord(undefined, 'en:apple', 'en-uk', 'good', start)!
  const legacy = { ...old, schedule: undefined }
  const due = old.cards['en-uk']!.due.getTime()
  expect(reviewSchedule(legacy)).toEqual({ due, streak: 0, primed: true })
  expect(reviewWord(legacy, legacy.id, 'uk-en', 'good', new Date(due - 1))).toBeUndefined()
  expect(reviewSchedule(reviewWord(legacy, legacy.id, 'uk-en', 'good', new Date(due)))?.streak).toBe(1)
})
