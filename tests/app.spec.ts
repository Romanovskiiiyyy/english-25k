import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { defaults, reviewWord, type Word } from '../src/model'

const word = '.flashcard .word'
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator(word)).toBeVisible()
})

test('flip, answer, undo, skip and reload a session', async ({ page }) => {
  const first = await page.locator(word).innerText()
  await page.getByRole('button', { name: 'Показати відповідь' }).click()
  await expect(page.locator(word)).not.toHaveText(first)
  await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  await expect(page.locator(word)).not.toHaveText(first)
  await page.getByRole('button', { name: 'Скасувати' }).click()
  await expect(page.locator(word)).toHaveText(first)
  await page.getByRole('button', { name: 'Не знаю', exact: true }).click()
  await expect(page.getByText('1 за сесію')).toBeVisible()
  const second = await page.locator(word).innerText()
  await page.reload()
  await expect(page.locator(word)).toHaveText(second)
  await page.getByRole('button', { name: 'Пропустити' }).click()
  await expect(page.locator(word)).not.toHaveText(second)
  await page.getByRole('button', { name: 'Статистика' }).click()
  await expect(page.locator('.metrics > div').filter({ hasText: 'У процесі вивчення' })).toHaveText('1У процесі вивчення')
})

test('a pre-update backup keeps a replaced word in its review queue and preserves its note', async ({ page }) => {
  const retired: Word[] = JSON.parse(readFileSync('public/data/retired-words.json', 'utf8'))
  const { id, word: headword, level } = retired.find(word => word.estimated)!
  const time = new Date(Date.now() - 2 * 86_400_000)
  const review = reviewWord(undefined, id, 'en-uk', 'good', time)!
  const note = 'Моя нотатка до перенесеної картки'
  const backup = {
    format: 'english-25k', version: 1, reviews: [review], history: [], sessions: [],
    preferences: [defaults], custom: [{ id, note, favorite: true }],
  }
  await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
  await page.locator('input[type=file]').setInputFiles({
    name: 'previous-progress.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Відновити', exact: true }).click()
  await expect(page.getByText('Прогрес відновлено.')).toBeVisible()
  await page.getByRole('button', { name: 'Навчання', exact: true }).click()
  await page.getByRole('button', { name: /^До повторення/ }).click()
  await expect(page.locator(word)).toHaveText(headword)
  await expect(page.getByRole('button', { name: 'Видалити з обраного' })).toBeVisible()
  await page.getByRole('button', { name: 'Включати орієнтовні рівні', exact: true }).click()
  await expect(page.locator(word)).toBeHidden()
  await page.getByRole('button', { name: 'Словник', exact: true }).click()
  await page.getByRole('searchbox').fill(headword)
  const result = page.getByRole('button', { name: new RegExp(`^${headword} `) })
  await page.getByLabel('Рівень', { exact: true }).selectOption(level === 'C1' ? 'A1' : 'C1')
  await expect(result).toBeHidden()
  await page.getByLabel('Рівень', { exact: true }).selectOption(level)
  await expect(result).toContainText(`${level} ≈`)
  await page.getByLabel('Рівень', { exact: true }).selectOption('estimated')
  await result.click()
  await expect(page.getByLabel('Примітка')).toHaveValue(note)
})

test('set favorite, edit translation, add word and import exported progress', async ({ page }) => {
  const initialWord = await page.locator(word).innerText()
  await page.getByRole('button', { name: 'Додати до обраного' }).click()
  await expect(page.getByRole('button', { name: 'Видалити з обраного' })).toBeVisible()
  await page.getByRole('button', { name: 'Інші режими' }).click()
  await page.getByRole('button', { name: 'Обране', exact: true }).click()
  await expect(page.locator(word)).toHaveText(initialWord)
  await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  await page.getByRole('button', { name: 'Словник', exact: true }).click()
  await page.getByRole('searchbox').fill('apple')
  await page.getByRole('button', { name: /^apple яблуко/ }).click()
  await page.getByLabel('Український переклад').fill('яблуко, плід')
  await page.getByLabel('Примітка').fill('Улюблений фрукт')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('button', { name: /^apple яблуко, плід/ })).toBeVisible()
  await page.getByRole('button', { name: 'Додати слово' }).click()
  await page.getByLabel('Англійське слово').fill('test orchard')
  await page.getByLabel('Український переклад').fill('тестовий сад')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByRole('searchbox').fill('тестовий сад')
  await expect(page.getByRole('button', { name: /test orchard/ })).toBeVisible()
  await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
  const completed = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Експортувати JSON' }).click()
  const downloaded = await completed
  const backup = await downloaded.path()
  expect(backup).toBeTruthy()
  await page.locator('input[type=file]').setInputFiles(backup!)
  await page.getByRole('button', { name: 'Відновити', exact: true }).click()
  await expect(page.getByText('Прогрес відновлено.')).toBeVisible()
  await page.getByRole('button', { name: 'Словник', exact: true }).click()
  await page.getByRole('searchbox').fill('тестовий сад')
  await expect(page.getByRole('button', { name: /test orchard/ })).toBeVisible()
})

test('left and right swipes save results without horizontal overflow', async ({ page, context }, info) => {
  const touch = info.project.name === 'mobile'
  const cdp = touch ? await context.newCDPSession(page) : undefined
  async function swipe(dx: number) {
    const card = await page.locator('.flashcard').boundingBox()
    const y = card!.y + card!.height / 2
    const x = card!.x + card!.width / 2 - dx / 2
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      for (let n = 1; n <= 5; n++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * n / 5, y }] })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx, y, { steps: 5 })
      await page.mouse.up()
    }
  }
  const first = await page.locator(word).innerText()
  await swipe(-118)
  await expect(page.locator(word)).not.toHaveText(first)
  await expect(page.getByText('1 за сесію')).toBeVisible()
  await swipe(118)
  await expect(page.getByText('2 за сесію')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('offline reload keeps the dictionary, session and settings', async ({ page, context }) => {
  await expect(page.getByText('Офлайн готовий', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  await expect(page.getByText('1 за сесію')).toBeVisible()
  const next = await page.locator(word).innerText()
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator(word)).toHaveText(next)
  await page.getByRole('button', { name: 'Словник', exact: true }).click()
  await page.getByRole('searchbox').fill('астрономія')
  await expect(page.getByRole('button', { name: /^astronomy/ })).toBeVisible()
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!
    return await (await fetch(link.href)).json()
  })
  expect(manifest.display).toBe('standalone')
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toContain('512x512')
})


test('vocabulary triage resumes after switching modes and keeps unknown words available for study', async ({ page }) => {
  const first = await page.locator(word).innerText()
  await page.getByRole('button', { name: 'Відбір знайомих' }).click()
  await expect(page.locator(word)).toHaveText(first)
  await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  await expect(page.locator(word)).not.toHaveText(first)
  const second = await page.locator(word).innerText()
  await page.getByRole('button', { name: 'Не знаю', exact: true }).click()
  await expect(page.getByText('2 за сесію')).toBeVisible()
  const remaining = await page.locator(word).innerText()
  await page.getByRole('button', { name: 'Вчити незнайомі, коли настане час' }).click()
  await expect(page.locator(word)).toHaveCount(0)
  await page.getByRole('button', { name: 'Режим · Незнайомі' }).click()
  await page.getByRole('button', { name: 'Усі доступні', exact: true }).click()
  await expect(page.locator(word)).toHaveText(remaining)
  expect(second).not.toBe(remaining)
  await page.getByRole('button', { name: 'Відбір знайомих' }).click()
  await expect(page.locator(word)).toHaveText(remaining)
  await page.reload()
  await expect(page.locator(word)).toHaveText(remaining)
})


test('review stays locked through mode and direction changes and returns at its due time', async ({ page }) => {
  const start = Date.parse('2026-12-01T12:00:00Z')
  const interval = 24 * 60 * 60 * 1000
  await page.clock.setFixedTime(new Date(start))
  await page.reload()
  const first = await page.locator(word).innerText()
  await page.getByRole('button', { name: 'Додати до обраного' }).click()
  await expect(page.getByRole('button', { name: 'Видалити з обраного' })).toBeVisible()
  await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  await expect(page.getByText('1 за сесію')).toBeVisible()
  await page.getByRole('button', { name: 'Інші режими' }).click()
  await page.getByRole('button', { name: 'Обране', exact: true }).click()
  await expect(page.locator(word)).toHaveCount(0)
  await page.getByRole('button', { name: 'Налаштування' }).click()
  await page.getByLabel('Напрям').selectOption('uk-en')
  await page.getByRole('button', { name: 'Навчання' }).click()
  await page.getByRole('button', { name: /^До повторення/ }).click()
  await expect(page.getByText(/Найближче заплановане повторення/)).toBeVisible()
  await page.clock.setFixedTime(new Date(start + interval - 1))
  await page.reload()
  await expect(page.getByText(/Найближче заплановане повторення/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Знаю', exact: true })).toHaveCount(0)
  await page.clock.setFixedTime(new Date(start + interval))
  await page.reload()
  await expect(page.getByText('Повторення 1 із 5')).toBeVisible()
  await page.getByRole('button', { name: 'Показати відповідь' }).click()
  await expect(page.locator(word)).toHaveText(first)
  await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  await expect(page.getByText(/Найближче заплановане повторення/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Знаю', exact: true })).toHaveCount(0)
})
