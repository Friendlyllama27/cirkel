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
  await expect(page.getByRole('heading', { name: 'Hur perfekt är din cirkel?' })).toBeVisible()
  await expect(page.getByText('Rita den. Ladda upp den. Se hur nära perfekt du kommer.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Börja rita' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Spela med vänner' })).toBeVisible()
  for (const [path, heading] of [
    ['#/play', 'Spela'],
    ['#/solo', 'Solo'],
    ['#/multiplayer', 'Spela med vänner'],
    ['#/leaderboard', 'Topplista'],
    ['#/stats', 'Statistik'],
  ]) {
    await page.goto('/' + path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  }
})

test('solo: analyse a photo, save it and see it in statistics and leaderboard', async ({ page }) => {
  await page.goto('/#/solo')
  await upload(page, 'good.png')
  await expect(page.getByText('Var poängen försvann')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('RMS-avvikelse', { exact: true })).toBeVisible()
  await expect(page.getByText('Cirkularitet', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Hur räknas poängen ut?' }).click()
  await expect(page.getByText('Slutpoäng')).toBeVisible()
  await page.waitForTimeout(2000)
  await page.screenshot({ path: `test-output/solo-result-${test.info().project.name}.png`, fullPage: true })
  await page.goto('/#/stats')
  await expect(page.getByText('Utveckling över tid')).toBeVisible()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `test-output/stats-${test.info().project.name}.png`, fullPage: true })
  await page.goto('/#/leaderboard')
  await expect(page.locator('main li')).toHaveCount(1)
})

test('solo: tilted photo is perspective-corrected', async ({ page }) => {
  await page.goto('/#/solo')
  await upload(page, 'tilted.png')
  await expect(page.getByText('Mätt efter perspektivkorrigering')).toBeVisible({ timeout: 30_000 })
})

test('solo: no circle → no score, manual adjustment offered', async ({ page }) => {
  await page.goto('/#/solo')
  await upload(page, 'blank.png')
  await expect(page.getByRole('button', { name: 'Mät den här cirkeln' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Var poängen försvann')).toHaveCount(0)
  await page.getByRole('button', { name: 'Använd en annan bild' }).click()
  await upload(page, 'arc.png')
  await expect(page.getByRole('button', { name: 'Mät den här cirkeln' })).toBeVisible({ timeout: 30_000 })
  await page.screenshot({ path: `test-output/adjust-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Mät den här cirkeln' }).click()
  await expect(page.getByRole('button', { name: 'Mät den här cirkeln' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Var poängen försvann')).toHaveCount(0)
})

test('multiplayer: three players, ranking, rematch', async ({ page }) => {
  await page.goto('/#/multiplayer')
  await page.getByRole('button', { name: /Lägg till spelare/ }).click()
  const names = ['Alice', 'Bob', 'Cleo']
  for (let i = 0; i < 3; i++) await page.getByLabel(`Namn på spelare ${i + 1}`).fill(names[i])
  await page.getByRole('button', { name: 'Starta spel' }).click()
  // Alice gets the smoothest circle (player1.png), Cleo the roughest.
  const files = ['player1.png', 'player3.png', 'player4.png']
  for (let i = 0; i < 3; i++) {
    await expect(page.getByText(names[i], { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Jag är redo' }).click()
    await expect(page.getByText('Rita din cirkel nu')).toBeVisible({ timeout: 10_000 })
    if (i === 0) await page.screenshot({ path: `test-output/mp-turn-${test.info().project.name}.png`, fullPage: true })
    await upload(page, files[i])
    await expect(page.getByText('Ställning')).toBeVisible({ timeout: 30_000 })
    if (i < 2) await page.getByRole('button', { name: `Nästa: ${names[i + 1]}` }).click()
  }
  // Rounds done: Alice and Bob (top 2) meet in the final, Cleo is out.
  await expect(page.getByText(/^Final: (Alice mot Bob|Bob mot Alice)$/)).toBeVisible()
  const fileOf: Record<string, string> = { Alice: files[0], Bob: files[1] }
  let finalCircles = 0
  for (;;) {
    const next = page.getByRole('button', { name: /^Nästa: |Se slutresultatet/ })
    if ((await next.innerText()).includes('Se slutresultatet')) {
      await next.click()
      break
    }
    await next.click()
    const who = (await page.locator('.font-display.text-5xl').innerText()).trim()
    expect(who).not.toBe('Cleo')
    await page.getByRole('button', { name: 'Jag är redo' }).click()
    await expect(page.getByText('Rita din cirkel nu')).toBeVisible({ timeout: 10_000 })
    if (finalCircles === 2) await page.screenshot({ path: `test-output/mp-final-turn-${test.info().project.name}.png`, fullPage: true })
    await upload(page, fileOf[who])
    await expect(page.getByRole('button', { name: /^Nästa: |Se slutresultatet/ })).toBeVisible({ timeout: 30_000 })
    finalCircles++
  }
  // Both draw once; Bob's circle is worse and his second try doesn't beat Alice's.
  expect(finalCircles).toBe(3)
  await expect(page.getByRole('heading', { name: 'Slutresultat' })).toBeVisible()
  await expect(page.getByText(/Vann finalen mot Bob/)).toBeVisible()
  await expect(page.locator('.font-display.text-4xl', { hasText: 'Alice' })).toBeVisible()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `test-output/mp-final-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Returmatch' }).click()
  await expect(page.getByText('Ge enheten till')).toBeVisible()
  await expect(page.getByText('Alice', { exact: true }).first()).toBeVisible()
  await page.goto('/#/leaderboard')
  await expect(page.locator('main li')).toHaveCount(6) // 3 round circles + 3 final circles
})

test('multiplayer: 7 players play a tournament (group stage, semifinals, final)', async ({ page }) => {
  test.setTimeout(400_000)
  await page.goto('/#/multiplayer')
  const files: Record<string, string> = { Ada: 'good.png', Bo: 'player1.png', Cy: 'player2.png', Di: 'player3.png', Ed: 'player4.png', Fi: 'wobbly.png', Gu: 'wobbly.png' }
  const names = Object.keys(files)
  for (let i = 2; i < names.length; i++) await page.getByRole('button', { name: /Lägg till spelare/ }).click()
  for (let i = 0; i < names.length; i++) await page.getByLabel(`Namn på spelare ${i + 1}`).fill(names[i])
  await expect(page.getByRole('button', { name: 'Starta turnering' })).toBeVisible()
  await expect(page.getByText('Omgångar')).toHaveCount(0)
  await page.getByRole('button', { name: 'Starta turnering' }).click()
  const stages: string[] = []
  for (let turn = 0; turn < 40; turn++) {
    const who = (await page.locator('.font-display.text-5xl').innerText()).trim()
    stages.push((await page.getByText(/· Ge enheten till/).textContent())!.split('·')[0].trim())
    if (turn === 0) await expect(page.getByText('Ingen tidsgräns. Ta den tid du behöver.')).toBeVisible()
    await page.getByRole('button', { name: 'Jag är redo' }).click()
    await expect(page.getByText('Rita din cirkel. Ingen tidsgräns.')).toBeVisible({ timeout: 10_000 })
    if (stages.at(-1) === 'Final' && stages.at(-2) !== 'Final') await page.screenshot({ path: `test-output/tournament-final-turn-${test.info().project.name}.png`, fullPage: true })
    await upload(page, files[who])
    const next = page.getByRole('button', { name: /^Nästa: |Se slutresultatet/ })
    await expect(next).toBeVisible({ timeout: 30_000 })
    if ((await next.innerText()).includes('Se slutresultatet')) {
      await next.click()
      break
    }
    await next.click()
  }
  // 7 players × 2 group circles, 4 semifinal circles, at least 3 final circles
  expect(stages.slice(0, 14).every((s) => s === 'Gruppspel')).toBe(true)
  expect(stages.slice(14, 18)).toEqual(['Semifinal 1', 'Semifinal 1', 'Semifinal 2', 'Semifinal 2'])
  expect(stages.slice(18).every((s) => s === 'Final')).toBe(true)
  expect(stages.length).toBeGreaterThanOrEqual(21)
  await expect(page.getByRole('heading', { name: 'Turneringsresultat' })).toBeVisible()
  // Bo's photo (player1.png) scores highest, Ada's (good.png) second
  await expect(page.locator('.font-display.text-4xl', { hasText: 'Bo' })).toBeVisible()
  await page.waitForTimeout(800)
  await page.screenshot({ path: `test-output/tournament-results-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Nytt spel' }).click()
  await expect(page.getByText('vann turneringen')).toBeVisible()
})

test('multiplayer: format button picks tournament for 2 players and a classic game for 7', async ({ page }) => {
  test.setTimeout(200_000)
  await page.goto('/#/multiplayer')
  await page.getByLabel('Namn på spelare 1').fill('Ada')
  await page.getByLabel('Namn på spelare 2').fill('Bo')
  await expect(page.getByRole('button', { name: 'Starta spel' })).toBeVisible()
  await page.getByRole('button', { name: 'Turnering', exact: true }).click()
  await expect(page.getByText('sedan möts de 2 bästa i en final')).toBeVisible()
  await page.screenshot({ path: `test-output/format-tournament-2-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Starta turnering' }).click()
  const files: Record<string, string> = { Ada: 'good.png', Bo: 'wobbly.png' }
  const stages: string[] = []
  for (let turn = 0; turn < 12; turn++) {
    const who = (await page.locator('.font-display.text-5xl').innerText()).trim()
    stages.push((await page.getByText(/· Ge enheten till/).textContent())!.split('·')[0].trim())
    await page.getByRole('button', { name: 'Jag är redo' }).click()
    await expect(page.getByText('Rita din cirkel. Ingen tidsgräns.')).toBeVisible({ timeout: 10_000 })
    await upload(page, files[who])
    const next = page.getByRole('button', { name: /^Nästa: |Se slutresultatet/ })
    await expect(next).toBeVisible({ timeout: 30_000 })
    const label = await next.innerText()
    await next.click()
    if (label.includes('Se slutresultatet')) break
  }
  expect(stages.slice(0, 4)).toEqual(['Gruppspel', 'Gruppspel', 'Gruppspel', 'Gruppspel'])
  expect(stages.slice(4).every((s) => s === 'Final')).toBe(true)
  await expect(page.getByRole('heading', { name: 'Turneringsresultat' })).toBeVisible()
  await expect(page.locator('.font-display.text-4xl', { hasText: 'Ada' })).toBeVisible()
  await page.getByRole('button', { name: 'Nytt spel' }).click()

  // 7 players: tournament is preselected, but a classic game can be picked.
  for (let i = 2; i < 7; i++) await page.getByRole('button', { name: /Lägg till spelare/ }).click()
  await expect(page.getByRole('button', { name: 'Starta turnering' })).toBeVisible()
  await page.getByRole('button', { name: 'Vanlig tävling' }).click()
  await expect(page.getByText('Omgångar')).toBeVisible()
  await expect(page.getByText('+ final för de 2 bästa')).toBeVisible()
  await page.screenshot({ path: `test-output/format-classic-7-${test.info().project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Starta spel' }).click()
  await expect(page.getByText('Ge enheten till')).toBeVisible()
  await expect(page.getByText(/Omgång 1/).first()).toBeVisible()
})

test('home screenshot', async ({ page }) => {
  await page.goto('/')
  await page.waitForTimeout(600)
  await page.screenshot({ path: `test-output/home-${test.info().project.name}.png`, fullPage: true })
})
