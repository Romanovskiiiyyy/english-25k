import { useEffect, useState } from 'react'
import { Dictionary, EditWord } from './Dictionary'
import { includesEstimated, levels, modeLabels, repetitionsToMaster, reviewSchedule, type Mode, type Word } from './model'
import { PlacementTest } from './PlacementTest'
import { Settings } from './Settings'
import { Statistics } from './Statistics'
import { StudyCard } from './StudyCard'
import { Icon, number, useOffline } from './ui'
import { useStudy } from './useStudy'

type View = 'study' | 'dictionary' | 'statistics' | 'settings'
const navigation: Record<View, string> = {
  study: 'Навчання', dictionary: 'Словник', statistics: 'Статистика', settings: 'Налаштування',
}
const primaryModes = ['review', 'new', 'assessment'] as const
const secondaryModes = ['all', 'unknown', 'practiced', 'favorite'] as const
const reviewDate = (time: number) => new Date(time).toLocaleString('uk-UA', {
  day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
})

export function App() {
  const [view, setView] = useState<View>('study')
  const [checkingLevel, setCheckingLevel] = useState(false)
  const [extraModes, setExtraModes] = useState(false)
  const [editor, setEditor] = useState<{ word: Word | null } | null>(null)
  const [notice, setNotice] = useState('')
  const s = useStudy(setNotice)
  const offline = useOffline()

  useEffect(() => { document.documentElement.dataset.theme = s.prefs.theme }, [s.prefs.theme])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 4500)
    return () => window.clearTimeout(timer)
  }, [notice])

  function speak(word: string) {
    if (!('speechSynthesis' in window)) { setNotice('Озвучення недоступне в цьому браузері.'); return }
    const utterance = new SpeechSynthesisUtterance(word)
    utterance.lang = 'en-US'
    utterance.rate = 0.87
    utterance.voice = speechSynthesis.getVoices().find(voice => voice.localService && voice.lang === 'en-US') ?? null
    utterance.onerror = ({ error }) => {
      if (!['canceled', 'interrupted'].includes(error)) setNotice('Англійський голос недоступний на цьому пристрої.')
    }
    speechSynthesis.cancel()
    speechSynthesis.speak(utterance)
  }

  useEffect(() => {
    if (editor || view !== 'study' || checkingLevel) return
    function handle(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat ||
        (e.target as HTMLElement).closest('input,select,textarea,button,dialog')) return
      if (e.key === 'ArrowLeft') { e.preventDefault(); void s.finish('again') }
      if (e.key === 'ArrowRight') { e.preventDefault(); void s.finish('good') }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  })

  const { current, prefs, session } = s
  const estimatedSelected = includesEstimated(prefs)
  const schedule = current ? reviewSchedule(s.reviews.get(current.id)) : undefined
  const isSecondary = secondaryModes.some(mode => mode === prefs.mode)
  function changeMode(mode: Mode) {
    void s.changePreferences({ mode })
    setExtraModes(false)
  }
  return <div className="app">
    <header className="app-header"><div className="brand"><img src="./icon.svg" alt="" width="34" height="34"/><h1>English <span>25K</span></h1></div>
      <span className="header-status" title={offline.message}>{offline.message === 'Словник готовий офлайн'
        ? <><span className="online-dot"/>Офлайн готовий</> : <>{s.ready ? number(s.words.length) + ' слів' : 'Словник'}</>}</span>
    </header>
    <main className={view === 'study' ? 'main-content study' : 'main-content'}>
      {!s.ready ? <div className="empty" role={s.problem ? 'alert' : 'status'}>{s.problem || 'Завантаження словника…'}
        {s.problem && <button onClick={() => window.location.reload()}>Спробувати ще раз</button>}</div> : <>
        {view === 'study' && checkingLevel && <PlacementTest words={s.words}
          exit={() => setCheckingLevel(false)}
          applyLevel={async level => {
            await s.changePreferences({ mode: 'new', levels: [level], includeUnconfirmed: false })
            setCheckingLevel(false)
          }}/>}
        {view === 'study' && !checkingLevel && <>
          <div className="section-title"><h2>Навчання</h2>
            <button className="small-action" onClick={() => { setCheckingLevel(true); window.scrollTo(0, 0) }}>
              Перевірити рівень
            </button>
          </div>
          <div className="mode-buttons" role="group" aria-label="Режим навчання">
            {primaryModes.map(mode => <button key={mode} aria-pressed={mode === prefs.mode} onClick={() => changeMode(mode)}>
              {modeLabels[mode]}{mode === 'review' && <span className="queue-count">{number(s.reviewQueue.length)}</span>}
            </button>)}
          </div>
          <div className="extra-modes">
            <button className="extra-modes-toggle" aria-expanded={extraModes} aria-controls="extra-study-modes"
              onClick={() => setExtraModes(open => !open)}>
              {isSecondary ? 'Режим · ' + modeLabels[prefs.mode] : 'Інші режими'}
              <span aria-hidden="true">{extraModes ? '−' : '+'}</span>
            </button>
            <div id="extra-study-modes" className="mode-buttons secondary-modes" hidden={!extraModes}>
              {secondaryModes.map(mode => <button key={mode} aria-pressed={mode === prefs.mode} onClick={() => changeMode(mode)}>
                {modeLabels[mode]}
              </button>)}
            </div>
          </div>
          <div className="levels" role="group" aria-label="Рівні навчання">{levels.map(level =>
            <button key={level} aria-pressed={prefs.levels.includes(level)} onClick={() => {
              const chosen = prefs.levels.includes(level)
              const next = chosen ? prefs.levels.filter(l => l !== level) : levels.filter(l => l === level || prefs.levels.includes(l))
              if (next.length) void s.changePreferences({ levels: next })
              else setNotice('Виберіть щонайменше одну групу слів.')
            }}>{level}</button>)}
            <button className="estimated-filter" aria-pressed={estimatedSelected} onClick={() => {
              const selected = prefs.levels.length ? prefs.levels : [...levels]
              void s.changePreferences({ levels: selected, includeUnconfirmed: !estimatedSelected })
            }}>Включати орієнтовні рівні</button>
          </div>
          {prefs.mode === 'assessment' && <div className="assessment-help">
            <p>Відмічайте знайомі й незнайомі слова. Картки з відповіддю збережуться у прогресі, і відбір продовжиться з наступного слова.</p>
            <button onClick={() => changeMode('unknown')}>Вчити незнайомі, коли настане час</button>
          </div>}
          <div className="study-progress"><div><span>Засвоєно <strong>{number(s.mastered)}</strong> із {number(s.words.length)}</span>
            <span>{number(session.completed.length)} за сесію</span></div><progress value={s.mastered} max={Math.max(1, s.words.length)}/></div>
          <p className="daily-views">Унікальних слів сьогодні <strong>{number(s.viewedToday)}</strong></p>
          <p className="daily-views daily-trained">Опрацьовано сьогодні <strong>{number(s.trainedToday)}</strong></p>
          {current ? <>
            <StudyCard key={current.id + s.direction} word={current} edit={s.custom.get(current.id)} direction={s.direction}
              onView={s.recordView}
              repetition={schedule?.primed ? Math.min(schedule.streak + 1, repetitionsToMaster) : undefined}
              mastered={schedule?.streak === repetitionsToMaster}
              toggleFavorite={() => void s.toggleFavorite(current)} answer={answer => void s.finish(answer)} speak={speak}/>
            <div className="answer-actions">
              <button className="again" onClick={() => void s.finish('again')}><Icon name="close"/>Не знаю</button>
              <button className="good" onClick={() => void s.finish('good')}><Icon name="check"/>Знаю</button>
            </div>
          </> : <div className="empty flashcard">
            <h3>{session.completed.length ? 'Сесію завершено' : 'Немає карток у цьому режимі'}</h3>
            <p>{prefs.mode === 'review' || prefs.mode === 'unknown' || prefs.mode === 'practiced'
              ? (s.nextReview ? 'Найближче заплановане повторення — ' + reviewDate(s.nextReview)
                : 'У вибраних рівнях зараз немає доступних повторень.')
              : prefs.mode === 'assessment'
                ? 'У вибраних рівнях більше немає слів для відбору.'
                : 'Змініть рівні чи режим або почніть нову сесію.'}</p>
            {!!session.completed.length && <button className="small-action" onClick={() => void s.restart()}>Нова сесія</button>}
          </div>}
          <div className="secondary-actions">
            <button disabled={!s.undo} onClick={() => void s.undoAnswer()}><Icon name="back"/>Скасувати</button>
            <button disabled={!current} onClick={() => void s.finish()}><Icon name="skip"/>Пропустити</button>
          </div>
          {s.undo?.due && <p className="study-timing" role="status">
            Наступне повторення слова «{s.allWords.find(word => word.id === s.undo?.wordId)?.word}» {reviewDate(s.undo.due)}
          </p>}
          <details className="study-guide">
            <summary>Як вчити слова</summary>
            <ol>
              <li>Спробуйте згадати відповідь, тоді переверніть картку й оберіть «Знаю» або «Не знаю».</li>
              <li>Починайте з черги «До повторення». Картка відкриється, коли настане її час. Для засвоєння згадайте слово п’ять разів поспіль після першого вдалого пригадування.</li>
              <li>Після повторень додайте 5–10 нових слів, якщо маєте час. Для початку достатньо одного короткого сеансу на день.</li>
            </ol>
          </details>
        </>}
        {view === 'dictionary' && <Dictionary words={s.allWords} custom={s.custom} reviews={s.reviews} edit={word => setEditor({ word })}/>}
        {view === 'statistics' && <Statistics words={s.catalog} retained={s.retained}
          reviews={s.reviews} history={s.history} viewedToday={s.viewedToday} trainedToday={s.trainedToday}/>}
        {view === 'settings' && <Settings prefs={prefs} offline={offline} change={s.changePreferences}
          restart={s.restart} reload={s.reloadProgress} notify={setNotice}/>}
      </>}
    </main>
    <nav className="bottom-nav" aria-label="Основна навігація">
      {(Object.entries(navigation) as [View, string][]).map(([tab, label]) =>
        <button key={tab} aria-current={view === tab ? 'page' : undefined} onClick={() => { setView(tab); window.scrollTo(0, 0) }}>
          <Icon name={tab}/><span>{label}</span>
        </button>)}
    </nav>
    {notice && <div className="notice" role="status">{notice}</div>}
    {editor && <EditWord word={editor.word} custom={editor.word ? s.custom.get(editor.word.id) : undefined}
      save={async entry => { await s.saveCustom(entry); setEditor(null) }} close={() => setEditor(null)}/>}
  </div>
}
