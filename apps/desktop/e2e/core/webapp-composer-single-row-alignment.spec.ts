/**
 * The Portal two-row composer keeps a full-width editor above a separate action lane at every
 * chat-text scale. Real Chromium reads the painted grid and control geometry through rest,
 * attachments, dictation, narrow widths and multiline growth; no gateway is required.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'
import { createServer, type ViteDevServer } from 'vite'

const desktopRoot = fileURLToPath(new URL('../..', import.meta.url))

/** The chat-text presets (`store/chat-text-scale.ts`), as `--chat-text-scale-relative` (Default 110). */
const SCALES = [90, 100, 110, 125, 150, 175].map(preset => preset / 110)
const BODY = '[data-portal-composer] [data-slot="portal-composer-body"]'
const EDITOR = '[data-portal-composer] [data-slot="composer-rich-input"]'

let server: ViteDevServer
let browser: Browser
let url: string

test.beforeAll(async () => {
  server = await createServer({
    cacheDir: `${desktopRoot}/node_modules/.cache/portal-composer-alignment`,
    configFile: `${desktopRoot}/vite.config.ts`,
    root: desktopRoot,
    server: { host: '127.0.0.1', port: 0, strictPort: false },
    plugins: [
      {
        name: 'portal-composer-alignment-fixture',
        configureServer(vite) {
          vite.middlewares.use('/portal-composer-alignment-test', async (_request, response, next) => {
            try {
              response.setHeader('Content-Type', 'text/html')
              response.end(
                await vite.transformIndexHtml(
                  '/portal-composer-alignment-test',
                  `<!doctype html>
<html lang="en" data-hermes-desktop-host="browser" style="height:100%">
<head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;height:100%;overflow:hidden"><div id="root" style="height:100%"></div>
<script type="module" src="/src/test/portal-composer-alignment.fixture.tsx"></script></body></html>`
                )
              )
            } catch (error) {
              next(error)
            }
          })
        }
      },
      {
        name: 'portal-composer-alignment-dictation',
        enforce: 'pre',
        load(id) {
          if (!id.endsWith('/src/test/portal-composer-alignment.fixture.tsx')) {
            return null
          }

          const code = readFileSync(id, 'utf8')
          const marker = 'onSubmit={async () => true}'
          const styleMarker = "import '@/app/chat/stage.css'"
          if (!code.includes(marker) || !code.includes(styleMarker)) {
            this.error('Portal composer fixture lost its submit or stylesheet seam')
          }

          // Match the app's global-then-route cascade without editing the shared fixture. These route
          // styles are read-only probes for the centralized typography corrections.
          const styles = [
            "import '@/app/redesign/portal-typography.css'",
            "import '@/app/redesign/portal-shell.css'",
            "import '@/app/redesign/portal-page-header.css'",
            "import '@/app/redesign/portal-pages.css'",
            "import '@/app/redesign/overview-pane.css'",
            "import '@/app/redesign/design-system/design-system.css'",
            "import '@/app/redesign/portal-status-bar.css'",
            "import '@/app/routines/routines.css'"
          ].join('\n')
          return code
            .replace(styleMarker, `${styleMarker}\n${styles}`)
            .replace(marker, `${marker}\n              onTranscribeAudio={async () => 'dictated words'}`)
        }
      }
    ]
  })
  await server.listen()
  url = `${server.resolvedUrls!.local[0]}portal-composer-alignment-test`
  browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    executablePath: process.env.HERMES_E2E_CHROMIUM || undefined
  })
})

test.afterAll(async () => {
  await browser?.close()
  await server?.close()
})

async function setScale(page: Page, scale: number) {
  await page.evaluate(
    value => document.documentElement.style.setProperty('--chat-text-scale-relative', String(value)),
    scale
  )
  await page.waitForTimeout(100)
}

async function readGeometry(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-portal-composer]')!
    const rect = (selector: string) => {
      const el = root.querySelector<HTMLElement>(selector)
      if (!el) {
        return null
      }

      const box = el.getBoundingClientRect()
      return {
        bottom: box.bottom,
        height: box.height,
        left: box.left,
        right: box.right,
        top: box.top,
        width: box.width
      }
    }
    const body = root.querySelector<HTMLElement>('[data-slot="portal-composer-body"]')!
    const surface = root.querySelector<HTMLElement>('[data-slot="composer-surface"]')!
    const editor = root.querySelector<HTMLElement>('[data-slot="composer-rich-input"]')!
    const edge = root.querySelector<HTMLElement>('.portal-composer-edge')!
    const surfaceStyle = getComputedStyle(surface)
    const edgeStyle = getComputedStyle(edge)

    return {
      add: rect('.portal-composer-add button'),
      attachments: rect('[data-slot="composer-attachments"]'),
      body: rect('[data-slot="portal-composer-body"]'),
      card: rect('[data-slot="composer-surface"]'),
      cardBorder: surfaceStyle.borderTopWidth,
      cardRadius: surfaceStyle.borderTopLeftRadius,
      composerHasFocus: root.matches(':focus-within'),
      dictating: body.hasAttribute('data-dictating'),
      edge: {
        backgroundColor: edgeStyle.backgroundColor,
        backgroundImage: edgeStyle.backgroundImage,
        height: edgeStyle.height,
        opacity: Number(edgeStyle.opacity)
      },
      editor: rect('[data-slot="composer-rich-input"]'),
      editorClientHeight: editor.clientHeight,
      editorOverflowY: getComputedStyle(editor).overflowY,
      editorScrollHeight: editor.scrollHeight,
      effort: rect("[data-testid='reasoning-pill']"),
      field: rect('.portal-composer-field'),
      grid: getComputedStyle(body).gridTemplateAreas,
      mic: rect('.portal-composer-mic'),
      model: rect("[data-testid='model-pill']"),
      more: rect('.portal-composer-more'),
      placeholder: rect('.portal-composer-placeholder'),
      primary: rect('.portal-composer-send, .portal-composer-talk, .portal-composer-stop'),
      toggle: rect('.portal-composer-voice-toggle'),
      tools: rect('.portal-composer-tools'),
      words: rect('[data-slot="portal-dictation-transcript"]')
    }
  })
}

type Geometry = Awaited<ReturnType<typeof readGeometry>>

function expectTwoRowGeometry(m: Geometry, label: string, options: { resting?: boolean; grown?: boolean } = {}) {
  expect(m.grid, `${label}: editor has a full-width row`).toContain('"field field field"')
  expect(m.grid, `${label}: actions have a separate lower row`).toContain('"add . tools"')
  expect(m.grid.indexOf('"add . tools"'), `${label}: editor precedes actions`).toBeGreaterThan(
    m.grid.indexOf('"field field field"')
  )
  expect(m.grid, `${label}: queued line and chips keep their rows`).toContain('"q q q" "chips chips chips"')
  expect(m.cardRadius, label).toBe('12px')
  expect(m.cardBorder, label).toBe('1px')

  for (const [name, box] of Object.entries({
    add: m.add,
    field: m.field,
    mic: m.mic,
    model: m.model,
    primary: m.primary,
    tools: m.tools
  })) {
    expect(box, `${label}: ${name} is painted`).not.toBeNull()
  }

  const card = m.card!
  const body = m.body!
  const field = m.field!
  const editor = m.editor!
  const tools = m.tools!
  const add = m.add!
  const primary = m.primary!

  expect(field.width, `${label}: field spans the grid`).toBeCloseTo(body.width, 0)
  expect(field.height, `${label}: field keeps its 44px lane`).toBeGreaterThanOrEqual(43.5)
  expect(editor.left - field.left, `${label}: 8px leading editor inset`).toBeCloseTo(8, 0)
  expect(field.right - editor.right, `${label}: 8px trailing editor inset`).toBeCloseTo(8, 0)
  expect(add.left - field.left, `${label}: add shares the field inset`).toBeCloseTo(8, 0)
  expect(field.right - primary.right, `${label}: primary shares the field inset`).toBeCloseTo(8, 0)
  expect(field.bottom, `${label}: actions start below the editor`).toBeLessThanOrEqual(tools.top + 0.5)
  expect(card.bottom - add.bottom, `${label}: bottom inset`).toBeCloseTo(8, 0)
  expect(m.editorOverflowY, label).toBe('auto')

  for (const [name, box] of Object.entries({
    effort: m.effort,
    mic: m.mic,
    model: m.model,
    primary: m.primary,
    toggle: m.toggle
  })) {
    expect(box, `${label}: ${name} stays in the action lane`).not.toBeNull()
    expect(
      Math.abs((box!.top + box!.bottom) / 2 - (add.top + add.bottom) / 2),
      `${label}: ${name} shares the action centre`
    ).toBeLessThanOrEqual(0.5)
  }

  if (m.attachments) {
    expect(m.attachments.bottom, `${label}: chips stay above the field`).toBeLessThanOrEqual(field.top + 0.5)
  }

  if (options.resting) {
    expect(card.height, `${label}: resting card is about 96px`).toBeCloseTo(96, 0)
    expect(field.top - card.top, `${label}: resting top inset`).toBeCloseTo(8, 0)
    expect(m.placeholder, `${label}: placeholder is painted`).not.toBeNull()
    expect(
      Math.abs((m.placeholder!.top + m.placeholder!.bottom) / 2 - (field.top + field.bottom) / 2),
      label
    ).toBeLessThanOrEqual(0.5)
  }

  if (options.grown) {
    expect(field.height, `${label}: grown editor exceeds its resting lane`).toBeGreaterThan(44)
    expect(editor.height, `${label}: editor retains its max-height cap`).toBeLessThanOrEqual(240.5)
  }
}

test('two-row composer: geometry survives rest, chips, dictation and multiline at every text scale', async () => {
  test.setTimeout(180_000)

  const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce' })

  try {
    await page.goto(url)
    await expect(page.locator('[data-portal-composer] [data-slot="composer-surface"]')).toBeVisible({
      timeout: 120_000
    })

    for (const scale of SCALES) {
      await setScale(page, scale)
      expectTwoRowGeometry(await readGeometry(page), `resting scale ${scale.toFixed(3)}`, { resting: true })
    }

    await setScale(page, 1)
    const resting = await readGeometry(page)

    // The simplified card has no permanent spectrum. Its existing focus/drag states own a quiet accent edge.
    await page.evaluate(() => {
      const target = document.createElement('button')
      target.id = 'portal-geometry-focus-target'
      target.style.cssText = 'position:fixed;inset:0 auto auto 0;z-index:100'
      target.textContent = 'Outside composer'
      document.body.appendChild(target)
      target.focus()
    })
    await expect(page.locator('#portal-geometry-focus-target')).toBeFocused()
    await expect
      .poll(() => page.evaluate(() => document.querySelector('[data-portal-composer]')!.matches(':focus-within')))
      .toBe(false)
    const unfocused = await readGeometry(page)
    expect(unfocused.composerHasFocus).toBe(false)
    let edge = unfocused.edge
    expect(edge.backgroundImage).toBe('none')
    await expect.poll(async () => (await readGeometry(page)).edge.opacity).toBe(0)
    edge = (await readGeometry(page)).edge
    expect(edge.height).toBe('2px')

    await page.locator(EDITOR).click()
    await expect.poll(async () => (await readGeometry(page)).edge.opacity).toBe(0.8)
    edge = (await readGeometry(page)).edge
    expect(edge.backgroundImage).toBe('none')
    expect(edge.backgroundColor).not.toBe('rgba(0, 0, 0, 0)')

    await page.evaluate(() => {
      document.querySelector('[data-portal-composer][data-slot="composer-root"]')!.setAttribute('data-drag-active', '')
    })
    await expect.poll(async () => (await readGeometry(page)).edge.opacity).toBe(1)
    await page.evaluate(() => {
      document.querySelector('[data-portal-composer][data-slot="composer-root"]')!.removeAttribute('data-drag-active')
    })

    // Narrow controls may fold/wrap, never disappear: effort and voice options move into the real More menu.
    await setScale(page, SCALES.at(-1)!)
    await page.setViewportSize({ width: 480, height: 840 })
    const narrow = await readGeometry(page)
    expect(narrow.more).not.toBeNull()
    for (const box of [narrow.add, narrow.model, narrow.mic, narrow.primary]) {
      expect(box).not.toBeNull()
      expect(box!.left).toBeGreaterThanOrEqual(narrow.card!.left)
      expect(box!.right).toBeLessThanOrEqual(narrow.card!.right)
    }
    await page.locator('[data-portal-composer] .portal-composer-more').click()
    await expect(page.getByRole('menuitem', { name: 'Change model' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Effort' })).toBeVisible()
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1280, height: 840 })
    await setScale(page, 1)

    // A real attachment store update paints the chips row above the unchanged editor/actions grid.
    await page.evaluate(async path => {
      const store = await import(/* @vite-ignore */ path)
      store.$composerAttachments.set([
        {
          id: 'geometry-file',
          kind: 'file',
          label: 'geometry.md',
          path: '/tmp/geometry.md',
          refText: '@file:geometry.md'
        }
      ])
    }, '/src/store/composer.ts')
    await expect(page.locator('[data-portal-composer] [data-slot="composer-attachment"]')).toBeVisible()
    await expect.poll(async () => (await readGeometry(page)).attachments?.height).toBeGreaterThan(0)
    for (const scale of SCALES) {
      await setScale(page, scale)
      expectTwoRowGeometry(await readGeometry(page), `attachments scale ${scale.toFixed(3)}`)
    }

    await setScale(page, 1)
    await page.evaluate(async path => {
      const store = await import(/* @vite-ignore */ path)
      store.$composerAttachments.set([])
    }, '/src/store/composer.ts')
    await expect(page.locator('[data-portal-composer] [data-slot="composer-attachments"]')).toHaveCount(0)
    const clearedAttachments = await readGeometry(page)
    expect(clearedAttachments.card!.bottom).toBeCloseTo(resting.card!.bottom, 0)
    expectTwoRowGeometry(clearedAttachments, 'attachments cleared', { resting: true })

    // Dictation is a real mic transition with Chromium's fake audio device; the empty editor keeps its lane.
    await page.locator('[data-portal-composer] .portal-composer-mic').click()
    await expect(page.locator(BODY)).toHaveAttribute('data-dictating', '')
    await expect(page.getByRole('button', { name: 'Turn off dictation' })).toBeVisible()
    for (const scale of SCALES) {
      await setScale(page, scale)
      const m = await readGeometry(page)
      expect(m.dictating, `dictation scale ${scale.toFixed(3)}`).toBe(true)
      expect(m.grid).toContain('"words words words"')
      expectTwoRowGeometry(m, `dictation scale ${scale.toFixed(3)}`)
    }

    await setScale(page, 1)
    await page.getByRole('button', { name: 'Turn off dictation' }).click()
    await expect(page.locator(BODY)).not.toHaveAttribute('data-dictating', '')
    await expect(page.locator(EDITOR)).toContainText('dictated words')

    // Return to rest, then grow through real multiline editing at every scale without moving the dock's floor.
    await page.locator(EDITOR).click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.press('Backspace')
    await expect(page.locator('[data-portal-composer] .portal-composer-placeholder')).toBeVisible()
    await setScale(page, 1)

    for (let line = 0; line < 6; line++) {
      await page.keyboard.down('Shift')
      await page.keyboard.press('Enter')
      await page.keyboard.up('Shift')
      await page.keyboard.type(`line ${line}`)
    }
    await expect.poll(async () => (await readGeometry(page)).field!.height).toBeGreaterThan(44)
    for (const scale of SCALES) {
      await setScale(page, scale)
      const m = await readGeometry(page)
      expectTwoRowGeometry(m, `multiline scale ${scale.toFixed(3)}`, { grown: true })
      expect(m.card!.bottom, `multiline scale ${scale.toFixed(3)} keeps the dock floor`).toBeCloseTo(
        resting.card!.bottom,
        0
      )
    }

    await setScale(page, 1)
    for (let line = 6; line < 32; line++) {
      await page.keyboard.down('Shift')
      await page.keyboard.press('Enter')
      await page.keyboard.up('Shift')
      await page.keyboard.type(`long draft line ${line}`)
    }
    const capped = await readGeometry(page)
    expectTwoRowGeometry(capped, 'long draft at the internal cap', { grown: true })
    expect(capped.editor!.height, 'long draft reaches the 240px cap').toBeCloseTo(240, 0)
    expect(capped.editorScrollHeight, 'long draft has real internal overflow').toBeGreaterThan(
      capped.editorClientHeight
    )
    expect(capped.card!.bottom, 'capped draft keeps the dock floor').toBeCloseTo(resting.card!.bottom, 0)
    const scroll = await page.locator(EDITOR).evaluate((editor: HTMLElement) => {
      editor.scrollTop = 0
      const start = editor.scrollTop
      editor.scrollTop = editor.scrollHeight
      return { end: editor.scrollTop, start }
    })
    expect(scroll.start).toBe(0)
    expect(scroll.end, 'the capped editor has a changed, usable scrollTop').toBeGreaterThan(scroll.start)

    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.press('Backspace')
    await expect(page.locator('[data-portal-composer] .portal-composer-placeholder')).toBeVisible()
    expectTwoRowGeometry(await readGeometry(page), 'returned to rest', { resting: true })
  } finally {
    await page.close()
  }
})

for (const variant of ['ordinary', 'check-in'] as const) {
  test(`landing drafts shrink the ${variant} greeting, never the composer actions, across stage heights`, async () => {
    const restingHeight = variant === 'check-in' ? 900 : 700
    const page = await browser.newPage({
      viewport: { width: 1024, height: restingHeight },
      reducedMotion: 'reduce'
    })

    const geometry = () =>
      page.evaluate(editorSelector => {
        const stage = document.querySelector<HTMLElement>('[data-chat-surface]')!
        const dock = stage.querySelector<HTMLElement>('[data-slot="composer-dock"]')!
        const greeting = stage.querySelector<HTMLElement>('.discovery-landing-greeting')!
        const surface = stage.querySelector<HTMLElement>('[data-slot="composer-surface"]')!
        const editor = stage.querySelector<HTMLElement>(editorSelector)!
        const primary = stage.querySelector<HTMLElement>('.portal-composer-send, .portal-composer-talk')!
        const add = stage.querySelector<HTMLElement>('.portal-composer-add button')!
        const rect = (element: Element) => {
          const box = element.getBoundingClientRect()
          return { bottom: box.bottom, height: box.height, top: box.top }
        }
        const reachable = (element: HTMLElement) => {
          const box = element.getBoundingClientRect()
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          return Boolean(hit && (hit === element || element.contains(hit)))
        }

        return {
          add: { ...rect(add), reachable: reachable(add) },
          dock: rect(dock),
          editor: { ...rect(editor), overflow: editor.scrollHeight - editor.clientHeight },
          greeting: { ...rect(greeting), overflow: greeting.scrollHeight - greeting.clientHeight },
          send: { ...rect(primary), reachable: reachable(primary) },
          stage: rect(stage),
          surface: rect(surface)
        }
      }, EDITOR)

    try {
      await page.goto(variant === 'check-in' ? `${url}?landing=check-in` : `${url}?landing`)
      if (variant === 'check-in') {
        await expect(page.locator('[data-slot="check-in"]')).toBeVisible()
        await expect(page.locator('.discovery-check-in-row')).toHaveCount(3)
        await expect(page.locator('.discovery-landing-greeting[data-moment]')).toHaveCount(0)
        await expect(page.locator('.discovery-landing-prompt')).toHaveCount(0)
      } else {
        await expect(page.locator('.discovery-landing-prompt')).toHaveCount(3)
      }
      await expect(page.locator(EDITOR)).toBeVisible({ timeout: 120_000 })
      const resting = await geometry()
      expect(resting.greeting.overflow).toBe(0)
      expect((resting.dock.top + resting.dock.bottom) / 2).toBeCloseTo(
        (resting.stage.top + resting.stage.bottom) / 2 - 15,
        1
      )

      // C7 is taller than the prompt greeting: verify its natural resting layout high in the stage,
      // then use the same 600px stage as the ordinary greeting for the constrained-draft probe.
      await page.setViewportSize({ width: 1024, height: 700 })
      await page
        .locator(EDITOR)
        .fill(
          Array.from(
            { length: 32 },
            (_, index) => `Draft line ${index + 1}: multiline content remains local to the composer.`
          ).join('\n')
        )
      await expect.poll(async () => (await geometry()).editor.overflow).toBeGreaterThan(0)
      const grown = await geometry()
      expect(grown.surface.height).toBeGreaterThan(resting.surface.height)
      expect(grown.editor.height).toBeCloseTo(240, 0)
      expect(grown.greeting.overflow).toBeGreaterThan(0)

      // 620px puts the 520px stage below the 34rem centering query. The taller stages stay centered;
      // each must budget the live composer rather than a second fixed height guess.
      for (const height of [620, 700, 740, 800, 860]) {
        await page.setViewportSize({ width: 1024, height })
        await expect
          .poll(async () => {
            const current = await geometry()
            const contained =
              current.dock.top >= current.stage.top - 0.5 &&
              current.dock.bottom <= current.stage.bottom + 0.5 &&
              current.surface.bottom <= current.stage.bottom + 0.5
            return contained && (height !== 620 || Math.abs(current.dock.bottom - current.stage.bottom) <= 1)
          })
          .toBe(true)
        const current = await geometry()
        expect(current.editor.height, `${height}px window keeps the editor cap`).toBeCloseTo(240, 0)
        expect(current.dock.top, `${height}px window keeps the dock top in the stage`).toBeGreaterThanOrEqual(
          current.stage.top - 0.5
        )
        expect(current.dock.bottom, `${height}px window keeps the dock in the stage`).toBeLessThanOrEqual(
          current.stage.bottom + 0.5
        )
        expect(current.surface.bottom, `${height}px window keeps the card in the stage`).toBeLessThanOrEqual(
          current.stage.bottom + 0.5
        )
        for (const [name, control] of Object.entries({ add: current.add, send: current.send })) {
          expect(control.bottom, `${height}px window keeps ${name} in the stage`).toBeLessThanOrEqual(
            current.stage.bottom + 0.5
          )
          expect(control.reachable, `${height}px window hit-tests ${name}`).toBe(true)
        }
        if (height === 620) {
          expect(current.dock.bottom, 'short stage keeps bottom docking').toBeCloseTo(current.stage.bottom, 1)
        }
      }

      await page.setViewportSize({ width: 1024, height: restingHeight })
      await page.locator(EDITOR).fill('')
      await expect
        .poll(async () => {
          const current = await geometry()
          const dockCenter = (current.dock.top + current.dock.bottom) / 2
          const expectedCenter = (current.stage.top + current.stage.bottom) / 2 - 15
          return (
            Math.abs(current.surface.height - resting.surface.height) <= 0.5 &&
            current.greeting.overflow === 0 &&
            Math.abs(dockCenter - expectedCenter) < 0.05
          )
        })
        .toBe(true)
      const returned = await geometry()
      expect(returned.greeting.overflow).toBe(0)
      expect((returned.dock.top + returned.dock.bottom) / 2).toBeCloseTo(
        (returned.stage.top + returned.stage.bottom) / 2 - 15,
        1
      )
    } finally {
      await page.close()
    }
  })
}

test('Portal typography loads real faces and separates display, status, signal and raw weights', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, reducedMotion: 'reduce' })

  try {
    await page.goto(url)
    await expect(page.locator(EDITOR)).toBeVisible({ timeout: 120_000 })
    const type = await page.evaluate(async editorSelector => {
      const mounted: HTMLElement[] = []
      const mount = <T extends HTMLElement>(element: T) => {
        element.style.position = 'absolute'
        element.style.visibility = 'hidden'
        document.body.appendChild(element)
        mounted.push(element)
        return element
      }
      const probe = mount(document.createElement('div'))
      probe.style.fontFamily = 'var(--portal-font-display)'
      probe.style.fontWeight = 'var(--portal-weight-display)'
      probe.style.fontSize = 'var(--portal-type-display-xl-size)'
      probe.style.letterSpacing = 'var(--portal-tracking-display)'

      const actualDisplay = mount(document.createElement('div'))
      actualDisplay.dataset.slot = 'dialog-title'
      actualDisplay.textContent = 'Display title'
      const statusMetadata = mount(document.createElement('span'))
      statusMetadata.dataset.slot = 'bot-screen-meta'
      statusMetadata.textContent = '2 minutes ago'
      const statusChip = mount(document.createElement('div'))
      statusChip.dataset.slot = 'portal-status-bar-chip'
      const statusCopy = document.createElement('span')
      statusCopy.textContent = 'Gateway ready'
      statusChip.appendChild(statusCopy)
      const signalCopy = mount(document.createElement('span'))
      signalCopy.className = 'portal-page-header-eyebrow'
      signalCopy.textContent = 'Workspace settings'
      const explicitRaw = mount(document.createElement('code'))
      explicitRaw.className = 'ds-token-name'
      explicitRaw.textContent = '--portal-weight-raw'

      const routineOutput = mount(document.createElement('details'))
      routineOutput.className = 'routines-banner-raw'
      const routineOutputValue = document.createElement('p')
      routineOutputValue.textContent = 'raw run output'
      routineOutput.appendChild(routineOutputValue)
      const routineInstruction = mount(document.createElement('div'))
      routineInstruction.className = 'routines-summary-instruction'
      const routineInstructionValue = document.createElement('p')
      routineInstructionValue.textContent = 'Agent instructions'
      routineInstruction.appendChild(routineInstructionValue)
      const routineFacts = mount(document.createElement('dl'))
      routineFacts.className = 'routines-summary-facts'
      const routineFactsValue = document.createElement('dd')
      routineFactsValue.textContent = 'Agent fact'
      routineFacts.appendChild(routineFactsValue)

      const rawProbes = ['code', 'pre', 'kbd'].map(tag => mount(document.createElement(tag)))
      const utilityProbe = mount(document.createElement('span'))
      utilityProbe.className = 'font-mono'
      rawProbes.push(utilityProbe)
      for (const raw of rawProbes) {
        raw.textContent = 'raw'
      }

      const face = (loaded: FontFace) => ({
        family: loaded.family.replace(/["']/g, ''),
        status: loaded.status,
        weight: loaded.weight
      })
      const monaFaces = (await document.fonts.load('650 32px "Mona Sans"', 'Display title')).map(face)
      const oswaldFaces = (await document.fonts.load('400 16px "Oswald"', 'Classic gateway')).map(face)
      const display = getComputedStyle(probe)
      const result = {
        actualDisplayWeight: getComputedStyle(actualDisplay).fontWeight,
        displayFamily: display.fontFamily,
        displaySize: display.fontSize,
        displayTracking: display.letterSpacing,
        displayWeight: display.fontWeight,
        editorFamily: getComputedStyle(document.querySelector(editorSelector)!).fontFamily,
        explicitRawWeight: getComputedStyle(explicitRaw).fontWeight,
        monaFaces,
        monaReady: document.fonts.check('650 32px "Mona Sans"', 'Display title'),
        oswaldFaces,
        oswaldReady: document.fonts.check('400 16px "Oswald"', 'Classic gateway'),
        rawWeights: rawProbes.map(raw => getComputedStyle(raw).fontWeight),
        routineFactsWeight: getComputedStyle(routineFactsValue).fontWeight,
        routineInstructionWeight: getComputedStyle(routineInstructionValue).fontWeight,
        routineOutputWeight: getComputedStyle(routineOutputValue).fontWeight,
        signalWeight: getComputedStyle(signalCopy).fontWeight,
        statusCopyWeight: getComputedStyle(statusCopy).fontWeight,
        statusMetadataWeight: getComputedStyle(statusMetadata).fontWeight
      }
      mounted.forEach(element => element.remove())
      return result
    }, EDITOR)

    expect(type.displayFamily).toContain('Mona Sans')
    expect(type.displayFamily).not.toContain('Oswald')
    expect(type.editorFamily).toContain('Mona Sans')
    expect(type.displayWeight).toBe('650')
    expect(type.actualDisplayWeight).toBe('650')
    expect(type.displaySize).toBe('32px')
    expect(type.displayTracking).toBe('normal')
    expect(type.statusMetadataWeight).toBe('400')
    expect(type.statusCopyWeight).toBe('400')
    expect(type.signalWeight).toBe('400')
    expect(type.explicitRawWeight).toBe('400')
    expect(type.routineOutputWeight).toBe('400')
    expect(type.routineInstructionWeight).toBe('400')
    expect(type.routineFactsWeight).toBe('400')
    expect(type.rawWeights).toEqual(['400', '400', '400', '400'])
    expect(type.monaReady).toBe(true)
    expect(type.oswaldReady).toBe(true)
    expect(type.monaFaces.length).toBeGreaterThan(0)
    expect(type.oswaldFaces.length).toBeGreaterThan(0)
    for (const loaded of [...type.monaFaces, ...type.oswaldFaces]) {
      expect(loaded.status).toBe('loaded')
    }
    expect(type.monaFaces.some(loaded => loaded.family === 'Mona Sans')).toBe(true)
    expect(type.oswaldFaces.some(loaded => loaded.family === 'Oswald')).toBe(true)
  } finally {
    await page.close()
  }
})
