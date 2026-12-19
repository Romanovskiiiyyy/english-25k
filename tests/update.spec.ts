import { test, expect } from '@playwright/test'
import { startBuildServer } from './build-server'

test('activating a new service worker preserves study progress', async ({ page }) => {
  let changed = false
  const server = await startBuildServer({
    prefix: '/english-25k/',
    transform: (path, bytes) => changed && path === 'sw.js'
      ? bytes.toString().replace(/const version = "[^"]+"/, 'const version = "updated"')
      : bytes,
  })
  try {
    const { url } = server
    await page.goto(url)
    await expect(page.getByText('Офлайн готовий', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Знаю', exact: true }).click()
    await expect(page.getByText('1 за сесію')).toBeVisible()
    await expect(page.locator('.daily-trained strong')).toHaveText('1')
    const current = await page.locator('.flashcard .word').innerText()
    await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
    const update = page.getByRole('button', { name: 'Застосувати оновлення' })
    await expect(update).toBeHidden()
    changed = true
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
    await expect(update).toBeVisible()
    await Promise.all([page.waitForEvent('load'), update.click()])
    await expect(page.locator('.flashcard .word')).toHaveText(current)
    await expect(page.getByText('1 за сесію')).toBeVisible()
    await expect(page.locator('.daily-trained strong')).toHaveText('1')
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).some(key => key.endsWith(':updated')))).toBe(true)
  } finally {
    await page.close()
    await server.close()
  }
})


test('launching from the BAT URL activates the latest local version and restores the same card', async ({ page }) => {
  let changed = false
  const server = await startBuildServer({
    transform: (path, bytes) => path === 'sw.js'
      ? (changed
        ? bytes.toString().replace(/const version = "[^"]+"/, 'const version = "launcher-update"')
        : bytes.toString().replace("return page.hostname === '127.0.0.1'", 'return false'))
      : bytes,
  })
  try {
    const { url } = server
    await page.goto(url)
    await expect(page.getByText('Офлайн готовий', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Знаю', exact: true }).click()
    await expect(page.getByText('1 за сесію')).toBeVisible()
    const current = await page.locator('.flashcard .word').innerText()
    changed = true
    await page.goto(url + '?english25k-launch=1')
    await expect(page).toHaveURL(url, { timeout: 15000 })
    await expect(page.locator('.flashcard .word')).toHaveText(current)
    await expect(page.getByText('1 за сесію')).toBeVisible()
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).some(key => key.endsWith(':launcher-update')))).toBe(true)
  } finally {
    await page.close()
    await server.close()
  }
})
