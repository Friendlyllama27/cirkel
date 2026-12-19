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
    await expect(page.getByText('Draw your circle now')).toBeVisible({ timeout: 10_000 })
    if (i === 0) await page.screenshot({ path: `test-output/mp-turn-${test.info().project.name}.png`, fullPage: true })
    await upload(page, files[i])
    await expect(page.getByText('Standings')).toBeVisible({ timeout: 30_000 })
    if (i < 2) await page.getByRole('button', { name: `Next: ${names[i + 1]}` }).click()
  }
  // Rounds done: Alice and Bob (top 2) meet in the final, Cleo is out.
  await expect(page.getByText(/^Final: (Alice vs Bob|Bob vs Alice)$/)).toBeVisible()
  const fileOf: Record<string, string> = { Alice: files[0], Bob: files[1] }
  let finalCircles = 0
  for (;;) {
    const next = page.getByRole('button', { name: /^Next: |See final results/ })
    if ((await next.innerText()).includes('See final results')) {
      await next.click()
      break
    }
    await next.click()
    const who = (await page.locator('.font-display.text-5xl').innerText()).trim()
    expect(who).not.toBe('Cleo')
    await page.getByRole('button', { name: 'I’m ready' }).click()
    await expect(page.getByText('Draw your circle now')).toBeVisible({ timeout: 10_000 })
    if (finalCircles === 2) await page.screenshot({ path: `test-output/mp-final-turn-${test.info().project.name}.png`, fullPage: true })
    await upload(page, fileOf[who])
    await expect(page.getByRole('button', { name: /^Next: |See final results/ })).toBeVisible({ timeout: 30_000 })
    finalCircles++
  }
  // Both draw once; Bob's circle is worse and his second try doesn't beat Alice's.
  expect(finalCircles).toBe(3)
  await expect(page.getByRole('heading', { name: 'Final results' })).toBeVisible()
  await expect(page.getByText(/Won the final against Bob/)).toBeVisible()
  await expect(page.locator('.font-display.text-4xl', { hasText: 'Alice' })).toBeVisible()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `test-output/mp-final-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Rematch' }).click()
  await expect(page.getByText('Pass the device to')).toBeVisible()
  await expect(page.getByText('Alice', { exact: true }).first()).toBeVisible()
  await page.goto('/#/leaderboard')
  await expect(page.locator('main li')).toHaveCount(6) // 3 round circles + 3 final circles
})

test('multiplayer: 7 players play a tournament (group stage, semifinals, final)', async ({ page }) => {
  test.setTimeout(400_000)
  await page.goto('/#/multiplayer')
  const files: Record<string, string> = { Ada: 'good.png', Bo: 'player1.png', Cy: 'player2.png', Di: 'player3.png', Ed: 'player4.png', Fi: 'wobbly.png', Gu: 'wobbly.png' }
  const names = Object.keys(files)
  for (let i = 2; i < names.length; i++) await page.getByRole('button', { name: /Add player/ }).click()
  for (let i = 0; i < names.length; i++) await page.getByLabel(`Player ${i + 1} name`).fill(names[i])
  await expect(page.getByText('Tournament', { exact: true })).toBeVisible()
  await expect(page.getByText('Rounds')).toHaveCount(0)
  await page.getByRole('button', { name: 'Start tournament' }).click()
  const stages: string[] = []
  for (let turn = 0; turn < 40; turn++) {
    const who = (await page.locator('.font-display.text-5xl').innerText()).trim()
    stages.push((await page.getByText(/· Pass the device to/).textContent())!.split('·')[0].trim())
    if (turn === 0) await expect(page.getByText('No time limit. Take your time.')).toBeVisible()
    await page.getByRole('button', { name: 'I’m ready' }).click()
    await expect(page.getByText('Draw your circle. No time limit.')).toBeVisible({ timeout: 10_000 })
    if (stages.at(-1) === 'Final' && stages.at(-2) !== 'Final') await page.screenshot({ path: `test-output/tournament-final-turn-${test.info().project.name}.png`, fullPage: true })
    await upload(page, files[who])
    const next = page.getByRole('button', { name: /^Next: |See final results/ })
    await expect(next).toBeVisible({ timeout: 30_000 })
    if ((await next.innerText()).includes('See final results')) {
      await next.click()
      break
    }
    await next.click()
  }
  // 7 players × 2 group circles, 4 semifinal circles, at least 3 final circles
  expect(stages.slice(0, 14).every((s) => s === 'Group stage')).toBe(true)
  expect(stages.slice(14, 18)).toEqual(['Semifinal 1', 'Semifinal 1', 'Semifinal 2', 'Semifinal 2'])
  expect(stages.slice(18).every((s) => s === 'Final')).toBe(true)
  expect(stages.length).toBeGreaterThanOrEqual(21)
  await expect(page.getByRole('heading', { name: 'Tournament results' })).toBeVisible()
  // Bo's photo (player1.png) scores highest, Ada's (good.png) second
  await expect(page.locator('.font-display.text-4xl', { hasText: 'Bo' })).toBeVisible()
  await page.waitForTimeout(800)
  await page.screenshot({ path: `test-output/tournament-results-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'New game' }).click()
  await expect(page.getByText('won the tournament')).toBeVisible()
})

test('home screenshot', async ({ page }) => {
  await page.goto('/')
  await page.waitForTimeout(600)
  await page.screenshot({ path: `test-output/home-${test.info().project.name}.png`, fullPage: true })
})
