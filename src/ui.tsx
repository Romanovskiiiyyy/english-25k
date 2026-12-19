import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'

const paths: Record<string, ReactNode> = {
  study: <><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 9h6m-6 4h4"/></>,
  dictionary: <path d="M12 6c-3-3-7-3-10-2v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2v15"/>,
  statistics: <path d="M4 20h16M7 16v-4m5 4V8m5 8V4"/>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="8"/></>,
  speaker: <path d="M3 9h4l5-4v14l-5-4H3zm13 0c2 2 2 4 0 6m3-9c4 4 4 8 0 12"/>,
  star: <path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  back: <path d="M9 5 3 11l6 6m-6-6h12a5 5 0 0 1 5 5v2"/>,
  skip: <path d="m5 5 10 7-10 7zM19 5v14"/>,
  rotate: <path d="M3 11a9 9 0 1 1 3 8m-3-8V5m0 6h6"/>,
  plus: <path d="M12 5v14M5 12h14"/>,
  search: <><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></>,
}
export function Icon({ name }: { name: string }) {
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

export const number = (value: number) => value.toLocaleString('uk-UA')

export function useOffline() {
  const [message, setMessage] = useState(import.meta.env.PROD ? 'Підготовка офлайн-доступу…' : 'Офлайн-доступ у зібраній версії')
  const [update, setUpdate] = useState<ServiceWorker | null>(null)
  useEffect(() => {
    if (!import.meta.env.PROD) return
    if (!('serviceWorker' in navigator)) {
      setMessage('Для офлайн-доступу відкрийте HTTPS або localhost')
      return
    }
    let reg: ServiceWorkerRegistration | undefined
    let reload = false
    let live = true
    function controllerChanged() {
      if (reload) window.location.reload()
      else if (live) {
        setMessage('Словник готовий офлайн')
        setUpdate(reg?.waiting ?? null)
      }
    }
    function watch() {
      if (!live || !reg) return
      setUpdate(reg.waiting)
      const worker = reg.installing
      worker?.addEventListener('statechange', () => {
        if (!live) return
        setUpdate(reg?.waiting ?? null)
        if (!navigator.serviceWorker.controller && worker.state === 'redundant')
          setMessage('Офлайн-копію не вдалося зберегти')
      })
    }
    navigator.serviceWorker.addEventListener('controllerchange', controllerChanged)
    navigator.serviceWorker.register('./sw.js').then(async registration => {
      if (!live) return
      reg = registration
      reg.addEventListener('updatefound', watch)
      watch()
      if (navigator.serviceWorker.controller) setMessage('Словник готовий офлайн')
      await navigator.serviceWorker.ready
      if (live) setMessage('Словник готовий офлайн')
    }).catch(() => { if (live) setMessage('Офлайн-копію не вдалося зберегти') })
    const requestUpdate = () => {
      const waiting = reg?.waiting
      if (!waiting) return
      reload = true
      waiting.postMessage('activate-update')
    }
    window.addEventListener('english-update', requestUpdate)
    return () => {
      live = false
      reg?.removeEventListener('updatefound', watch)
      navigator.serviceWorker.removeEventListener('controllerchange', controllerChanged)
      window.removeEventListener('english-update', requestUpdate)
    }
  }, [])
  return { message, update }
}
