import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { chooseLevelWords, hasGuessableTranslation, summarizeLevelWords } from '../src/levelCheck'
import { levels, placementSize, placementWordsPerLevel, type Word } from '../src/model'

test('placement varies across attempts, samples every level and excludes easy cognates', () => {
  const words: Word[] = JSON.parse(readFileSync('public/data/words.json', 'utf8'))
  const first = chooseLevelWords(words, 101)
  const second = chooseLevelWords(words, 405, first.map(word => word.id))
  const chronology = { ...first[0], word: 'chronology', senses: [{ pos: 'noun', translations: ['хронологія'] }] }
  expect(hasGuessableTranslation(chronology)).toBe(true)
  for (const sample of [first, second]) {
    expect(sample).toHaveLength(placementSize)
    expect(new Set(sample.map(word => word.id)).size).toBe(placementSize)
    expect(sample.every(word => !word.estimated && !hasGuessableTranslation(word))).toBe(true)
    for (const level of levels) {
      expect(sample.filter(word => word.level === level)).toHaveLength(placementWordsPerLevel)
    }
  }
  expect(second.filter(word => first.some(old => old.id === word.id))).toHaveLength(0)
  expect(summarizeLevelWords(first, first.map(word => word.level !== 'B1')).recommended).toBe('B1')
  expect(summarizeLevelWords(first, first.map(() => true)).recommended).toBeNull()
})

test('level check resumes and recommends the first weak level without adding review history', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Перевірити рівень' }).click()
  await page.getByRole('button', { name: 'Почати перевірку' }).click()
  await expect(page.getByText('Слово 1 / 72', { exact: true })).toBeVisible()
  const first = await page.locator('.placement-word').innerText()
  await expect(page.getByRole('button', { name: 'Згадав', exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Показати переклад' }).click()
  await expect(page.locator('.placement-translation')).toBeVisible()
  await page.getByRole('button', { name: 'Згадав', exact: true }).click()
  await expect(page.getByText('Слово 2 / 72', { exact: true })).toBeVisible()
  const second = await page.locator('.placement-word').innerText()
  expect(second).not.toBe(first)
  await page.reload()
  await page.getByRole('button', { name: 'Перевірити рівень' }).click()
  await expect(page.locator('.placement-word')).toHaveText(second)
  for (let i = 1; i < placementSize; i++) {
    await page.getByRole('button', { name: 'Показати переклад' }).click()
    await page.getByRole('button', { name: i < 24 ? 'Згадав' : 'Не згадав', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: 'Згадано 24 із 72 слів' })).toBeVisible()
  await page.getByRole('button', { name: 'Відкрити картки B1' }).click()
  await expect(page.getByRole('button', { name: 'Нові слова' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'B1', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'A1', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Статистика' }).click()
  await expect(page.locator('.metrics > div').filter({ hasText: 'Переглянуті' })).toHaveText('0Переглянуті')
})

test('the review shortcut shows scheduled timing after the first answer', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Знаю', exact: true }).click()
  await expect(page.getByText('1 за сесію')).toBeVisible()
  await page.getByRole('button', { name: /^До повторення/ }).click()
  await expect(page.getByRole('button', { name: /^До повторення/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Найближче заплановане повторення/)).toBeVisible()
  await page.getByText('Як вчити слова').click()
  await expect(page.getByText(/Після повторень додайте 5–10/)).toBeVisible()
})

