import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Word } from '../src/model'

test.use({ serviceWorkers: 'block' })

const data: Word[] = JSON.parse(readFileSync('public/data/words.json', 'utf8'))
const words = new Map(data.map(word => [word.word, word]))

test('frequent everyday meanings are shown before niche entries', () => {
  expect(words.get('last')?.senses[0]).toEqual({ pos: 'adjective', translations: ['останній', 'минулий'] })
  expect(words.get('last')?.example?.uk).toContain('останній')
  expect(words.get('well')?.senses[0].translations[0]).toBe('добре')
  expect(words.get('house')?.senses[0].translations[0]).toBe('будинок')
  expect(words.get('water')?.senses[0].translations[0]).toBe('вода')
  expect(words.get('course')?.senses[0].translations[0]).toBe('курс')
  expect(words.get('minutes')?.senses[0].translations).toEqual(['хвилини', 'протокол засідання'])
  expect(words.get('parents')?.senses[0].translations[0]).toBe('батьки')
  expect(words.get('film')?.senses[0].translations[0]).toBe('фільм')
  expect(words.get('blue')?.senses[0].translations[0]).toBe('синій')
  expect(words.get('use')?.ipa).toBe('/juːz/')
  expect(words.get('lead')?.ipa).toBe('/liːd/')
})

test('last teaches the common meanings and keeps shoemaking as additional context', async ({ page }) => {
  await page.route('**/data/words.json', route => route.fulfill({ json: [words.get('last')] }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Показати відповідь' }).click()
  await expect(page.locator('.flashcard .word')).toHaveText('останній')
  await expect(page.getByText('минулий', { exact: true })).toBeVisible()
  await expect(page.getByText('шевська колодка (копил)', { exact: false })).toBeVisible()
})
