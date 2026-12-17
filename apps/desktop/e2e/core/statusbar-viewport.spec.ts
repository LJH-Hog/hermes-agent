import { fileURLToPath } from 'node:url'

import { type Browser, chromium, expect, type Locator, type Page, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'

const desktopRoot = fileURLToPath(new URL('../..', import.meta.url))
let server: ViteDevServer
let browser: Browser
let url: string

// Independent focused workers share test-results/core. Screenshots retain layout failures without
// letting another run's output cleanup delete this spec's in-flight network/trace recording files.
test.use({ trace: 'off' })

const PORTAL_FIXTURE_ID = 'virtual:statusbar-portal-fixture'
const RESOLVED_PORTAL_FIXTURE_ID = '\0statusbar-portal-fixture'
const portalFixtureModule = `
import { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import '@/app/redesign/tokens/raw.css'
import '@/app/redesign/tokens/color.css'
import '@/app/redesign/tokens/type.css'
import '@/app/redesign/tokens/space.css'
import '@/app/redesign/tokens/shape.css'
import '@/app/redesign/tokens/motion.css'
import '@/app/redesign/tokens/layers.css'
import '@/app/redesign/tokens/bridge.css'
import { PortalStatusBar, PortalStatusBarItems } from '@/app/redesign/portal-status-bar'
import { setInterfaceMode } from '@/store/interface-mode'
import { setPortalStatusBarOpen } from '@/store/portal-status-bar'
import { $shellChoice } from '@/store/shell-variant'
import { $statusbarHiddenIds, $statusbarOrder } from '@/store/statusbar-prefs'

const action = (id, label, extra = {}) => ({ id, label, toggleLabel: label, variant: 'action', ...extra })
const pluginIds = ['overflow-plugin:first', 'overflow-plugin:middle', 'overflow-plugin:penultimate', 'overflow-plugin:last']
const items = [
  action('workspace-cwd', '/Users/test/workspaces/a-long-project-name'),
  action('running-timer', 'Running for 12 minutes'),
  action('context-usage', 'Context 128,200 / 272,000 tokens'),
  action('cache-hit-rate', 'Cache hit rate 87.5%'),
  action('prompt-cache', 'Prompt cache live for 4 minutes'),
  action('tokens-per-second', '128.4 tokens / second'),
  action('session-timer', 'Session 01:24:36'),
  action('plan-usage', 'Today 42 percent'),
  action('system-resources', 'GPU 37% · 1.5 / 8.0 GB'),
  action('approval-mode', 'Approval mode', { detail: 'Off' }),
  ...pluginIds.map((id, index) => action(id, 'Plugin status contribution ' + (index + 1))),
  action('version-client', 'Desktop update 1.2.3', { lockedVisible: true }),
  action('version-backend', 'Gateway update 4.5.6', { lockedVisible: true })
]

window.mountPortalStatusBar = () => {
  $shellChoice.set(true)
  setInterfaceMode('advanced')
  setPortalStatusBarOpen(true)
  $statusbarHiddenIds.set([])
  $statusbarOrder.set([])
  document.documentElement.dataset.shell = 'portal'

  const host = document.createElement('div')
  host.id = 'portal-status-bar-test-root'
  document.body.append(host)
  createRoot(host).render(
    h(
      MemoryRouter,
      null,
      h(
        PortalStatusBar,
        null,
        h(PortalStatusBarItems, { contributed: new Set(pluginIds), items })
      )
    )
  )
}
`

test.beforeAll(async () => {
  server = await createServer({
    cacheDir: `${desktopRoot}/node_modules/.cache/statusbar-viewport`,
    configFile: `${desktopRoot}/vite.config.ts`,
    root: desktopRoot,
    server: { host: '127.0.0.1', port: 0, strictPort: false, watch: { ignored: ['**/*'] } },
    plugins: [
      {
        name: 'statusbar-portal-fixture',
        resolveId(id) {
          return id === PORTAL_FIXTURE_ID ? RESOLVED_PORTAL_FIXTURE_ID : undefined
        },
        load(id) {
          return id === RESOLVED_PORTAL_FIXTURE_ID ? portalFixtureModule : undefined
        }
      },
      {
        name: 'statusbar-viewport-fixture',
        configureServer(vite) {
          vite.middlewares.use('/statusbar-viewport-test', async (_request, response, next) => {
            try {
              response.setHeader('Content-Type', 'text/html')
              response.end(
                await vite.transformIndexHtml(
                  '/statusbar-viewport-test',
                  `<!doctype html>
<html lang="en" data-hermes-desktop-host="browser" style="height:100%">
<head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;height:100%"><div id="root" style="height:100%"></div>
<script type="module" src="/src/test/statusbar-viewport.fixture.tsx"></script>
<script type="module">import 'virtual:statusbar-portal-fixture'</script></body></html>`
                )
              )
            } catch (error) {
              next(error)
            }
          })
        }
      }
    ]
  })
  await server.listen()
  url = `${server.resolvedUrls!.local[0]}statusbar-viewport-test`
  browser = await chromium.launch({ executablePath: process.env.HERMES_E2E_CHROMIUM || undefined })
})

test.afterAll(async () => {
  await browser?.close()
  await server?.close()
})

async function setScale(page: Page, percent: number) {
  await page.evaluate(value => {
    ;(window as unknown as { setTestZoom: (percent: number) => void }).setTestZoom(value)
  }, percent)
}

async function expectContained(menu: Locator, page: Page) {
  await expect
    .poll(
      async () => {
        const rect = await menu.boundingBox()
        const viewport = page.viewportSize()!

        return Boolean(
          rect &&
          rect.x >= -1 &&
          rect.y >= -1 &&
          rect.x + rect.width <= viewport.width + 1 &&
          rect.y + rect.height <= viewport.height + 1
        )
      },
      { message: 'menu fits inside the visible viewport', timeout: 5000 }
    )
    .toBe(true)
}

async function reachableInsideScroll(chip: Locator, scroll: Locator): Promise<boolean> {
  const [chipRect, scrollRect] = await Promise.all([chip.boundingBox(), scroll.boundingBox()])

  if (!chipRect || !scrollRect) {
    return false
  }

  const visibleWidth = Math.min(chipRect.x + chipRect.width, scrollRect.x + scrollRect.width) - Math.max(chipRect.x, scrollRect.x)

  // A chip wider than its scrollport cannot be wholly visible. It is reachable when focus exposes a
  // full scrollport's worth of it; narrower chips must be wholly inside, including their focus ring box.
  return chipRect.width > scrollRect.width + 1
    ? visibleWidth >= scrollRect.width - 1
    : chipRect.x >= scrollRect.x - 1 && chipRect.x + chipRect.width <= scrollRect.x + scrollRect.width + 1
}

async function fullyInsideScroll(chip: Locator, scroll: Locator): Promise<boolean> {
  const [chipRect, scrollRect] = await Promise.all([chip.boundingBox(), scroll.boundingBox()])

  return Boolean(
    chipRect &&
    scrollRect &&
    chipRect.x >= scrollRect.x - 1 &&
    chipRect.x + chipRect.width <= scrollRect.x + scrollRect.width + 1
  )
}

async function scrollContainment(chip: Locator, scroll: Locator): Promise<string> {
  if (await reachableInsideScroll(chip, scroll)) {
    return 'inside'
  }

  const [chipRect, scrollRect] = await Promise.all([chip.boundingBox(), scroll.boundingBox()])
  const position = await scroll.evaluate(element => ({ left: element.scrollLeft, width: element.clientWidth }))

  return JSON.stringify({ chipRect, position, scrollRect })
}

async function controlPositions(trailing: Locator, toggle: Locator): Promise<number[]> {
  const [trailingRect, toggleRect] = await Promise.all([trailing.boundingBox(), toggle.boundingBox()])

  if (!trailingRect || !toggleRect) {
    throw new Error('fixed status controls must have layout boxes')
  }

  return [trailingRect.x, trailingRect.y, toggleRect.x, toggleRect.y]
}

test('context usage stays anchored and Compact conversation remains reachable at browser UI scales', async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })

  try {
    await page.goto(url)
    const trigger = page.getByRole('button', { name: 'Context meter', exact: true })
    await expect(trigger).toBeVisible()

    for (const percent of [100, 125, 150, 80, 200]) {
      await setScale(page, percent)
      await trigger.click()
      await expectContained(page.locator('[data-slot="dropdown-menu-content"]'), page)
      await page.keyboard.press('Escape')
    }

    // A browser/OS zoom reduces the CSS viewport independently of app UI Scale.
    await setScale(page, 100)
    await page.setViewportSize({ width: 1093, height: 614 })
    await trigger.click()
    const menu = page.locator('[data-slot="dropdown-menu-content"]')
    await expectContained(menu, page)

    // Resize and change scale with the menu open, then reach the bottom action.
    await page.setViewportSize({ width: 800, height: 320 })
    await setScale(page, 125)
    await expectContained(menu, page)
    expect(await menu.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
    await page.getByRole('button', { name: 'Compact conversation', exact: true }).click()
    await expect(page.locator('body')).toHaveAttribute('data-compacted', 'true')
    await expect(menu).toHaveCount(0)
  } finally {
    await page.close()
  }
})

test('statusbar visibility menu scrolls to its final command in a scaled short viewport', async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })

  try {
    await page.goto(url)
    const statusbar = page.getByRole('contentinfo')
    await expect(statusbar).toBeVisible()

    for (const percent of [100, 125, 150, 80, 200]) {
      await setScale(page, percent)
      await statusbar.click({ button: 'right', position: { x: 10, y: 5 } })
      await expectContained(page.locator('[data-slot="context-menu-content"]'), page)
      await page.keyboard.press('Escape')
    }

    await page.setViewportSize({ width: 800, height: 320 })
    await setScale(page, 125)
    await statusbar.click({ button: 'right', position: { x: 10, y: 5 } })
    const menu = page.locator('[data-slot="context-menu-content"]')
    await expectContained(menu, page)
    expect(await menu.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
    await page.keyboard.press('End')
    await expect(page.getByRole('menuitem', { name: /Hide status bar/ })).toBeFocused()
    await expectContained(page.getByRole('menuitem', { name: /Hide status bar/ }), page)
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
  } finally {
    await page.close()
  }
})

for (const width of [640, 768, 1024]) {
  test(`portal statusbar keeps every chip reachable and trailing controls fixed at ${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 720 }, reducedMotion: 'reduce' })

    try {
      await page.goto(url)
      await page.evaluate(() => {
        ;(window as unknown as { mountPortalStatusBar: () => void }).mountPortalStatusBar()
      })

      const scroll = page.getByRole('region', { name: 'Scrollable status items', exact: true })
      const trailing = page.locator('[data-slot="portal-status-bar-trailing"]')
      const toggle = page.locator('[data-slot="portal-status-bar-toggle"]')
      const content = page.locator('[data-slot="portal-status-bar-scroll-content"]')
      await expect(scroll).toBeVisible({ timeout: 5000 })
      await expect(trailing).toBeVisible()
      await expect(toggle).toBeVisible()

      const metrics = await scroll.evaluate(element => ({
        clientWidth: element.clientWidth,
        height: element.getBoundingClientRect().height,
        minWidth: getComputedStyle(element).minWidth,
        overflowX: getComputedStyle(element).overflowX,
        scrollbarWidth: getComputedStyle(element).scrollbarWidth,
        scrollWidth: element.scrollWidth
      }))
      expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth)
      expect(metrics.clientWidth).toBeGreaterThan(0)
      expect(metrics.height).toBe(32)
      expect(metrics.minWidth).toBe('0px')
      expect(metrics.overflowX).toBe('auto')
      expect(metrics.scrollbarWidth).toBe('none')
      expect(await content.evaluate(element => getComputedStyle(element).justifyContent)).not.toBe('flex-end')
      expect(trailing.locator('[data-status-item="version-client"]')).toHaveCount(1)
      expect(trailing.locator('[data-status-item="version-backend"]')).toHaveCount(1)
      expect(scroll.locator('[data-status-item="version-client"]')).toHaveCount(0)
      expect(scroll.locator('[data-status-item="version-backend"]')).toHaveCount(0)

      const firstButton = scroll.locator('[data-slot="portal-status-bar-chip"] button').first()
      const textStyle = await firstButton.evaluate(element => ({
        fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        numeric: getComputedStyle(element).fontVariantNumeric
      }))
      expect(textStyle.fontSize).toBeGreaterThanOrEqual(11)
      expect(textStyle.fontSize).toBeLessThanOrEqual(12)
      expect(textStyle.numeric).toContain('tabular-nums')

      const fixedBefore = await controlPositions(trailing, toggle)

      await scroll.focus()
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => scroll.evaluate(element => element.scrollLeft), { timeout: 5000 }).toBeGreaterThan(0)

      await scroll.evaluate(element => {
        element.scrollLeft = 0
      })
      const scrollRect = await scroll.boundingBox()
      await page.mouse.move(scrollRect!.x + scrollRect!.width / 2, scrollRect!.y + scrollRect!.height / 2)
      await page.keyboard.down('Shift')
      await page.mouse.wheel(0, 180)
      await page.keyboard.up('Shift')
      await expect.poll(() => scroll.evaluate(element => element.scrollLeft), { timeout: 5000 }).toBeGreaterThan(0)

      await scroll.evaluate(element => {
        element.scrollLeft = 0
      })
      await page.mouse.wheel(180, 0)
      await expect.poll(() => scroll.evaluate(element => element.scrollLeft), { timeout: 5000 }).toBeGreaterThan(0)

      await scroll.evaluate(element => {
        element.scrollLeft = 0
      })
      const lastChip = scroll.locator('[data-status-item="overflow-plugin:last"]')
      expect(await fullyInsideScroll(lastChip, scroll)).toBe(false)
      await expect
        .poll(() => scroll.evaluate(element => getComputedStyle(element).maskImage), { timeout: 5000 })
        .not.toBe('none')

      const chips = scroll.locator('[data-slot="portal-status-bar-chip"]')
      const count = await chips.count()
      await scroll.focus()
      for (let index = 0; index < count; index += 1) {
        const chip = chips.nth(index)
        await page.keyboard.press('Tab')
        await expect(chip).toBeFocused()
        await expect
          .poll(() => scrollContainment(chip, scroll), {
            message: `chip ${index} is reachable after wrapper focus`,
            timeout: 5000
          })
          .toBe('inside')

        await page.keyboard.press('Tab')
        await expect(chip.locator('button')).toBeFocused()
        await expect
          .poll(() => reachableInsideScroll(chip, scroll), {
            message: `chip ${index} is reachable after button focus`,
            timeout: 5000
          })
          .toBe(true)
      }
      expect(await reachableInsideScroll(lastChip, scroll)).toBe(true)

      const fixedAfter = await controlPositions(trailing, toggle)
      fixedAfter.forEach((position, index) => expect(position).toBeCloseTo(fixedBefore[index], 1))
      await expect(toggle).toBeInViewport({ ratio: 1 })
      await expect(trailing).toBeInViewport({ ratio: 1 })
    } finally {
      await page.close()
    }
  })
}
