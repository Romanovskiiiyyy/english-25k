import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { dayKey, estimatedLevelLabel, levelLabel, posLabels, repetitionsToMaster, type Custom, type Direction, type History, type Word } from './model'
import { Icon } from './ui'

export function StudyCard({ word, edit, direction, repetition, mastered, onView, toggleFavorite, answer, speak }: {
  word: Word; edit?: Custom; direction: Direction; toggleFavorite: () => void;
  repetition?: number; mastered?: boolean;
  onView: (wordId: string) => void;
  answer: (answer: History['answer']) => void; speak: (word: string) => void;
}) {
  const [flipped, setFlipped] = useState(false)
  const [drag, setDrag] = useState(0)
  const gesture = useRef<{ x: number; y: number; id: number } | null>(null)
  const lastSwipe = useRef(0)
  const card = useRef<HTMLElement>(null)
  const english = flipped ? direction === 'uk-en' : direction === 'en-uk'
  const [primary, ...otherSenses] = word.senses
  const mainTranslation = edit?.translation || primary.translations[0]
  const alternatives = edit?.translation ? primary.translations : primary.translations.slice(1)

  useEffect(() => {
    if (!card.current) return
    let visible = false
    let recordedDay = ''
    function recordVisible() {
      if (!visible || document.visibilityState !== 'visible') return
      const today = dayKey(new Date())
      if (recordedDay !== today) {
        recordedDay = today
        onView(word.id)
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= 0.25
      recordVisible()
    }, { threshold: 0.25 })
    observer.observe(card.current)
    document.addEventListener('visibilitychange', recordVisible)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', recordVisible)
    }
  }, [onView, word.id])

  function pointerDown(e: PointerEvent<HTMLElement>) {
    if ((e.target as HTMLElement).closest('button,details') || e.button !== 0) return
    gesture.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function pointerMove(e: PointerEvent<HTMLElement>) {
    if (gesture.current?.id !== e.pointerId) return
    const dx = e.clientX - gesture.current.x
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(e.clientY - gesture.current.y)) setDrag(dx)
  }
  function pointerUp(e: PointerEvent<HTMLElement>) {
    if (gesture.current?.id !== e.pointerId) return
    const dx = e.clientX - gesture.current.x
    const dy = e.clientY - gesture.current.y
    gesture.current = null
    setDrag(0)
    if (Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      lastSwipe.current = Date.now()
      answer(dx > 0 ? 'good' : 'again')
    }
  }
  function flip() {
    if (Date.now() - lastSwipe.current > 350) setFlipped(previous => !previous)
  }

  return <article ref={card} className={['flashcard', drag > 45 ? 'positive' : drag < -45 ? 'negative' : ''].join(' ')}
    style={drag ? { transform: 'translateX(' + Math.max(-85, Math.min(85, drag / 2)) + 'px) rotate(' + drag / 25 + 'deg)' } : undefined}
    aria-label="Картка слова" onPointerDown={pointerDown} onPointerMove={pointerMove}
    onPointerUp={pointerUp} onPointerCancel={() => { gesture.current = null; setDrag(0) }} onClick={flip}>
    <div className="card-top">
      {english ? <button className="icon-button" aria-label="Озвучити слово" onClick={e => { e.stopPropagation(); speak(word.word) }}><Icon name="speaker"/></button> : <span/>}
      <span className="card-level" title={word.estimated ? estimatedLevelLabel : undefined}>
        {english ? 'Англійська' : 'Українська'} · {levelLabel(word)}
        {mastered ? <small>Підтримувальне повторення</small> : repetition && <small>Повторення {repetition} із {repetitionsToMaster}</small>}
      </span>
      <button className={edit?.favorite ? 'icon-button saved' : 'icon-button'} aria-pressed={!!edit?.favorite}
        aria-label={edit?.favorite ? 'Видалити з обраного' : 'Додати до обраного'}
        onClick={e => { e.stopPropagation(); toggleFavorite() }}><Icon name="star"/></button>
    </div>
    <div className="card-content" key={String(flipped)} aria-live="polite">
      <div className="word">{english ? word.word : mainTranslation}</div>
      {english && word.ipa && <div className="ipa" title={word.ipaEstimated ? "Автоматична транскрипція" : undefined}>{word.ipa}{word.ipaEstimated ? " ≈" : ""}</div>}
      {flipped && <>
        <div className="card-senses">
          <div>
            <span>{posLabels[primary.pos] ?? primary.pos}</span>
            {english && <p>{mainTranslation}</p>}
            {word.primaryUncertain && !edit?.translation && <small className="translation-note">Порядок значень орієнтовний</small>}
          </div>
          {(otherSenses.length > 0 || alternatives.length > 0) &&
            <details open className="other-senses" onClick={e => e.stopPropagation()}>
              <summary>Інші значення</summary>
              {alternatives.length > 0 && <p>{alternatives.join(', ')}</p>}
              {otherSenses.map(sense => <div key={sense.pos}>
                <span>{posLabels[sense.pos] ?? sense.pos}</span>
                <p>{sense.translations.join(', ')}</p>
              </div>)}
            </details>}
        </div>
        {word.example && <div className="example">
          <p>{word.example.en}</p><p>{word.example.uk}</p>
          <details onClick={e => e.stopPropagation()}><summary>Автори прикладу</summary>{word.example.credit}</details>
        </div>}
        {edit?.note && <p className="muted">{edit.note}</p>}
      </>}
    </div>
    <button className="flip-button" onClick={e => { e.stopPropagation(); flip() }}>
      <Icon name="rotate"/>{flipped ? 'До слова' : 'Показати відповідь'}
    </button>
  </article>
}

