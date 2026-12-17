import { expect, test } from '@playwright/test'

test('level check resumes and recommends the first weak level without adding review history', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Перевірити рівень' }).click()
  await page.getByRole('button', { name: 'Почати перевірку' }).click()
  await expect(page.getByText('Слово 1 / 48', { exact: true })).toBeVisible()
  const first = await page.locator('.placement-word').innerText()
  await expect(page.getByRole('button', { name: 'Згадав', exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Показати переклад' }).click()
  await expect(page.locator('.placement-translation')).toBeVisible()
  await page.getByRole('button', { name: 'Згадав', exact: true }).click()
  await expect(page.getByText('Слово 2 / 48', { exact: true })).toBeVisible()
  const second = await page.locator('.placement-word').innerText()
  expect(second).not.toBe(first)
  await page.reload()
  await page.getByRole('button', { name: 'Перевірити рівень' }).click()
  await expect(page.locator('.placement-word')).toHaveText(second)
  for (let i = 1; i < 48; i++) {
    await page.getByRole('button', { name: 'Показати переклад' }).click()
    await page.getByRole('button', { name: i < 16 ? 'Згадав' : 'Не згадав', exact: true }).click()
  }
  await expect(page.getByRole('heading', { name: 'Почніть із B1' })).toBeVisible()
  await expect(page.getByText(/Згадано 16 із 48 слів/)).toBeVisible()
  await page.getByRole('button', { name: 'Вчити B1' }).click()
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

