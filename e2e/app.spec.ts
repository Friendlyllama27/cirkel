import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const FIX = 'test-output/fixtures'
test.beforeAll(() => {
  if (!existsSync(`${FIX}/good.png`)) execSync(`npx tsx scripts/gen-fixtures.ts ${FIX}`, { stdio: 'inherit' })
})

async function upload(page: import('@playwright/test').Page, file: string) {
  await page.locator('input[type=file]').first().setInputFiles(`${FIX}/${file}`)
}

test('home page and navigation', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'How perfect is your circle?' })).toBeVisible()
  await expect(page.getByText('Draw it. Upload it. Discover how close to perfect you are.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Start Drawing' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Play With Friends' })).toBeVisible()
  for (const [path, heading] of [
    ['#/play', 'Play'],
    ['#/solo', 'Solo'],
    ['#/multiplayer', 'Play with friends'],
    ['#/leaderboard', 'Leaderboard'],
    ['#/stats', 'Statistics'],
  ]) {
    await page.goto('/' + path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  }
})

test('solo: analyse a photo, save it and see it in statistics and leaderboard', async ({ page }) => {
  await page.goto('/#/solo')
  await upload(page, 'good.png')
  await expect(page.getByText('Where the points went')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('RMS deviation', { exact: true })).toBeVisible()
  await expect(page.getByText('Circularity', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'How is the score calculated?' }).click()
  await expect(page.getByText('Final score')).toBeVisible()
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `test-output/solo-result-${test.info().project.name}.png`, fullPage: true })
  await page.goto('/#/stats')
  await expect(page.getByText('Improvement over time')).toBeVisible()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `test-output/stats-${test.info().project.name}.png`, fullPage: true })
  await page.goto('/#/leaderboard')
  await expect(page.locator('main li')).toHaveCount(1)
})

test('solo: tilted photo is perspective-corrected', async ({ page }) => {
  await page.goto('/#/solo')
  await upload(page, 'tilted.png')
  await expect(page.getByText('Measured after perspective correction')).toBeVisible({ timeout: 30_000 })
})

test('solo: no circle → no score, manual adjustment offered', async ({ page }) => {
  await page.goto('/#/solo')
  await upload(page, 'blank.png')
  await expect(page.getByRole('button', { name: 'Measure this circle' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Where the points went')).toHaveCount(0)
  await page.getByRole('button', { name: 'Use another photo' }).click()
  await upload(page, 'arc.png')
  await expect(page.getByRole('button', { name: 'Measure this circle' })).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: `test-output/adjust-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Measure this circle' }).click()
  await expect(page.getByRole('button', { name: 'Measure this circle' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Where the points went')).toHaveCount(0)
})

test('multiplayer: three players, ranking, rematch', async ({ page }) => {
  await page.goto('/#/multiplayer')
  await page.getByRole('button', { name: /Add player/ }).click()
  const names = ['Alice', 'Bob', 'Cleo']
  for (let i = 0; i < 3; i++) await page.getByLabel(`Player ${i + 1} name`).fill(names[i])
  await page.getByRole('button', { name: 'Start game' }).click()
  // Alice gets the smoothest circle (player1.png), Cleo the roughest.
  const files = ['player1.png', 'player3.png', 'player4.png']
  for (let i = 0; i < 3; i++) {
    await expect(page.getByText(names[i], { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: 'I’m ready' }).click()
    await expect(page.getByText('Draw your circle now!')).toBeVisible({ timeout: 10_000 })
    if (i === 0) await page.screenshot({ path: `test-output/mp-turn-${test.info().project.name}.png`, fullPage: true })
    await upload(page, files[i])
    await expect(page.getByText('Standings')).toBeVisible({ timeout: 30_000 })
    if (i < 2) await page.getByRole('button', { name: `Next: ${names[i + 1]}` }).click()
    else await page.getByRole('button', { name: 'See final results' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Final results' })).toBeVisible()
  await expect(page.locator('.font-display.text-4xl', { hasText: 'Alice' })).toBeVisible()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `test-output/mp-final-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Rematch' }).click()
  await expect(page.getByText('Pass the device to')).toBeVisible()
  await expect(page.getByText('Alice', { exact: true }).first()).toBeVisible()
  await page.goto('/#/leaderboard')
  await expect(page.locator('main li')).toHaveCount(3)
})

test('home screenshot', async ({ page }) => {
  await page.goto('/')
  await page.waitForTimeout(600)
  await page.screenshot({ path: `test-output/home-${test.info().project.name}.png`, fullPage: true })
})
