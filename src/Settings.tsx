import { useRef } from 'react'
import { dayKey, makeBackup, restoreBackup, type Preferences } from './model'
import { useOffline } from './ui'

export function Settings({ prefs, offline, change, restart, reload, notify }: {
  prefs: Preferences; offline: ReturnType<typeof useOffline>; change: (part: Partial<Preferences>) => Promise<void>;
  restart: () => Promise<void>; reload: () => Promise<void>; notify: (value: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const confirmImport = useRef<HTMLDialogElement>(null)
  const imported = useRef<File | null>(null)
  const busy = useRef(false)
  async function exportProgress() {
    try {
      const url = URL.createObjectURL(new Blob([await makeBackup()], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'english25k-' + dayKey(new Date()) + '.json'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch { notify('Не вдалося створити резервну копію.') }
  }
  async function importProgress() {
    if (!imported.current || busy.current) return
    busy.current = true
    try {
      await restoreBackup(await imported.current.text())
      await reload()
      notify('Прогрес відновлено.')
    } catch (error) { notify(error instanceof Error ? error.message : 'Не вдалося відновити прогрес.') }
    finally { busy.current = false; imported.current = null; confirmImport.current?.close() }
  }
  return <>
    <h2>Налаштування</h2>
    <section className="panel settings-panel">
      <h3>Навчання</h3>
      <label>Напрям<select value={prefs.direction} onChange={e => void change({ direction: e.target.value as Preferences['direction'] })}>
        <option value="en-uk">Англійська → українська</option><option value="uk-en">Українська → англійська</option><option value="mixed">Змішаний</option>
      </select></label>
      <label>Порядок<select value={prefs.order} onChange={e => void change({ order: e.target.value as Preferences['order'] })}>
        <option value="frequency">За частотністю</option><option value="random">Випадковий</option>
      </select></label>
      <button onClick={() => void restart()}>Почати нову сесію</button>
    </section>
    <section className="panel settings-panel"><h3>Вигляд</h3><label>Тема<select value={prefs.theme}
      onChange={e => void change({ theme: e.target.value as Preferences['theme'] })}>
      <option value="dark">Темна</option><option value="light">Світла</option><option value="system">Системна</option>
    </select></label></section>
    <section className="panel settings-panel">
      <h3>Прогрес і резервна копія</h3>
      <p className="muted">Історія, обране та власні слова зберігаються в цьому браузері.</p>
      <div className="backup-buttons"><button onClick={() => void exportProgress()}>Експортувати JSON</button>
        <button onClick={() => fileInput.current?.click()}>Імпортувати JSON</button></div>
      <input ref={fileInput} hidden type="file" accept="application/json,.json" onChange={e => {
        imported.current = e.target.files?.[0] ?? null
        e.target.value = ''
        if (imported.current) confirmImport.current?.showModal()
      }}/>
    </section>
    <section className="panel settings-panel"><h3>Офлайн і дані</h3><p className="muted">{offline.message}</p>
      <p className="muted">На iPhone відкрийте в Safari й виберіть «На початковий екран».</p>
      {offline.update && <button onClick={() => {
        window.dispatchEvent(new Event('english-update'))
        offline.update?.postMessage('activate-update')
      }}>Застосувати оновлення</button>}
      <a href="./data/sources.html" target="_blank" rel="noreferrer">Джерела словника й ліцензії</a>
    </section>
    <dialog ref={confirmImport} className="confirm-dialog" onCancel={() => { imported.current = null }}>
      <h2>Відновити копію?</h2><p>Прогрес і налаштування на цьому пристрої буде замінено даними з файлу.</p>
      <div className="backup-buttons"><button onClick={() => { imported.current = null; confirmImport.current?.close() }}>Скасувати</button>
        <button className="primary" onClick={() => void importProgress()}>Відновити</button></div>
    </dialog>
  </>
}
