import { liveQuery } from 'dexie'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dayKey, db, defaults, includesEstimated, isMastered, matchesLevel, reviewSchedule, reviewWord, selectWords, shuffle, uniqueId,
  type Custom, type Direction, type History, type Preferences, type Review, type Session, type Word } from './model'

const signature = (p: Preferences) => JSON.stringify([
  p.levels, p.mode, p.order, p.direction,
  ...(includesEstimated(p) === includesEstimated({ ...p, includeUnconfirmed: undefined }) ? [] : [p.includeUnconfirmed]),
])
function newSession(p: Preferences): Session {
  return { id: 'session', signature: signature(p), seed: crypto.getRandomValues(new Uint32Array(1))[0], completed: [] }
}

export function useStudy(notify: (value: string) => void) {
  const [words, setWords] = useState<Word[]>([])
  const [archive, setArchive] = useState<Word[]>([])
  const [reviews, setReviews] = useState(new Map<string, Review>())
  const [history, setHistory] = useState<History[]>([])
  const [custom, setCustom] = useState(new Map<string, Custom>())
  const [prefs, setPrefs] = useState(defaults)
  const [session, setSession] = useState<Session>(() => newSession(defaults))
  const [undo, setUndo] = useState<{ wordId: string; historyId?: string; previous?: Review; due?: number } | null>(null)
  const [restoredWord, setRestoredWord] = useState('')
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState('')
  const [now, setNow] = useState(Date.now)
  const busy = useRef(false)
  const today = dayKey(new Date(now))
  const [dailyViews, setDailyViews] = useState<{ day: string; ids: string[] }>()

  useEffect(() => {
    const subscription = liveQuery(() => db.wordViews.where('day').equals(today).toArray())
      .subscribe({
        next: views => setDailyViews({ day: today, ids: views.map(view => view.wordId) }),
        error: () => notify('Не вдалося прочитати лічильник переглядів.'),
      })
    return () => subscription.unsubscribe()
  }, [today, notify])

  const trainedTodayIds = useMemo(() => new Set(history.filter(event =>
    dayKey(new Date(event.at)) === today).map(event => event.wordId)), [history, today])
  const viewedToday = useMemo(() => new Set([
    ...(dailyViews?.day === today ? dailyViews.ids : []), ...trainedTodayIds,
  ]).size, [dailyViews, today, trainedTodayIds])

  const recordView = useCallback((wordId: string) => {
    const time = new Date()
    void db.wordViews.put({ day: dayKey(time), wordId })
      .catch(() => notify('Не вдалося зберегти перегляд.'))
  }, [notify])

  async function reloadProgress() {
    const [r, h, c, stored, s] = await db.transaction('r',
      [db.reviews, db.history, db.custom, db.preferences, db.sessions], () => Promise.all([
        db.reviews.toArray(), db.history.toArray(), db.custom.toArray(), db.preferences.get('preferences'), db.sessions.get('session'),
      ]))
    const p = stored ?? defaults
    setReviews(new Map(r.map(record => [record.id, record])))
    setHistory(h)
    setCustom(new Map(c.map(record => [record.id, record])))
    setPrefs(p)
    setSession(s?.signature === signature(p) ? s : newSession(p))
    setUndo(null)
    setRestoredWord('')
  }
  useEffect(() => {
    const controller = new AbortController()
    const getWords = async (file: string): Promise<Word[]> => {
      const response = await fetch('./data/' + file, { signal: controller.signal })
      if (!response.ok) throw new Error('Не вдалося завантажити словник.')
      return response.json()
    }
    Promise.all([getWords('words.json'), getWords('retired-words.json'), reloadProgress()]).then(([data, retired]) => {
      if (controller.signal.aborted) return
      setWords(data)
      setArchive(retired)
      setReady(true)
    }).catch(error => { if (!controller.signal.aborted) setProblem(String(error.message ?? error)) })
    const tick = window.setInterval(() => setNow(Date.now()), 15_000)
    const refreshTime = () => setNow(Date.now())
    window.addEventListener('focus', refreshTime)
    return () => { controller.abort(); window.clearInterval(tick); window.removeEventListener('focus', refreshTime) }
  }, [])

  const catalog = useMemo(() => [...words, ...Array.from(custom.values()).flatMap(item => item.word ? [item.word] : [])], [words, custom])
  const retained = useMemo(() => {
    const activeIds = new Set(words.map(word => word.id))
    return archive.filter(word => !activeIds.has(word.id) && (reviews.has(word.id) || custom.has(word.id)))
  }, [words, archive, reviews, custom])
  const allWords = useMemo(() => [...catalog, ...retained], [catalog, retained])
  const ordered = useMemo(() => prefs.order === 'random' ? shuffle(allWords, session.seed) : allWords,
    [allWords, prefs.order, session.seed])
  const choices = useMemo(() => selectWords(ordered, reviews, custom, prefs, now), [ordered, reviews, custom, prefs, now])
  const completed = useMemo(() => new Set(session.completed), [session.completed])
  const available = (word: Word) => !completed.has(word.id)
  const current = (restoredWord && choices.find(word => word.id === restoredWord && available(word))) || choices.find(available)
  const mastered = useMemo(() => words.reduce((count, word) => count + Number(isMastered(reviews.get(word.id))), 0), [words, reviews])
  const reviewQueue = useMemo(() => selectWords(allWords, reviews, custom, { ...prefs, mode: 'review' }, now),
    [allWords, reviews, custom, prefs, now])
  const nextReview = useMemo(() => {
    let earliest = Infinity
    for (const word of allWords) {
      if (!matchesLevel(word, prefs)) continue
      const schedule = reviewSchedule(reviews.get(word.id))
      if (prefs.mode === 'unknown' && schedule?.primed) continue
      if (schedule && schedule.due > now) earliest = Math.min(earliest, schedule.due)
    }
    return Number.isFinite(earliest) ? earliest : null
  }, [allWords, reviews, prefs, now])
  useEffect(() => {
    if (nextReview === null) return
    const delay = Math.min(2_147_483_647, Math.max(0, nextReview - Date.now()))
    const tick = window.setTimeout(() => setNow(Date.now()), delay)
    return () => window.clearTimeout(tick)
  }, [nextReview])
  const direction: Direction = prefs.direction === 'mixed'
    ? (session.completed.length % 2 ? 'uk-en' : 'en-uk')
    : prefs.direction

  async function changePreferences(part: Partial<Preferences>) {
    if (busy.current) return
    busy.current = true
    const next = { ...prefs, includeUnconfirmed: includesEstimated(prefs), ...part }
    const newRound = signature(next) !== session.signature
    const round = newRound ? newSession(next) : session
    try {
      await db.transaction('rw', [db.preferences, db.sessions], async () => {
        await db.preferences.put(next)
        if (newRound) await db.sessions.put(round)
      })
      setPrefs(next)
      if (newRound) { setSession(round); setUndo(null); setRestoredWord('') }
    } catch { notify('Не вдалося зберегти налаштування.') }
    finally { busy.current = false }
  }

  async function finish(answer?: History['answer']) {
    if (!current || busy.current) return
    busy.current = true
    const id = current.id
    const queueId = answer ? id + '|review' : id
    const next = { ...session, completed: [...session.completed, queueId] }
    try {
      const result = await db.transaction('rw', [db.reviews, db.history, db.sessions], async () => {
        const previous = await db.reviews.get(id)
        const time = new Date()
        const updated = answer ? reviewWord(previous, id, direction, answer, time) : undefined
        if (answer && !updated) return undefined
        const event: History | undefined = answer && updated ? {
          id: uniqueId(), wordId: id, at: time.getTime(), direction, answer,
          assessment: prefs.mode === 'assessment', mastered: isMastered(updated),
        } : undefined
        if (updated && event) {
          await db.reviews.put(updated)
          await db.history.add(event)
        }
        await db.sessions.put(next)
        return { previous, updated, event }
      })
      if (!result) {
        await reloadProgress()
        setNow(Date.now())
        notify('Слово вже заплановане на пізніше.')
        return
      }
      if (result.updated) setReviews(p => new Map(p).set(id, result.updated!))
      if (result.event) setHistory(p => [...p, result.event!])
      setSession(next)
      setNow(Date.now())
      setRestoredWord('')
      setUndo({ wordId: id, previous: result.previous, historyId: result.event?.id, due: result.updated?.schedule?.due })
    } catch { notify('Не вдалося зберегти відповідь.') }
    finally { busy.current = false }
  }

  async function undoAnswer() {
    if (!undo || busy.current) return
    busy.current = true
    try {
      const next = { ...session, completed: session.completed.slice(0, -1) }
      const reverted = await db.transaction('rw', [db.reviews, db.history, db.sessions], async () => {
        if (undo.historyId) {
          if ((await db.reviews.get(undo.wordId))?.schedule?.due !== undo.due) return false
          await db.history.delete(undo.historyId)
          if (undo.previous) await db.reviews.put(undo.previous)
          else await db.reviews.delete(undo.wordId)
        }
        await db.sessions.put(next)
        return true
      })
      if (!reverted) { await reloadProgress(); notify('Це слово вже оновлено в іншій вкладці.'); return }
      if (undo.historyId) {
        setHistory(p => p.filter(item => item.id !== undo.historyId))
        setReviews(p => {
          const next = new Map(p)
          if (undo.previous) next.set(undo.wordId, undo.previous)
          else next.delete(undo.wordId)
          return next
        })
      }
      setSession(next)
      setRestoredWord(undo.wordId)
      setUndo(null)
    } catch { notify('Не вдалося скасувати дію.') }
    finally { busy.current = false }
  }

  async function saveCustom(entry: Custom) {
    await db.custom.put(entry)
    setCustom(previous => new Map(previous).set(entry.id, entry))
  }
  async function toggleFavorite(word: Word) {
    try {
      const edit = await db.transaction('rw', db.custom, async () => {
        const previous = await db.custom.get(word.id)
        const next = { ...previous, id: word.id, favorite: !previous?.favorite }
        await db.custom.put(next)
        return next
      })
      setCustom(p => new Map(p).set(word.id, edit))
    } catch { notify('Не вдалося змінити обране.') }
  }
  async function restart() {
    if (busy.current) return
    busy.current = true
    try {
      const next = newSession(prefs)
      await db.sessions.put(next)
      setSession(next)
      setUndo(null)
      setRestoredWord('')
    } catch { notify('Не вдалося почати нову сесію.') }
    finally { busy.current = false }
  }

  return {
    words, catalog, allWords, retained, reviews, history, custom, prefs, session, undo, ready, problem, current, mastered, direction, reviewQueue, nextReview,
    changePreferences, finish, undoAnswer, saveCustom, toggleFavorite, restart, reloadProgress,
    viewedToday, trainedToday: trainedTodayIds.size, recordView,
  }
}

