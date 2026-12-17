import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db, translation, type Custom, type Level, type Placement, type Word } from './model'
import { chooseLevelWords, passingScore, sampleSize, summarizeLevelWords } from './levelCheck'
import { Icon } from './ui'

export function PlacementTest({ words, custom, exit, applyLevel }: {
  words: Word[]; custom: Map<string, Custom>; exit: () => void; applyLevel: (level: Level) => Promise<void>;
}) {
  const [test, setTest] = useState<Placement>()
  const [loading, setLoading] = useState(true)
  const [shown, setShown] = useState(false)
  const [message, setMessage] = useState('')
  const busy = useRef(false)
  const started = useRef(false)
  const byId = useMemo(() => new Map(words.map(word => [word.id, word])), [words])
  const sample = useMemo(() => test?.wordIds.flatMap(id => {
    const found = byId.get(id)
    return found ? [found] : []
  }) ?? [], [test, byId])
  const invalid = test && sample.length !== test.wordIds.length
  const complete = Boolean(test && !invalid && test.answers.length === sample.length)
  const word = test && !invalid ? sample[test.answers.length] : undefined
  useEffect(() => {
    let live = true
    db.placement.get('placement').then(value => {
      if (live) { setTest(value); setLoading(false) }
    }).catch(() => {
      if (live) { setMessage('Не вдалося завантажити результат.'); setLoading(false) }
    })
    return () => { live = false }
  }, [])

  const persist = useCallback(async (next: Placement) => {
    if (busy.current) return
    busy.current = true
    setMessage('')
    try {
      await db.placement.put(next)
      setTest(next)
      setShown(false)
      started.current = true
    } catch { setMessage('Не вдалося зберегти відповідь. Спробуйте ще раз.') }
    finally { busy.current = false }
  }, [])

  function start() {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]
    const selected = chooseLevelWords(words, seed)
    if (selected.length !== sampleSize * 6) {
      setMessage('У словнику бракує слів із підтвердженим рівнем для цієї перевірки.')
      return
    }
    void persist({ id: 'placement', wordIds: selected.map(w => w.id), answers: [] })
  }

  const progress = test?.answers.length ?? 0
  useEffect(() => {
    if (started.current && word) document.querySelector<HTMLElement>('.placement-word')?.focus()
  }, [word])

  return <div className="placement">
    <div className="section-title"><h2>Перевірка лексики</h2>
      <button className="small-action" onClick={exit}>До навчання</button></div>
    {message && <p role="alert">{message}</p>}
    {loading ? <p role="status">Завантаження…</p> : !test || invalid ? <section className="panel">
      <h3>З якого рівня почати?</h3>
      <p>48 слів від A1 до C2, по 8 на рівень. Спробуйте згадати основне значення, відкрийте переклад і оцініть себе.</p>
      <p className="muted">Результат підкаже рівень для карток. Перевірка охоплює розпізнавання слів англійською.</p>
      <button className="primary" onClick={start}>Почати перевірку</button>
    </section> : complete ? (() => {
      const { scores, recommended } = summarizeLevelWords(sample, test.answers)
      return <>
        <section className="panel">
          <h3>Почніть із {recommended}</h3>
          <p>Згадано {test.answers.filter(Boolean).length} із {sample.length} слів. Орієнтир — перший рівень, де згадано менше ніж {passingScore} із {sampleSize}.</p>
          <button className="primary" onClick={() => void applyLevel(recommended)}>Вчити {recommended}</button>
        </section>
        <section className="panel">
          <h3>Результат за рівнями</h3>
          {scores.map(score => <div className="level-progress" key={score.level}>
            <span>{score.level}</span><progress aria-label={score.level} value={score.known} max={score.total}/>
            <small>{score.known} / {score.total}</small>
          </div>)}
        </section>
        <button className="placement-again" onClick={start}>Пройти ще раз</button>
      </>
    })() : word && <>
      <div className="study-progress"><div><span>Слово {progress + 1} / {sample.length}</span><span>{progress} перевірено</span></div>
        <progress aria-label="Прогрес перевірки" value={progress} max={sample.length}/></div>
      <article className="flashcard placement-card">
        <div className="card-content" key={word.id}>
          <div className="word placement-word" tabIndex={-1}>{word.word}</div>
          {shown && <div className="placement-translation">{translation(word, custom.get(word.id))}</div>}
          {shown && <p className="muted">Ви згадали це значення?</p>}
        </div>
        {!shown && <button className="flip-button" onClick={() => setShown(true)}>
          <Icon name="rotate"/>Показати переклад
        </button>}
      </article>
      {shown && <div className="answer-actions">
        <button className="again" onClick={() => void persist({ ...test, answers: [...test.answers, false] })}>
          <Icon name="close"/>Не згадав
        </button>
        <button className="good" onClick={() => void persist({ ...test, answers: [...test.answers, true] })}>
          <Icon name="check"/>Згадав
        </button>
      </div>}
    </>}
  </div>
}
