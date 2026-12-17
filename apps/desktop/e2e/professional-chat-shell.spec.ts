import path from 'node:path'

import { type CDPSession, expect, type Locator, type Page, test } from '@playwright/test'

import { type MockBackendFixture, setupMockBackend, waitForAppReady } from './fixtures'
import { seedUiPreferences } from './ui-preferences-seed'

const SHELL_KEY = 'hermes.desktop.agentShell.v1'
const GUIDANCE_KEY = 'hermes.desktop.guidance.v1'
const THEME_KEY = 'hermes-desktop-theme-v2'
const MODE_KEY = 'hermes-desktop-mode-v1'

const ESTABLISHED_GUIDANCE = {
  firstTimeSplash: 'not_applicable',
  renameSplash: 'seen',
  checkIn: 'answered',
  developerViewOffer: 'accepted',
  usageStatsOffer: 'cleared'
}

const DUE_CHECK_IN_GUIDANCE = {
  firstTimeSplash: 'not_applicable',
  renameSplash: 'not_applicable',
  developerViewOffer: 'accepted',
  usageStatsOffer: 'cleared',
  finishedTaskChats: ['finished-chat-one', 'finished-chat-two']
}

const PROMPTS = [
  {
    label: 'Code review',
    text: 'Please review this for bugs, regressions, and missing tests.'
  },
  {
    label: 'Implementation plan',
    text: 'Please make a concise implementation plan before changing code.'
  },
  {
    label: 'Explain this',
    text: 'Please explain how this works and point me to the key files.'
  }
]

const SCREENSHOTS = {
  wide: path.resolve(import.meta.dirname, '../test-results/professional-wide-dark.png'),
  narrow: path.resolve(import.meta.dirname, '../test-results/professional-narrow-dark.png'),
  light: path.resolve(import.meta.dirname, '../test-results/professional-light.png')
}

const NEW_TAB_ACCESSIBLE_NAME = /^(?:New chat tab|New session tab|New tab)$/

let fixture: MockBackendFixture | undefined
let viewportSession: CDPSession | undefined

async function readStableViewport(page: Page): Promise<[number, number]> {
  return page.evaluate(
    () =>
      new Promise<[number, number]>((resolve, reject) => {
        const maximumFrames = 240
        const requiredStableFrames = 8
        let frames = 0
        let stableFrames = 0
        let previous: [number, number] | undefined

        const sample = () => {
          const current: [number, number] = [window.innerWidth, window.innerHeight]
          frames += 1
          stableFrames = previous && current[0] === previous[0] && current[1] === previous[1] ? stableFrames + 1 : 1
          previous = current

          if (stableFrames >= requiredStableFrames) {
            resolve(current)
            return
          }
          if (frames >= maximumFrames) {
            reject(new Error(`Renderer viewport did not stabilize; last size was ${current.join('x')}`))
            return
          }
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
  )
}

async function resizeWindow(width: number, height: number): Promise<void> {
  if (!fixture || !viewportSession) {
    throw new Error('Professional shell fixture is not running')
  }

  // These journeys exercise the real Electron renderer and its controls, not the host window
  // manager. Xvfb can round native content bounds one pixel past the requested CSS viewport even
  // after its resize event, so set Chromium's own deterministic metrics and retain exact checks.
  await viewportSession.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false
  })
  await readStableViewport(fixture.page)
  await expect
    .poll(() => fixture!.page.evaluate(() => [window.innerWidth, window.innerHeight]))
    .toEqual([width, height])
}

async function applyGuidance(guidance: Record<string, unknown>): Promise<void> {
  if (!fixture) {
    throw new Error('Professional shell fixture is not running')
  }
  const serialized = JSON.stringify(guidance)
  seedUiPreferences(fixture.sandbox.hermesHome, { [GUIDANCE_KEY]: serialized })
  await fixture.page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: GUIDANCE_KEY,
    value: serialized
  })
  await fixture.page.reload()
  await waitForAppReady(fixture, 120_000)
}

async function launchProfessionalShell(mode: 'dark' | 'light' = 'dark'): Promise<void> {
  if (!fixture) {
    fixture = await setupMockBackend()
    viewportSession = await fixture.page.context().newCDPSession(fixture.page)
    // Let the real backend finish its first boot before reloading seeded preferences. Reloading the
    // first window during backend startup can strand the disposable fixture on its local-setup gate.
    await waitForAppReady(fixture, 120_000)
  }
  const shared = {
    [SHELL_KEY]: 'true',
    [THEME_KEY]: 'portal',
    [MODE_KEY]: mode
  }
  seedUiPreferences(fixture.sandbox.hermesHome, shared)
  await fixture.page.evaluate(values => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(key, value)
    }
  }, shared)
  await applyGuidance(ESTABLISHED_GUIDANCE)

  await expect(fixture.page.locator('html')).toHaveAttribute('data-shell', 'portal')
  await expect(fixture.page.locator('html')).toHaveAttribute('data-hermes-mode', mode)
  const editor = fixture.page.locator('[data-slot="composer-rich-input"]:visible')
  await expect(editor).toHaveCount(1)
  await expect(editor).toBeVisible()

  // Every journey starts with one fresh draft; no real profile, gateway, chat, or previous journey's
  // tab state leaks into the next assertion. The long-title journey runs last and sends only here.
  const tabs = fixture.page.locator('[data-slot="pane-tab"]')
  while ((await tabs.count()) > 1) {
    const count = await tabs.count()
    const active = fixture.page.locator('[data-slot="pane-tab"][data-active="true"]')
    await active.hover()
    await active.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(tabs).toHaveCount(count - 1)
  }
  const showChats = fixture.page.getByRole('button', { name: 'Show chats', exact: true })
  const prompts = fixture.page.locator('.discovery-landing-prompt:visible')
  const hasDraft = Boolean((await editor.textContent())?.trim())
  if (hasDraft || (await prompts.count()) !== 3) {
    if (await showChats.isVisible()) {
      await showChats.click()
    }
    await fixture.page.getByRole('button', { name: 'New chat', exact: true }).click()
  }
  await expect(editor).toHaveText('')
  await expect(prompts).toHaveCount(3)
}

async function expectReachable(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible()
  await expect(locator).toBeEnabled()
  const hit = await locator.evaluate(element => {
    const rect = element.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) {
      return { reachable: false, reason: 'empty geometry' }
    }
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
      return {
        reachable: false,
        reason: `outside ${window.innerWidth}x${window.innerHeight}: ${JSON.stringify(rect.toJSON())}`
      }
    }
    const target = document.elementFromPoint(x, y)
    return {
      reachable: Boolean(target && (target === element || element.contains(target))),
      reason: target ? `hit ${target.tagName}.${target.getAttribute('class') ?? ''}` : 'no hit target'
    }
  })
  expect(hit, hit.reason).toEqual({ reachable: true, reason: hit.reason })
}

async function expectComposerControlsReachable(page: Page, primary: 'send' | 'talk' = 'talk'): Promise<void> {
  for (const selector of [
    '.portal-composer-attach',
    '[data-testid="model-pill"]',
    '.portal-composer-mic',
    `.portal-composer-${primary}`
  ]) {
    await expectReachable(page.locator(selector))
  }

  const reasoning = page.locator('[data-testid="reasoning-pill"]')
  const voice = page.locator('.portal-composer-voice-toggle')
  const more = page.locator('.portal-composer-more:visible')
  const reasoningVisible = await reasoning.isVisible()
  const voiceVisible = await voice.isVisible()
  if (reasoningVisible) {
    await expectReachable(reasoning)
  }
  if (voiceVisible) {
    await expectReachable(voice)
  }

  if (!reasoningVisible || !voiceVisible) {
    if (await more.isVisible()) {
      // Below 520px the established design folds these controls into More options, rather than
      // dropping them. Verify each folded action in the real menu; never accept a generic hide.
      await expect(more).toHaveCount(1)
      await expectReachable(more)
      await more.click()
      if (!voiceVisible) {
        await expect(page.getByRole('menuitemcheckbox', { name: 'Read replies aloud', exact: true })).toBeVisible()
      }
      if (!reasoningVisible) {
        const pending = reasoning.locator('[role="status"]')
        if ((await pending.count()) === 0) {
          await expect(page.getByRole('menuitem', { name: 'Effort', exact: true })).toBeVisible()
        } else {
          await expect(pending).toHaveCount(1)
        }
      }
      await page.keyboard.press('Escape')
    } else {
      // At wider sizes only a pending effort may be absent; voice has no loading-only exception.
      expect(voiceVisible).toBe(true)
      await expect(reasoning.locator('[role="status"]')).toHaveCount(1)
    }
  }
}

async function openDistinctNewTab(page: Page): Promise<void> {
  const tabs = page.locator('[data-slot="pane-tab"]')
  const active = page.locator('[data-slot="pane-tab"][data-active="true"]')
  const previousCount = await tabs.count()
  const previousId = await active.getAttribute('data-tree-tab')
  if (!previousId) {
    throw new Error('The current pane has no stable tab identity')
  }

  await page.getByRole('button', { name: NEW_TAB_ACCESSIBLE_NAME }).click()
  await expect(tabs).toHaveCount(previousCount + 1)
  await expect(active).not.toHaveAttribute('data-tree-tab', previousId)
  const editor = page.locator('[data-slot="composer-rich-input"]:visible')
  await expect(editor).toHaveCount(1)
  await expect(editor).toHaveText('')
}

async function capture(page: Page, destination: string): Promise<void> {
  await page.evaluate(
    () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  )
  await page.screenshot({ path: destination, animations: 'disabled', caret: 'hide', fullPage: false })
}

test.describe('professional chat shell, real Electron + mock backend', () => {
  test.describe.configure({ timeout: 180_000 })

  test.afterAll(async () => {
    try {
      await viewportSession?.detach()
    } finally {
      viewportSession = undefined
      await fixture?.cleanup()
      fixture = undefined
    }
  })

  test('wide established landing and due check-in have one coherent empty state', async () => {
    await launchProfessionalShell('dark')
    const page = fixture!.page
    await resizeWindow(1440, 900)

    const greeting = page.locator('.discovery-landing-greeting')
    const cards = page.locator('.discovery-landing-prompt:visible')
    await expect(greeting).toHaveCount(1)
    await expect(greeting).toHaveAttribute('data-moment', 'established')
    await expect(page.getByRole('heading', { name: 'Welcome to Hermes Agent', exact: true })).toBeVisible()
    await expect(cards).toHaveCount(3)
    await expect(page.locator('[data-portal-composer]')).toBeVisible()
    await expect(page.locator('[data-chat-surface]')).toBeVisible()
    await expect(page.locator('[data-slot="check-in"]')).toHaveCount(0)
    const wideRects = await cards.evaluateAll(elements =>
      elements.map(element => {
        const rect = element.getBoundingClientRect()
        return { left: rect.left, right: rect.right, top: rect.top }
      })
    )
    expect(wideRects[1].top).toBeCloseTo(wideRects[0].top, 1)
    expect(wideRects[2].top).toBeCloseTo(wideRects[0].top, 1)
    expect(wideRects[0].right).toBeLessThanOrEqual(wideRects[1].left)
    expect(wideRects[1].right).toBeLessThanOrEqual(wideRects[2].left)
    await capture(page, SCREENSHOTS.wide)

    await applyGuidance(DUE_CHECK_IN_GUIDANCE)
    await expect(greeting).toHaveCount(1)
    await expect(page.locator('[data-slot="check-in"]')).toBeVisible()
    await expect(page.locator('.discovery-landing-heading')).toHaveCount(1)
    await expect(page.locator('.discovery-landing-prompt')).toHaveCount(0)
    await expect(page.locator('[data-portal-composer]')).toBeVisible()
  })

  test('every landing card inserts its exact snippet into a focused editor without sending', async () => {
    await launchProfessionalShell('dark')
    const page = fixture!.page
    await resizeWindow(1440, 900)
    const editor = page.locator('[data-slot="composer-rich-input"]:visible')

    for (const prompt of PROMPTS) {
      const card = page.locator('.discovery-landing-prompt').filter({ hasText: prompt.label })
      await expect(card).toBeVisible()
      await card.click()
      await expect(editor).toHaveText(prompt.text)
      await expect(editor).toBeFocused()
      await expect(page.locator('.portal-composer-send')).toHaveAccessibleName('Send')
      await expect(page.locator('[data-slot="aui_assistant-message-content"]')).toHaveCount(0)
      expect(fixture!.mock.receivedPrompts).toEqual([])

      await page.getByRole('button', { name: 'New chat', exact: true }).click()
      await expect(editor).toHaveText('')
      await expect(page.locator('.discovery-landing-prompt:visible')).toHaveCount(3)
    }

    expect(fixture!.mock.receivedPrompts).toEqual([])
  })

  test('800px dark layout has no page overflow and keeps composer and navigation controls reachable', async () => {
    await launchProfessionalShell('dark')
    const page = fixture!.page
    await resizeWindow(800, 600)

    await expectReachable(page.locator('[data-nav-spot="chat"]'))
    await expectReachable(page.getByRole('button', { name: NEW_TAB_ACCESSIBLE_NAME }))
    await expectComposerControlsReachable(page)

    const overflow = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth
    }))
    expect(overflow.document).toBeLessThanOrEqual(overflow.viewport)
    expect(overflow.body).toBeLessThanOrEqual(overflow.viewport)

    const cardRects = await page.locator('.discovery-landing-prompt').evaluateAll(cards =>
      cards.map(card => {
        const rect = card.getBoundingClientRect()
        return { left: rect.left, top: rect.top, bottom: rect.bottom }
      })
    )
    expect(cardRects).toHaveLength(3)
    expect(cardRects[1].top).toBeGreaterThanOrEqual(cardRects[0].bottom)
    expect(cardRects[2].top).toBeGreaterThanOrEqual(cardRects[1].bottom)
    expect(cardRects[0].left).toBeCloseTo(cardRects[1].left, 1)
    expect(cardRects[1].left).toBeCloseTo(cardRects[2].left, 1)
    await capture(page, SCREENSHOTS.narrow)
  })

  test('light composer boundary, text hierarchy, selected chrome, and keyboard focus ring are visible', async () => {
    await launchProfessionalShell('light')
    const page = fixture!.page
    await resizeWindow(1024, 700)

    const boundary = await page.locator('[data-slot="composer-surface"]').evaluate(element => {
      const style = getComputedStyle(element)
      return {
        background: style.backgroundColor,
        borderColor: style.borderTopColor,
        borderWidth: Number.parseFloat(style.borderTopWidth),
        radius: Number.parseFloat(style.borderTopLeftRadius)
      }
    })
    expect(boundary.borderWidth).toBeGreaterThan(0)
    expect(boundary.radius).toBeGreaterThan(0)
    expect(boundary.borderColor).not.toBe('rgba(0, 0, 0, 0)')
    expect(boundary.borderColor).not.toBe(boundary.background)

    const hierarchy = await page
      .locator('.discovery-landing-prompt')
      .first()
      .evaluate(card => {
        const primary = card.querySelector<HTMLElement>('.discovery-landing-prompt-label')!
        const secondary = card.querySelector<HTMLElement>('.discovery-landing-prompt-description')!
        const primaryStyle = getComputedStyle(primary)
        const secondaryStyle = getComputedStyle(secondary)
        return {
          primary: primaryStyle.color,
          secondary: secondaryStyle.color,
          primaryHeight: primary.getBoundingClientRect().height,
          secondaryHeight: secondary.getBoundingClientRect().height
        }
      })
    expect(hierarchy.primaryHeight).toBeGreaterThan(0)
    expect(hierarchy.secondaryHeight).toBeGreaterThan(0)
    expect(hierarchy.primary).not.toBe(hierarchy.secondary)

    const initialEditor = page.locator('[data-slot="composer-rich-input"]:visible')
    await initialEditor.fill('Preserve this untouched-by-send light draft')
    await expect(initialEditor).toHaveText('Preserve this untouched-by-send light draft')
    await openDistinctNewTab(page)
    const splitTabs = page.locator('[data-slot="pane-tab"]')
    await expect(splitTabs).toHaveCount(2)
    const activePaneId = await page.locator('[data-slot="pane-tab"][data-active="true"]').getAttribute('data-tree-tab')
    expect(activePaneId).toMatch(/^session-tile:/)
    await expect(
      page.locator(
        '[data-tree-group][data-zone-pane="session-tile:' + activePaneId!.slice('session-tile:'.length) + '"]'
      )
    ).toBeVisible()
    const closeLanes = await splitTabs.evaluateAll(elements =>
      elements.map(element => ({
        id: element.getAttribute('data-tree-tab'),
        padding: Number.parseFloat(getComputedStyle(element.querySelector('.pane-tab-content')!).paddingInlineEnd),
        lane: Number.parseFloat(getComputedStyle(element.querySelector('[data-slot="pane-tab-close"] button')!).width)
      }))
    )
    expect(closeLanes.map(lane => lane.id)).toEqual(expect.arrayContaining(['workspace', activePaneId]))
    for (const lane of closeLanes) {
      expect(lane.lane).toBeGreaterThanOrEqual(24)
      expect(lane.padding).toBeGreaterThanOrEqual(lane.lane)
    }
    const selectedNav = page.locator('[data-nav-spot="chat"][aria-current="page"]')
    const selectedTab = page.locator('[data-slot="pane-tab"][data-active="true"]')
    await expect(selectedNav).toBeVisible()
    await expect(selectedTab).toBeVisible()
    const selectedStyles = await page.evaluate(() => ({
      nav: getComputedStyle(document.querySelector('[data-nav-spot="chat"][aria-current="page"]')!).color,
      inactiveNav: getComputedStyle(document.querySelector('[data-nav-spot="cron"]')!).color,
      tab: getComputedStyle(document.querySelector('[data-slot="pane-tab"][data-active="true"]')!).color,
      inactiveTab: getComputedStyle(document.querySelector('[data-slot="pane-tab"][data-active="false"]')!).color
    }))
    expect(selectedStyles.nav).not.toBe(selectedStyles.inactiveNav)
    expect(selectedStyles.tab).not.toBe(selectedStyles.inactiveTab)

    const editor = page.locator('[data-slot="composer-rich-input"]:visible')
    await expect(editor).toHaveCount(1)
    await editor.click()
    await page.keyboard.press('Shift+Tab')
    const focusedControl = page.getByRole('button', { name: 'Add files or links', exact: true })
    await expect(focusedControl).toBeFocused()
    const ring = await focusedControl.evaluate(element => {
      const style = getComputedStyle(element)
      return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth), color: style.outlineColor }
    })
    expect(ring.style).not.toBe('none')
    expect(ring.width).toBeGreaterThan(0)
    expect(ring.color).not.toBe('rgba(0, 0, 0, 0)')
    await capture(page, SCREENSHOTS.light)
  })

  test('short landing scrolls the greeting to the last card and activates it without sending', async () => {
    await launchProfessionalShell('dark')
    const page = fixture!.page
    await resizeWindow(1024, 480)
    const greeting = page.locator('.discovery-landing-greeting')
    const lastCard = page.locator('.discovery-landing-prompt').last()
    await expect(greeting).toBeVisible()
    await expect
      .poll(() => greeting.evaluate(element => element.scrollHeight - element.clientHeight))
      .toBeGreaterThan(0)
    expect(await greeting.evaluate(element => getComputedStyle(element).overflowY)).toBe('auto')

    await lastCard.scrollIntoViewIfNeeded()
    await expect.poll(() => greeting.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
    await expectReachable(lastCard)
    await lastCard.click()
    const editor = page.locator('[data-slot="composer-rich-input"]:visible')
    await expect(editor).toHaveText(PROMPTS[2].text)
    await expect(editor).toBeFocused()
    expect(fixture!.mock.receivedPrompts).toEqual([])
  })

  test('multiline drafts grow and scroll internally without hiding composer actions or sending', async () => {
    await launchProfessionalShell('dark')
    const page = fixture!.page
    await resizeWindow(1024, 700)
    const editor = page.locator('[data-slot="composer-rich-input"]:visible')
    const surface = page.locator('[data-slot="composer-surface"]')
    const initialHeight = (await surface.boundingBox())!.height
    await editor.click()
    for (let line = 1; line <= 32; line += 1) {
      if (line > 1) {
        await page.keyboard.down('Shift')
        await page.keyboard.press('Enter')
        await page.keyboard.up('Shift')
      }
      await page.keyboard.type(`Draft line ${line}: multiline content remains local to the composer.`)
    }
    await expect(editor).toContainText('Draft line 1:')
    await expect(editor).toContainText('Draft line 32:')
    await expect(editor).toBeFocused()
    await expect.poll(async () => (await surface.boundingBox())!.height).toBeGreaterThan(initialHeight)
    await expect.poll(() => editor.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0)
    expect(await editor.evaluate(element => getComputedStyle(element).overflowY)).toBe('auto')
    const scroll = await editor.evaluate((element: HTMLElement) => {
      element.scrollTop = 0
      const start = element.scrollTop
      element.scrollTop = element.scrollHeight
      return { end: element.scrollTop, start }
    })
    expect(scroll.start).toBe(0)
    expect(scroll.end).toBeGreaterThan(scroll.start)
    await expectComposerControlsReachable(page, 'send')
    await expect(page.locator('.portal-composer-send')).toHaveAccessibleName('Send')
    expect(fixture!.mock.receivedPrompts).toEqual([])
  })

  test('long session tabs retain active, new, close, overflow, and keyboard navigation controls', async () => {
    await launchProfessionalShell('dark')
    const page = fixture!.page
    await resizeWindow(1024, 700)
    test.setTimeout(240_000)
    const editor = page.locator('[data-slot="composer-rich-input"]:visible')
    const newTab = page.getByRole('button', { name: NEW_TAB_ACCESSIBLE_NAME })
    const tabTitles = Array.from(
      { length: 6 },
      (_, index) =>
        `Investigation ${index + 1}: a deliberately long professional chat title with enough detail to exercise truncation and overflow`
    )

    for (let index = 0; index < tabTitles.length; index += 1) {
      if (index > 0) {
        await openDistinctNewTab(page)
      }
      await editor.fill(tabTitles[index])
      await editor.press('Enter')
      await expect.poll(() => fixture!.mock.receivedPrompts.length).toBe(index + 1)
      const talk = page.locator('.portal-composer-talk:visible')
      await expect(talk).toHaveCount(1)
      await expect(talk).toHaveAccessibleName('Talk to Hermes')
      await expect(page.locator('[data-slot="pane-tab"][data-active="true"]')).toContainText(
        `Investigation ${index + 1}`
      )
      await expect(page.locator('[data-slot="pane-tab"]')).toHaveCount(index + 1)
    }

    const tabs = page.locator('[data-slot="pane-tab"]')
    const activeTab = page.locator('[data-slot="pane-tab"][data-active="true"]')
    await expect(activeTab).toBeVisible()
    await expectReachable(activeTab)
    await expectReachable(newTab)
    const overflow = page.getByRole('button', { name: '1 more tabs', exact: true })
    await expectReachable(overflow)
    expect(
      await tabs.evaluateAll(elements =>
        elements.some(element => {
          const label = element.querySelector('[data-slot="pane-tab-label"] > span[data-truncated="true"]')
          return Boolean(label && label.scrollWidth > label.clientWidth)
        })
      )
    ).toBe(true)

    const tabSearch = page.getByRole('textbox', { name: 'Search 6 tabs', exact: true })
    await overflow.click()
    await expect(tabSearch).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tabSearch).toHaveCount(0)

    await activeTab.hover()
    const close = activeTab.getByRole('button', { name: 'Close', exact: true })
    await expectReachable(close)
    await close.click()
    await expect(tabs).toHaveCount(5)
    await expect(page.locator('[data-slot="pane-tab"][data-active="true"]')).toBeVisible()

    const firstTab = tabs.first()
    await firstTab.click()
    await firstTab.focus()
    await page.keyboard.press('ArrowRight')
    const secondTab = tabs.nth(1)
    await expect(secondTab).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(secondTab).toHaveAttribute('data-active', 'true')

    await expect(newTab).toBeVisible()
  })
})
