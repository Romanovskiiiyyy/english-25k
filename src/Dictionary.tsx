import { useMemo, useRef, useEffect, useState, type FormEvent } from 'react'
import { estimatedLevelLabel, levelLabel, levels, posLabels, status, statusLabels, translation, uniqueId, type Custom, type Level, type Review, type Word } from './model'
import { Icon, number } from './ui'

export function Dictionary({ words, custom, reviews, edit }: {
  words: Word[]; custom: Map<string, Custom>; reviews: Map<string, Review>; edit: (word: Word | null) => void;
}) {
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('')
  const [pos, setPos] = useState('')
  const [progress, setProgress] = useState('')
  const [band, setBand] = useState('')
  const [page, setPage] = useState(0)
  const normalize = (value: string) => value.toLowerCase().replaceAll('’', "'").replaceAll('\u0301', '')
  const needle = normalize(query.trim())
  const filtered = useMemo(() => words.filter(word => {
    if (level === 'estimated' ? !word.estimated : level && word.level !== level) return false
    if (pos && !word.senses.some(sense => sense.pos === pos)) return false
    if (progress && status(reviews.get(word.id)) !== progress) return false
    if (band && (band === 'top' ? word.rank > 5000 : band === 'middle' ? word.rank <= 5000 || word.rank > 15000 : word.rank <= 15000)) return false
    if (!needle) return true
    return [word.word, custom.get(word.id)?.translation ?? '', ...word.senses.flatMap(s => s.translations)]
      .some(value => normalize(value).includes(needle))
  }), [words, custom, reviews, needle, band, progress, level, pos])
  const pageSize = 50
  const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1)
  const current = Math.min(page, last)
  function change(set: (value: string) => void, value: string) { set(value); setPage(0) }
  return <>
    <div className="section-title"><h2>Словник</h2><button className="small-action" onClick={() => edit(null)}><Icon name="plus"/>Додати слово</button></div>
    <label className="search"><Icon name="search"/><input type="search" aria-label="Пошук у словнику" placeholder="Слово або переклад" value={query}
      onChange={e => change(setQuery, e.target.value)}/></label>
    <div className="dictionary-filters">
      <select aria-label="Рівень" value={level} onChange={e => change(setLevel, e.target.value)}>
        <option value="">Усі рівні</option>{levels.map(l => <option key={l}>{l}</option>)}
        <option value="estimated">Лише орієнтовні</option></select>
      <select aria-label="Частина мови" value={pos} onChange={e => change(setPos, e.target.value)}>
        <option value="">Частина мови</option>{Object.entries(posLabels).map(([p, label]) => <option key={p} value={p}>{label}</option>)}</select>
      <select aria-label="Статус" value={progress} onChange={e => change(setProgress, e.target.value)}>
        <option value="">Усі статуси</option>{Object.entries(statusLabels).map(([p, label]) => <option key={p} value={p}>{label}</option>)}</select>
      <select aria-label="Частотність" value={band} onChange={e => change(setBand, e.target.value)}>
        <option value="">Частотність</option><option value="top">Перші 5 000</option>
        <option value="middle">5 001–15 000</option><option value="rare">Після 15 000</option></select>
    </div>
    <p className="muted result-count">Знайдено {number(filtered.length)}</p>
    <ul className="word-list">{filtered.slice(current * pageSize, (current + 1) * pageSize).map(word => <li key={word.id}>
      <button onClick={() => edit(word)}><span><strong>{word.word}</strong><small>{translation(word, custom.get(word.id))}</small></span>
        <span className="level-mark" title={word.estimated ? estimatedLevelLabel : undefined}>{levelLabel(word)}</span></button></li>)}</ul>
    {!filtered.length && <p className="empty">За цими фільтрами немає слів.</p>}
    {!!last && <div className="pagination">
      <button disabled={!current} onClick={() => { setPage(current - 1); window.scrollTo(0, 0) }}>Назад</button>
      <span>{current + 1} / {last + 1}</span>
      <button disabled={current === last} onClick={() => { setPage(current + 1); window.scrollTo(0, 0) }}>Далі</button>
    </div>}
  </>
}

export function EditWord({ word, custom, save, close }: {
  word: Word | null; custom?: Custom; save: (entry: Custom) => Promise<void>; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving) return
    const fields = new FormData(e.currentTarget)
    const english = String(fields.get('word') ?? '').trim()
    const ukrainian = String(fields.get('translation') ?? '').trim()
    const note = String(fields.get('note') ?? '').trim()
    if (!english || !ukrainian) { setProblem('Введіть слово й переклад.'); return }
    setSaving(true)
    try {
      if (word) await save({
        ...custom, id: word.id, translation: ukrainian === translation(word) ? undefined : ukrainian, note,
      })
      else {
        const id = 'own:' + uniqueId()
        await save({ id, note, word: {
          id, word: english, level: fields.get('level') as Level, estimated: true, frequency: 0, rank: 25001,
          ipa: String(fields.get('ipa') ?? '').trim(), senses: [{ pos: String(fields.get('pos')), translations: [ukrainian] }], source: 'Власне слово',
        } })
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Не вдалося зберегти слово.')
    } finally { setSaving(false) }
  }
  return <dialog ref={dialog} onCancel={close} onClick={e => { if (e.currentTarget === e.target) close() }}>
    <form onSubmit={submit} className="edit-form">
      <div className="section-title"><h2>{word ? word.word : 'Додати слово'}</h2>
        <button type="button" className="icon-button" aria-label="Закрити" onClick={close}><Icon name="close"/></button></div>
      {word ? <input type="hidden" name="word" value={word.word}/> : <>
        <label>Англійське слово<input name="word" maxLength={120} required autoFocus/></label>
        <div className="form-grid"><label>Рівень<select name="level" defaultValue="B1">{levels.map(l => <option key={l}>{l}</option>)}</select></label>
          <label>Частина мови<select name="pos">{Object.entries(posLabels).map(([p, label]) => <option key={p} value={p}>{label}</option>)}</select></label></div>
        <label>IPA<input name="ipa" placeholder="/…/" maxLength={100}/></label>
      </>}
      <label>Український переклад<textarea name="translation" required maxLength={500}
        defaultValue={word ? translation(word, custom) : ''}/></label>
      <label>Примітка<textarea name="note" maxLength={3000} defaultValue={custom?.note ?? ''}/></label>
      {word && <p className="muted">{word.source} · {levelLabel(word)}{word.estimated ? ` (${estimatedLevelLabel.toLowerCase()})` : ''}</p>}
      {problem && <p role="alert">{problem}</p>}
      <button className="primary" disabled={saving}>Зберегти</button>
    </form>
  </dialog>
}
