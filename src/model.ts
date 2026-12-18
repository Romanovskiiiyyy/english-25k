import Dexie, { type EntityTable, type Table } from 'dexie'
import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs'

export const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type Level = typeof levels[number]
export const unconfirmedLevel = 'unconfirmed'
export const unconfirmedLabel = 'Без підтвердженого рівня'
export const wordLevels = [...levels, unconfirmedLevel] as const
export type WordLevel = typeof wordLevels[number]
export type Direction = 'en-uk' | 'uk-en'
export type StudyDirection = Direction | 'mixed'
export const modeLabels = {
  all: 'Усі доступні', review: 'До повторення', new: 'Нові слова', unknown: 'Незнайомі',
  practiced: 'Раніше вивчені', favorite: 'Обране', assessment: 'Відбір знайомих',
} as const
export type Mode = keyof typeof modeLabels
export interface Sense { pos: string; translations: string[] }
export interface Word {
  id: string; word: string; ipa: string; level: WordLevel; estimated: boolean;
  senses: Sense[]; frequency: number; rank: number; source: string;
  ipaEstimated?: boolean;
  primaryUncertain?: boolean;
  retired?: boolean;
  example?: { en: string; uk: string; credit: string };
}
export interface ReviewSchedule { due: number; streak: number; primed: boolean }
export interface Review {
  id: string; cards: Partial<Record<Direction, Card>>; answers?: Partial<Record<Direction, History['answer']>>;
  schedule?: ReviewSchedule;
}
export interface History {
  id: string; wordId: string; at: number; direction: Direction;
  answer: 'good' | 'again'; assessment: boolean; mastered: boolean;
}
export interface Custom {
  id: string; favorite?: boolean; note?: string; word?: Word; translation?: string;
}
export interface Preferences {
  id: 'preferences'; levels: Level[]; includeUnconfirmed?: boolean; mode: Mode; order: 'frequency' | 'random';
  direction: StudyDirection; theme: 'dark' | 'light' | 'system';
}
export interface Session {
  id: 'session'; signature: string; seed: number; completed: string[];
}
export const placementWordsPerLevel = 12
export const placementSize = levels.length * placementWordsPerLevel
export interface Placement { id: 'placement'; version?: 2; wordIds: string[]; answers: boolean[] }
export interface WordView { day: string; wordId: string }
export const defaults: Preferences = {
  id: 'preferences', levels: [...levels], mode: 'new', order: 'frequency',
  direction: 'en-uk', theme: 'dark',
}

export function wordLevel(word: Word): WordLevel {
  return word.estimated && !word.id.startsWith('own:') ? unconfirmedLevel : word.level
}

export function levelLabel(level: WordLevel) {
  return level === unconfirmedLevel ? unconfirmedLabel : level
}

export function includesUnconfirmed(prefs: Preferences) {
  return prefs.includeUnconfirmed ?? levels.every(level => prefs.levels.includes(level))
}

export function matchesLevel(word: Word, prefs: Preferences) {
  const level = wordLevel(word)
  return level === unconfirmedLevel ? includesUnconfirmed(prefs) : prefs.levels.includes(level)
}
export const posLabels: Record<string, string> = {
  noun: 'іменник', verb: 'дієслово', adjective: 'прикметник', adverb: 'прислівник',
  pronoun: 'займенник', preposition: 'прийменник', determiner: 'визначник',
  conjunction: 'сполучник', interjection: 'вигук', numeral: 'числівник', phrase: 'вираз',
  particle: 'частка', contraction: 'скорочення', article: 'артикль', other: 'інше',
}
export const statusLabels = {
  new: 'Нове', unknown: 'Незнайоме', learning: 'Вивчається', due: 'До повторення', mastered: 'Засвоєне',
} as const
export type Status = keyof typeof statusLabels

class EnglishDatabase extends Dexie {
  reviews!: EntityTable<Review, 'id'>
  history!: EntityTable<History, 'id'>
  custom!: EntityTable<Custom, 'id'>
  preferences!: EntityTable<Preferences, 'id'>
  sessions!: EntityTable<Session, 'id'>
  placement!: EntityTable<Placement, 'id'>
  wordViews!: Table<WordView, [string, string]>
  constructor() {
    super('english-25k')
    this.version(1).stores({
      reviews: 'id', history: 'id, wordId, at', custom: 'id', preferences: 'id', sessions: 'id',
    })
    this.version(2).stores({ placement: 'id' })
    this.version(3).stores({ wordViews: '[day+wordId], day' })
  }
}
export const db = new EnglishDatabase()
const scheduler = fsrs({ enable_fuzz: false })
export const uniqueId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(36)).join('-')
const day = 24 * 60 * 60 * 1000
const learningIntervals = [1, 3, 7, 14, 30]
export const repetitionsToMaster = learningIntervals.length
const retryInterval = 10 * 60 * 1000

function latestReview(review?: Review) {
  if (!review) return undefined
  const english = review.cards['en-uk']
  const ukrainian = review.cards['uk-en']
  const direction = ukrainian && (
    !english || (ukrainian.last_review?.getTime() ?? 0) > (english.last_review?.getTime() ?? 0)
  ) ? 'uk-en' : 'en-uk'
  const card = review.cards[direction]
  return card && { card, answer: review.answers?.[direction] }
}

export function reviewSchedule(review?: Review): ReviewSchedule | undefined {
  if (review?.schedule) return review.schedule
  const latest = latestReview(review)
  return latest && { due: latest.card.due.getTime(), streak: 0, primed: latest.answer !== 'again' }
}

export const isMastered = (review?: Review) => (reviewSchedule(review)?.streak ?? 0) >= repetitionsToMaster

export function status(review?: Review, now = Date.now()): Status {
  const schedule = reviewSchedule(review)
  if (!schedule) return 'new'
  if (!schedule.primed) return 'unknown'
  if (schedule.due <= now) return 'due'
  return isMastered(review) ? 'mastered' : 'learning'
}

export function isDue(review: Review | undefined, now: number) {
  const schedule = reviewSchedule(review)
  return schedule !== undefined && schedule.due <= now
}

export function reviewWord(previous: Review | undefined, id: string, direction: Direction,
  answer: History['answer'], now: Date): Review | undefined {
  const oldSchedule = reviewSchedule(previous)
  const time = now.getTime()
  if (oldSchedule && oldSchedule.due > time) return undefined
  const good = answer === 'good'
  const streak = good && oldSchedule?.primed ? Math.min(repetitionsToMaster, oldSchedule.streak + 1) : 0
  const initial = latestReview(previous)?.card ?? createEmptyCard<Card>(now)
  const { card } = scheduler.next(initial, now, good ? Rating.Good : Rating.Again)
  const delay = !good ? retryInterval : streak < repetitionsToMaster
    ? learningIntervals[streak] * day
    : Math.max(60 * day, card.due.getTime() - time)
  return {
    id, cards: { ...previous?.cards, [direction]: card }, answers: { ...previous?.answers, [direction]: answer },
    schedule: { due: time + delay, streak, primed: good },
  }
}

export function selectWords(words: Word[], reviews: Map<string, Review>, custom: Map<string, Custom>,
  preferences: Preferences, now: number) {
  return words.filter(word => {
    if (!matchesLevel(word, preferences)) return false
    const review = reviews.get(word.id)
    if (review && !isDue(review, now)) return false
    switch (preferences.mode) {
      case 'new':
      case 'assessment': return !word.retired && !review
      case 'unknown': return status(review, now) === 'unknown'
      case 'review': return Boolean(review)
      case 'practiced': return Boolean(review)
      case 'favorite': return Boolean(custom.get(word.id)?.favorite)
      default: return true
    }
  })
}

export function shuffle<T>(items: T[], seed: number) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const j = Math.floor(seed / 4294967296 * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export function translation(word: Word, edit?: Custom) {
  return edit?.translation || word.senses[0]?.translations.slice(0, 3).join(', ') || ''
}

export function dayKey(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

export async function makeBackup() {
  return db.transaction('r', [db.reviews, db.history, db.custom, db.preferences, db.sessions, db.placement, db.wordViews], async () =>
    JSON.stringify({
      format: 'english-25k', version: 1, exportedAt: new Date(),
      reviews: await db.reviews.toArray(), history: await db.history.toArray(),
      custom: await db.custom.toArray(), preferences: await db.preferences.toArray(),
      sessions: await db.sessions.toArray(),
      placement: await db.placement.get('placement'),
      wordViews: await db.wordViews.toArray(),
    }, null, 2))
}

function required(condition: unknown): asserts condition {
  if (!condition) throw new Error('Файл не відповідає формату резервної копії English 25K.')
}

export async function restoreBackup(contents: string) {
  const data = JSON.parse(contents)
  required(data?.format === 'english-25k' && data.version === 1)
  const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  const string = (value: unknown) => typeof value === 'string'
  const includes = (value: unknown, values: unknown[]) => values.includes(value)
  const validId = (id: unknown) => typeof id === 'string' && /^(en:|own:).+/.test(id)
  const directions = ['en-uk', 'uk-en']
  const date = (value: unknown) => string(value) && !Number.isNaN(Date.parse(value as string))
  required(['reviews', 'history', 'custom', 'preferences', 'sessions'].every(k => Array.isArray(data[k])))
  required(data.reviews.every((r: Review) => validId(r?.id) && r.cards
    && Object.keys(r.cards).length > 0 && Object.entries(r.cards).every(([dir, c]) =>
      directions.includes(dir) && c && date(c.due) && (c.last_review === undefined || date(c.last_review))
      && includes(c.state, [0, 1, 2, 3])
      && [c.stability, c.difficulty, c.elapsed_days, c.scheduled_days, c.learning_steps, c.reps, c.lapses].every(finite))
    && (r.schedule === undefined || (r.schedule && finite(r.schedule.due) &&
      Number.isInteger(r.schedule.streak) && r.schedule.streak >= 0 && r.schedule.streak <= repetitionsToMaster &&
      typeof r.schedule.primed === 'boolean' && (r.schedule.primed || r.schedule.streak === 0)))))
  required(data.history.every((h: History) => h && string(h.id) && validId(h.wordId) && finite(h.at)
    && directions.includes(h.direction) && includes(h.answer, ['again', 'good'])
    && typeof h.assessment === 'boolean' && typeof h.mastered === 'boolean'))
  required(data.custom.every((c: Custom) => c && validId(c.id)
    && (c.favorite === undefined || typeof c.favorite === 'boolean')
    && (c.note === undefined || string(c.note)) && (c.translation === undefined || string(c.translation))
    && (!c.word || (c.id.startsWith('own:') && c.word.id === c.id && string(c.word.word)
      && string(c.word.ipa) && includes(c.word.level, [...wordLevels]) && finite(c.word.rank)
      && finite(c.word.frequency) && typeof c.word.estimated === 'boolean' && string(c.word.source)
      && Array.isArray(c.word.senses) && c.word.senses.length > 0
      && c.word.senses.every(s => s && string(s.pos) && Array.isArray(s.translations)
        && s.translations.length > 0 && s.translations.every(t => string(t) && t.trim()))
      && (!c.word.example || [c.word.example.en, c.word.example.uk, c.word.example.credit].every(string))))))
  required(data.preferences.length <= 1 && data.preferences.every((p: Preferences) =>
    p && p.id === 'preferences' && Array.isArray(p.levels) && (p.levels.length > 0 || p.includeUnconfirmed === true)
    && (p.includeUnconfirmed === undefined || typeof p.includeUnconfirmed === 'boolean')
    && p.levels.every(l => includes(l, [...levels])) && Object.hasOwn(modeLabels, p.mode)
    && includes(p.order, ['frequency', 'random']) && includes(p.direction, [...directions, 'mixed'])
    && includes(p.theme, ['light', 'dark', 'system'])))
  required(data.sessions.length <= 1 && data.sessions.every((s: Session) =>
    s && s.id === 'session' && string(s.signature) && finite(s.seed)
    && Array.isArray(s.completed) && s.completed.every(validId)))
  if (data.placement !== undefined) {
    const placement = data.placement
    const count = placement?.version === 2 ? placementSize : 48
    required(placement?.id === 'placement' && (placement.version === undefined || placement.version === 2)
      && Array.isArray(placement.wordIds) && placement.wordIds.length === count
      && new Set(placement.wordIds).size === count && placement.wordIds.every(validId)
      && Array.isArray(placement.answers) && placement.answers.length <= count
      && placement.answers.every((answer: unknown) => typeof answer === 'boolean'))
  }
  const wordViews = data.wordViews ?? []
  required(Array.isArray(wordViews) && wordViews.every((view: WordView) =>
    view && /^\d{4}-\d{2}-\d{2}$/.test(view.day) && validId(view.wordId)))
  const reviews = (data.reviews as Review[]).map(review => {
    for (const card of Object.values(review.cards)) {
      card.due = new Date(card.due)
      if (card.last_review) card.last_review = new Date(card.last_review)
    }
    return review
  })
  await db.transaction('rw', [db.reviews, db.history, db.custom, db.preferences, db.sessions, db.placement, db.wordViews], async () => {
    await db.reviews.clear()
    await db.history.clear()
    await db.custom.clear()
    await db.preferences.clear()
    await db.sessions.clear()
    await db.placement.clear()
    await db.wordViews.clear()
    await db.reviews.bulkPut(reviews)
    await db.history.bulkPut(data.history)
    await db.custom.bulkPut(data.custom)
    await db.preferences.bulkPut(data.preferences)
    await db.sessions.bulkPut(data.sessions)
    if (data.placement) await db.placement.put(data.placement)
    await db.wordViews.bulkPut(wordViews)
  })
}



