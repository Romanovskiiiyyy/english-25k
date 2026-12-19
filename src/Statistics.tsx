import { useState } from 'react'
import { dayKey, isDue, isMastered, levels, status, type History, type Review, type Word } from './model'
import { number } from './ui'

export function Statistics({ words, retained, reviews, history, viewedToday, trainedToday }: {
  words: Word[]; retained: Word[]; reviews: Map<string, Review>; history: History[]; viewedToday: number; trainedToday: number;
}) {
  const [chartMode, setChartMode] = useState<'activity' | 'mastery'>('activity')
  const now = Date.now()
  const recognized = [...words, ...retained].filter(word => reviews.has(word.id))
  const mastered = recognized.filter(word => isMastered(reviews.get(word.id)))
  const catalogMastered = mastered.filter(word => !word.retired)
  const unknown = recognized.filter(word => status(reviews.get(word.id), now) === 'unknown').length
  const due = recognized.filter(word => isDue(reviews.get(word.id), now)).length
  const activeDays = new Set(history.map(event => dayKey(new Date(event.at))))
  const current = new Date(now)
  if (!activeDays.has(dayKey(current))) current.setDate(current.getDate() - 1)
  let streak = 0
  while (activeDays.has(dayKey(current))) { streak++; current.setDate(current.getDate() - 1) }
  const periods = [7, 30].map(days => {
    const first = new Date(now)
    first.setHours(0, 0, 0, 0)
    first.setDate(first.getDate() - days + 1)
    return new Set(history.filter(event => event.at >= first.getTime() && event.at <= now).map(event => event.wordId)).size
  })
  const first = new Date(now)
  first.setHours(0, 0, 0, 0)
  first.setDate(first.getDate() - 29)
  const events = [...history].sort((a, b) => a.at - b.at)
  const growth = new Set<string>()
  let cursor = 0
  const points = Array.from({ length: 30 }, (_, offset) => {
    const day = new Date(first)
    day.setDate(day.getDate() + offset)
    const end = new Date(day)
    end.setDate(end.getDate() + 1)
    const practiced = new Set<string>()
    while (cursor < events.length && events[cursor].at < end.getTime() && events[cursor].at <= now) {
      const event = events[cursor++]
      if (event.at >= day.getTime()) practiced.add(event.wordId)
      if (event.mastered) growth.add(event.wordId)
      else growth.delete(event.wordId)
    }
    return chartMode === 'activity' ? practiced.size : growth.size
  })
  const max = Math.max(1, ...points)
  const chart = points.map((value, index) => (index / 29 * 320).toFixed(2) + ',' + (88 - value / max * 78).toFixed(2)).join(' ')
  return <>
    <h2>Статистика</h2>
    <p className="daily-views">Унікальних слів сьогодні <strong>{number(viewedToday)}</strong></p>
    <p className="daily-views daily-trained">Опрацьовано сьогодні <strong>{number(trainedToday)}</strong></p>
    <div className="metrics">
      {[
        ['Слів у словнику', words.length], ['У процесі вивчення', recognized.length - mastered.length], ['Засвоєні', mastered.length],
        ['Незнайомі', unknown], ['До повторення', due], ['Серія днів', streak],
      ].map(([label, value]) => <div key={label}><strong>{number(Number(value))}</strong><span>{label}</span></div>)}
    </div>
    <section className="panel"><h3>Опрацьовані слова</h3>
      <p className="muted metric-help">Кожне слово, на яке ти відповів, рахується один раз за вибраний період.</p>
      <div className="periods">
        {[...periods, new Set([...reviews.keys(), ...history.map(event => event.wordId)]).size].map((value, i) =>
          <div key={i}><strong>{number(value)}</strong><span>{['7 днів', '30 днів', 'Увесь час'][i]}</span></div>)}
      </div>
    </section>
    <section className="panel"><h3>Активність за 30 днів</h3>
      <div className="mode-buttons chart-modes" role="group" aria-label="Показник графіка">
        <button aria-pressed={chartMode === 'activity'} onClick={() => setChartMode('activity')}>Опрацьовані</button>
        <button aria-pressed={chartMode === 'mastery'} onClick={() => setChartMode('mastery')}>Засвоєні</button>
      </div>
      <svg className="chart" viewBox="0 0 320 96" role="img" aria-label={chartMode === 'activity'
        ? `Опрацьовано сьогодні ${trainedToday}, за день найбільше ${Math.max(...points)}`
        : `Засвоєно слів на початку ${points[0]}, сьогодні ${points.at(-1)}`}>
        <path d="M0 88h320M0 48h320M0 8h320" stroke="var(--border)" fill="none"/>
        {chartMode === 'activity' ? points.map((value, index) => {
          const height = 78 * value / max
          return <rect key={index} x={index * 320 / points.length + 1} y={88 - height}
            width={320 / points.length - 2} height={height} rx="2" fill="var(--accent)"/>
        }) : <>
          <polygon points={`0,88 ${chart} 320,88`} fill="var(--accent-soft)"/>
          <polyline points={chart} stroke="var(--accent)" strokeWidth="2" fill="none"/>
        </>}
      </svg><div className="chart-label"><span>30 днів тому</span><span>Сьогодні</span></div>
    </section>
    <section className="panel"><h3>Прогрес за рівнями</h3>
      <p className="muted">Засвоєно {words.length ? (catalogMastered.length / words.length * 100).toLocaleString('uk-UA', { maximumFractionDigits: 2 }) : 0}% словника</p>
      {levels.map(level => {
        const group = words.filter(word => word.level === level)
        const estimateCount = group.filter(word => word.estimated).length
        const trained = group.filter(word => reviews.has(word.id)).length
        const count = catalogMastered.filter(word => word.level === level).length
        return <div className="level-progress" key={level}>
          <span>{level}</span><progress aria-label={`Опрацьовано ${level}`} value={trained} max={Math.max(1, group.length)}/>
          <small>{number(trained)} / {number(group.length)}</small>
          <small className="level-mastered">Засвоєно {number(count)}</small>
          {!!estimateCount && <small className="level-estimates">З них орієнтовних {number(estimateCount)}</small>}
        </div>
      })}
      {!!retained.length && <p className="muted">Картки з попереднього словника {number(retained.length)}</p>}
    </section>
  </>
}
